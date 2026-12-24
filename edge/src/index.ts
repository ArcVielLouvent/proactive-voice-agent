/**
 * Server di Cloudflare Workers: aplikasi yang SAMA dengan server Node (server/src), tanpa WebSocket.
 * HTTP diteruskan ke Fastify lewat node:http bawaan Workers; pekerjaan latar lewat Cron Trigger; database lewat Hyperdrive.
 */
import { env } from "cloudflare:workers";
import { handleAsNodeRequest } from "cloudflare:node";
import pg from "pg";
import { AsyncLocalStorage } from "node:async_hooks";
import { buildApp } from "../../server/src/api/app.js";
import { createServices, type Services } from "../../server/src/services.js";
import { CalendarSync } from "../../server/src/worker/calendarSync.js";
import { PgReminderStore } from "../../server/src/worker/reminderStore.js";
import { runTick } from "../../server/src/worker/tick.js";
import type { NotificationSink } from "../../server/src/worker/reminderService.js";
import { FcmSink, type ServiceAccount } from "../../server/src/google/fcm.js";

type FastifyInstance = Awaited<ReturnType<typeof buildApp>>;

interface Env { HYPERDRIVE: { connectionString: string }; [key: string]: unknown }
const bindings = env as unknown as Env;
const vars = bindings as unknown as Record<string, string | undefined>;
const CRON_MS = 15 * 60_000;

/**
 * Soket tidak boleh dipakai lintas permintaan. Membuka koneksi mahal di CPU (autentikasi SCRAM), jadi satu
 * koneksi dipakai untuk semua kueri dalam satu permintaan; transaksi memakai koneksi sendiri.
 */
async function client() {
  const c = new pg.Client({ connectionString: bindings.HYPERDRIVE.connectionString });
  await c.connect();
  return c;
}
const scope = new AsyncLocalStorage<{ conn?: Promise<pg.Client> }>();
const db = {
  async query(text: string, values?: unknown[]) {
    const s = scope.getStore();
    if (!s) throw new Error("kueri di luar permintaan");
    return (await (s.conn ??= client())).query(text, values);
  },
  async connect() {
    const c = await client();
    return Object.assign(c, { release: () => void c.end() });
  },
} as unknown as pg.Pool;

/** Menjalankan pekerjaan dengan koneksinya sendiri dan menutupnya sesudahnya. */
async function withConnection<T>(ctx: ExecutionContext, work: () => Promise<T>): Promise<T> {
  const s: { conn?: Promise<pg.Client> } = {};
  try {
    return await scope.run(s, work);
  } finally {
    if (s.conn) ctx.waitUntil(s.conn.then((c) => c.end()).catch(() => undefined));
  }
}

// Fastify menyusun rute dengan eval: Workers hanya mengizinkannya saat startup, jadi dibangun di sini.
// Tanpa rahasia tetap, token hangus di tiap isolate: server menolak daripada berjalan salah.
const configured = (vars.JWT_SECRET?.length ?? 0) >= 32 && (vars.TOKEN_ENC_KEY?.length ?? 0) >= 32;
const services: Services | null = configured ? createServices(vars, { pool: db }) : null;
const app: FastifyInstance | null = services
  ? await buildApp(services, { clientIp: (req) => String(req.headers["cf-connecting-ip"] ?? "lokal") })
  : null;
await app?.ready();
const PORT = 8080; // bukan port jaringan, hanya kunci perutean node:http di Workers
app?.server.listen(PORT);

let background: { sync: CalendarSync; sink: NotificationSink } | null = null;

export default {
  async fetch(request: Request, _env: unknown, ctx: ExecutionContext): Promise<Response> {
    try {
      if (!app) return Response.json({ error: "JWT_SECRET dan TOKEN_ENC_KEY belum diatur" }, { status: 503 });
      return await withConnection(ctx, () => handleAsNodeRequest(PORT, request));
    } catch (e) {
      console.error("permintaan gagal", e instanceof Error ? e.message : e);
      return Response.json({ error: "server bermasalah" }, { status: 500 });
    }
  },

  async scheduled(_event: unknown, _env: unknown, ctx: ExecutionContext): Promise<void> {
    // tanpa Google belum ada akun nyata: jangan bangunkan database percuma (kuota gratis Neon)
    const s = services;
    if (!s || !vars.GOOGLE_CLIENT_ID) return;
    if (!background) {
      const sa = vars.FCM_SERVICE_ACCOUNT_B64 ? (JSON.parse(atob(vars.FCM_SERVICE_ACCOUNT_B64)) as ServiceAccount) : null;
      const sink: NotificationSink = sa ? new FcmSink(sa, (u) => s.accounts.devices(u)) : { send: async (u, n) => console.log("[notifikasi tiruan]", u, n.title) };
      background = { sink, sync: new CalendarSync({ store: new PgReminderStore(db), calendar: s.calendar, settings: (u) => s.settings.get(u), sink }) };
    }
    const job = background;
    await withConnection(ctx, () => runTick({ svc: s, ...job }, new Date(), { scan: true, lookaheadMs: CRON_MS }));
  },
};
