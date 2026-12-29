import { httpFetch } from "./core/http.js";
import pg from "pg";
import { PgDemoCalendar, PgDemoMail } from "./db/demoStores.js";
import { InMemoryReminderStore, PgReminderStore, type ReminderStore } from "./worker/reminderStore.js";
import { randomBytes } from "node:crypto";
import { PgRepo, InMemoryRepo, type CommitmentRepo } from "./db/repo.js";
import { MemoryAccountStore, MemoryActionStore, MemoryAuditStore, MemorySettingsStore, PgAccountStore, PgActionStore, PgAuditStore, PgSettingsStore, type AccountStore, type AuditStore, type SettingsStore } from "./db/stores.js";
import { buildRouterFromEnv, type Env } from "./llm/clients.js";
import type { ModelRouter } from "./core/router.js";
import { DemoLlmClient } from "./demo/demoService.js";
import { FakeMailGateway, type MailGateway } from "./core/mail.js";
import { FakeCalendarGateway, type CalendarGateway } from "./core/calendar.js";
import { ActionService } from "./core/actions.js";
import { ReplyService } from "./core/reply.js";
import { Orchestrator } from "./core/orchestrator.js";
import { SecretBox } from "./core/crypto.js";
import { GoogleAuth } from "./google/oauth.js";
import { GmailGateway } from "./google/gmail.js";
import { GoogleCalendarGateway } from "./google/calendar.js";

export interface Services {
  authSecret: string;
  repo: CommitmentRepo;
  router: ModelRouter;
  mail: MailGateway;
  calendar: CalendarGateway;
  demoMail: FakeMailGateway | PgDemoMail;
  demoCalendar: FakeCalendarGateway | PgDemoCalendar;
  actions: ActionService;
  replies: ReplyService;
  orchestrator: Orchestrator;
  settings: SettingsStore;
  audit: AuditStore;
  accounts: AccountStore;
  reminders: ReminderStore;
  /** hapus seluruh data pengguna (NFR-PRV-04) */
  erase: (userId: string) => Promise<void>;
  google?: GoogleAuth;
}

/** Akun yang tersambung Google memakai layanan asli; akun demo memakai tiruan dan tidak pernah sebaliknya. */
const routed = <T extends object>(accounts: AccountStore, real: T | undefined, fake: T, methods: (keyof T)[]): T =>
  Object.fromEntries(methods.map((m) => [m, async (userId: string, ...rest: unknown[]) => {
    const linked = !!real && !!(await accounts.get(userId));
    // pengguna Google yang sudah memutuskan tidak boleh diam-diam memakai tiruan dan "berhasil"
    if (!linked && real && (await accounts.isGoogleUser(userId))) throw new Error("akun Google belum tersambung");
    const target = linked ? real : fake;
    return (target[m] as (...a: unknown[]) => unknown).call(target, userId, ...rest);
  }])) as T;

export function createServices(env: Env, opts: { pool?: pg.Pool; now?: () => Date; router?: ModelRouter } = {}): Services {
  const now = opts.now ?? (() => new Date());
  const pool = opts.pool ?? (env.DATABASE_URL ? new pg.Pool({ connectionString: env.DATABASE_URL }) : undefined);
  const strong = (name: string) => {
    const v = env[name];
    if (v && v.length < 32) throw new Error(`${name} minimal 32 karakter`);
    return v;
  };
  const authSecret = strong("JWT_SECRET") ?? randomBytes(32).toString("base64");
  const encKey = strong("TOKEN_ENC_KEY");
  // tanpa TOKEN_ENC_KEY, sandi tidak terbaca setelah restart: tolak bila data disimpan permanen untuk akun nyata
  if (env.GOOGLE_CLIENT_ID && (env.DATABASE_URL || opts.pool) && !encKey) throw new Error("TOKEN_ENC_KEY wajib diisi bila akun Google disimpan di basis data");
  const box = new SecretBox(encKey ?? randomBytes(32));

  const repo: CommitmentRepo = pool ? new PgRepo(pool) : new InMemoryRepo();
  const settings: SettingsStore = pool ? new PgSettingsStore(pool) : new MemorySettingsStore();
  const audit: AuditStore = pool ? new PgAuditStore(pool) : new MemoryAuditStore();
  const accounts: AccountStore = pool ? new PgAccountStore(pool) : new MemoryAccountStore();
  const demoFallback = env.DEMO_FALLBACK === "0" ? undefined : new DemoLlmClient();
  const router = opts.router ?? buildRouterFromEnv(env, httpFetch, undefined, demoFallback);

  const demoMail = pool ? new PgDemoMail(pool) : new FakeMailGateway();
  const demoCalendar = pool ? new PgDemoCalendar(pool) : new FakeCalendarGateway();
  const google = env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
    ? new GoogleAuth({ clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET }, accounts, box) : undefined;
  const mail = routed<MailGateway>(accounts, google && new GmailGateway(google), demoMail, ["getMessage", "getBody", "send", "listRecent"]);
  const calendar = routed<CalendarGateway>(accounts, google && new GoogleCalendarGateway(google), demoCalendar, ["listEvents", "createEvent", "updateEvent", "deleteEvent"]);

  const getSettings = (u: string) => settings.get(u);
  const actions = new ActionService({ audit, box, settings: getSettings, now: () => now().getTime(), store: pool ? new PgActionStore(pool) : new MemoryActionStore() });
  const replies = new ReplyService({ mail, actions, settings: getSettings });
  const reminders: ReminderStore = pool ? new PgReminderStore(pool) : new InMemoryReminderStore();
  const orchestrator = new Orchestrator({ router, repo, mail, calendar, replies, actions, reminders, settings: getSettings, now });
  const erase = async (userId: string) => {
    if (google && (await accounts.get(userId))) await google.disconnect(userId);
    // di Postgres semua tabel terkait terhapus berantai dari baris pengguna
    if (pool) await pool.query("DELETE FROM users WHERE id::text=$1", [userId]);
    else {
      await repo.deleteUser(userId);
      await accounts.unlink(userId);
    }
  };
  return { reminders, erase, authSecret, repo, router, mail, calendar, demoMail, demoCalendar, actions, replies, orchestrator, settings, audit, accounts, ...(google ? { google } : {}) };
}
