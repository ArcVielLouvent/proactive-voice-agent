import { Hono } from "hono";
import { z } from "zod";
import { buildRouterFromEnv } from "../../server/src/llm/clients.js";
import { DemoLlmClient, isDemoProfile, listProfiles, seedDemo } from "../../server/src/demo/demoService.js";
import { captureFromMaskedText } from "../../server/src/core/capture.js";
import { InMemoryRepo, PgRepo, type CommitmentRepo } from "../../server/src/db/repo.js";
import pg from "pg";
import { FakeMailGateway } from "../../server/src/core/mail.js";
import { ReplyService, RecipientBlockedError } from "../../server/src/core/reply.js";
import { ActionService } from "../../server/src/core/actions.js";
import { SecretBox } from "../../server/src/core/crypto.js";
import { bearer, issueToken, verifyToken } from "../../server/src/core/auth.js";
import { DEFAULT_SETTINGS, FeatureDisabledError } from "../../server/src/core/settings.js";
import { MemoryActionStore, MemoryAuditStore } from "../../server/src/db/stores.js";
import { InMemoryReminderStore } from "../../server/src/worker/reminderStore.js";
import { FakeSink, ReminderService } from "../../server/src/worker/reminderService.js";

/**
 * UJI KELAYAKAN (spike): API yang sama dengan server/ di runtime Workers, memakai ulang logika inti.
 * Penyimpanan di sini MEMORI per isolate (hilang saat isolate didaur ulang); versi nyata memakai Postgres.
 */
type Env = Record<string, string | undefined>;
const memRepo = new InMemoryRepo();
const mail = new FakeMailGateway();
const audit = new MemoryAuditStore();
const actionStore = new MemoryActionStore();
// Workers melarang nilai acak di lingkup global: layanan dibuat saat permintaan pertama.
let lazy: { actions: ActionService; replies: ReplyService } | null = null;
function services(env: Env) {
  if (!lazy) {
    const actions = new ActionService({ audit, store: actionStore, box: new SecretBox(env.JWT_SECRET!), settings: () => DEFAULT_SETTINGS, now: () => Date.now() });
    lazy = { actions, replies: new ReplyService({ mail, actions, settings: () => DEFAULT_SETTINGS }) };
  }
  return lazy;
}
const reminderStore = new InMemoryReminderStore();

type Vars = { repo: CommitmentRepo };
const app = new Hono<{ Bindings: Env; Variables: Vars }>();
// Workers tidak boleh berbagi koneksi antarpermintaan: pool baru (maks 1 koneksi) per permintaan, ditutup sesudah respons.
app.use("*", async (c, next) => {
  if (!c.env.DATABASE_URL) { c.set("repo", memRepo); return next(); }
  const pool = new pg.Pool({ connectionString: c.env.DATABASE_URL, max: 1 });
  c.set("repo", new PgRepo(pool));
  try { await next(); } finally { c.executionCtx.waitUntil(pool.end()); }
});
const uid = (c: { env: Env; req: { header: (k: string) => string | undefined } }) => {
  const t = bearer(c.req.header("authorization"));
  return t ? (verifyToken(c.env.JWT_SECRET!, t)?.sub ?? null) : null;
};

app.use("*", async (c, next) => {
  if (c.req.path !== "/health" && (c.env.JWT_SECRET?.length ?? 0) < 32) return c.json({ error: "JWT_SECRET belum diatur" }, 503);
  await next();
});
app.get("/health", (c) => c.json({ ok: true, service: "edge" }));
app.get("/demo/profiles", (c) => c.json({ profiles: listProfiles() }));
app.post("/demo/session", async (c) => {
  const b = (await c.req.json().catch(() => null)) as { profile?: unknown } | null;
  if (typeof b?.profile !== "string" || !isDemoProfile(b.profile)) return c.json({ error: "profil demo tidak dikenal" }, 400);
  const seeded = await seedDemo(b.profile, { repo: c.get("repo"), mail, now: new Date() });
  return c.json({ ...seeded, ...issueToken(c.env.JWT_SECRET!, seeded.userId, "demo") });
});

const Capture = z.object({ maskedText: z.string().min(1).max(8000), kind: z.enum(["notification", "share", "email"]), externalRef: z.string().max(200).optional() });
app.post("/capture", async (c) => {
  const userId = uid(c); if (!userId) return c.json({ error: "token tidak ada atau kedaluwarsa" }, 401);
  const body = Capture.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "isi permintaan tidak valid" }, 400);
  const router = buildRouterFromEnv(c.env, fetch, undefined, c.env.DEMO_FALLBACK === "0" ? undefined : new DemoLlmClient());
  try {
    const out = await captureFromMaskedText(router, c.get("repo"), { userId, maskedText: body.data.maskedText, kind: body.data.kind, now: new Date(), ...(body.data.externalRef ? { externalRef: body.data.externalRef } : {}) });
    return c.json(out);
  } catch (e) {
    return c.json({ error: "ekstraksi gagal", detail: e instanceof Error ? e.message : "tidak diketahui" }, 502);
  }
});
app.get("/commitments", async (c) => {
  const userId = uid(c); if (!userId) return c.json({ error: "token tidak ada atau kedaluwarsa" }, 401);
  const d = c.req.query("direction"); const s = c.req.query("status");
  return c.json({ commitments: await c.get("repo").list(userId, { ...(d === "saya" || d === "mereka" ? { direction: d } : {}), ...(s ? { status: s as "PROPOSED" } : {}) }) });
});
app.post("/commitments/:id/decision", async (c) => {
  const userId = uid(c); if (!userId) return c.json({ error: "token tidak ada atau kedaluwarsa" }, 401);
  const b = z.object({ decision: z.enum(["approve", "reject"]) }).safeParse(await c.req.json().catch(() => null));
  if (!b.success) return c.json({ error: "isi permintaan tidak valid" }, 400);
  const out = await c.get("repo").decide(userId, c.req.param("id"), b.data.decision);
  return out ? c.json(out) : c.json({ error: "komitmen tidak ditemukan atau sudah diputuskan" }, 404);
});
app.post("/replies/propose", async (c) => {
  const userId = uid(c); if (!userId) return c.json({ error: "token tidak ada atau kedaluwarsa" }, 401);
  const b = z.object({ sourceMessageId: z.string().min(1), body: z.string().min(1).max(5000), to: z.array(z.string()).optional() }).safeParse(await c.req.json().catch(() => null));
  if (!b.success) return c.json({ error: "isi permintaan tidak valid" }, 400);
  try {
    return c.json(await services(c.env).replies.propose({ userId, sourceMessageId: b.data.sourceMessageId, body: b.data.body, ...(b.data.to ? { to: b.data.to } : {}) }));
  } catch (e) {
    if (e instanceof FeatureDisabledError) return c.json({ error: "draf dan kirim balasan dimatikan pengguna" }, 403);
    if (e instanceof RecipientBlockedError) return c.json({ error: e.message }, 422);
    throw e;
  }
});
app.post("/actions/:id/decision", async (c) => {
  const userId = uid(c); if (!userId) return c.json({ error: "token tidak ada atau kedaluwarsa" }, 401);
  const b = z.object({ channel: z.enum(["voice", "popup"]), decision: z.enum(["approve", "reject", "modify", "ambiguous"]) }).safeParse(await c.req.json().catch(() => null));
  if (!b.success) return c.json({ error: "isi permintaan tidak valid" }, 400);
  return c.json({ messages: await services(c.env).actions.decide(userId, c.req.param("id"), b.data.channel, b.data.decision) });
});
app.get("/audit/verify", async (c) => {
  const userId = uid(c); if (!userId) return c.json({ error: "token tidak ada atau kedaluwarsa" }, 401);
  return c.json(await audit.verify(userId));
});

export default {
  fetch: app.fetch,
  // Cron Trigger: tiap menit menjalankan tick pengingat (versi nyata: store Postgres dan sumber Calendar)
  async scheduled(_e: unknown, _env: Env, ctx: { waitUntil: (p: Promise<unknown>) => void }) {
    const svc = new ReminderService({ store: reminderStore, sink: new FakeSink(), meta: { get: async () => null },
      users: () => ({ quiet: { startMin: 1320, endMin: 360, tzOffsetMin: 420 }, gate: () => ({ minutesIntoDay: 0, quiet: { startMin: 1320, endMin: 360 }, mode: { focus: false, call: false, dnd: false }, usedThisHour: 0, usedToday: 0, voiceAllowed: false }) }) });
    ctx.waitUntil(svc.tick(new Date()).then(() => undefined));
  },
};
