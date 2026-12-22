import { Hono } from "hono";
import { z } from "zod";
import { buildRouterFromEnv } from "../../server/src/llm/clients.js";
import { DemoLlmClient, isDemoProfile, listProfiles, seedDemo } from "../../server/src/demo/demoService.js";
import { captureFromMaskedText } from "../../server/src/core/capture.js";
import { InMemoryRepo, PgRepo, type CommitmentRepo } from "../../server/src/db/repo.js";
import pg from "pg";
import { FakeMailGateway } from "../../server/src/core/mail.js";
import { ReplyService, RecipientBlockedError } from "../../server/src/core/reply.js";
import { AuditChain } from "../../server/src/core/audit.js";
import { DEFAULT_SETTINGS, FeatureDisabledError } from "../../server/src/core/settings.js";
import { InMemoryReminderStore } from "../../server/src/worker/reminderStore.js";
import { FakeSink, ReminderService } from "../../server/src/worker/reminderService.js";

/**
 * UJI KELAYAKAN (spike): API yang sama dengan server/ di runtime Workers, memakai ulang logika inti.
 * Penyimpanan di sini MEMORI per isolate (hilang saat isolate didaur ulang); versi nyata memakai Postgres.
 */
type Env = Record<string, string | undefined>;
const memRepo = new InMemoryRepo();
const mail = new FakeMailGateway();
const audit = new AuditChain();
const replies = new ReplyService({ mail, audit, settings: () => DEFAULT_SETTINGS, now: () => Date.now() });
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
const uid = (c: { req: { header: (k: string) => string | undefined } }) => c.req.header("x-user-id") ?? null;

app.get("/health", (c) => c.json({ ok: true, service: "edge" }));
app.get("/demo/profiles", (c) => c.json({ profiles: listProfiles() }));
app.post("/demo/session", async (c) => {
  const b = (await c.req.json().catch(() => null)) as { profile?: unknown } | null;
  if (typeof b?.profile !== "string" || !isDemoProfile(b.profile)) return c.json({ error: "profil demo tidak dikenal" }, 400);
  return c.json(await seedDemo(b.profile, { repo: c.get("repo"), mail, now: new Date() }));
});

const Capture = z.object({ maskedText: z.string().min(1).max(8000), kind: z.enum(["notification", "share", "email"]), externalRef: z.string().max(200).optional() });
app.post("/capture", async (c) => {
  const userId = uid(c); if (!userId) return c.json({ error: "x-user-id diperlukan" }, 401);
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
  const userId = uid(c); if (!userId) return c.json({ error: "x-user-id diperlukan" }, 401);
  const d = c.req.query("direction"); const s = c.req.query("status");
  return c.json({ commitments: await c.get("repo").list(userId, { ...(d === "saya" || d === "mereka" ? { direction: d } : {}), ...(s ? { status: s as "PROPOSED" } : {}) }) });
});
app.post("/commitments/:id/decision", async (c) => {
  const userId = uid(c); if (!userId) return c.json({ error: "x-user-id diperlukan" }, 401);
  const b = z.object({ decision: z.enum(["approve", "reject"]) }).safeParse(await c.req.json().catch(() => null));
  if (!b.success) return c.json({ error: "isi permintaan tidak valid" }, 400);
  const out = await c.get("repo").decide(userId, c.req.param("id"), b.data.decision);
  return out ? c.json(out) : c.json({ error: "komitmen tidak ditemukan atau sudah diputuskan" }, 404);
});
app.post("/replies/propose", async (c) => {
  const userId = uid(c); if (!userId) return c.json({ error: "x-user-id diperlukan" }, 401);
  const b = z.object({ sourceMessageId: z.string().min(1), body: z.string().min(1).max(5000), to: z.array(z.string()).optional() }).safeParse(await c.req.json().catch(() => null));
  if (!b.success) return c.json({ error: "isi permintaan tidak valid" }, 400);
  try {
    return c.json(await replies.propose({ userId, sourceMessageId: b.data.sourceMessageId, body: b.data.body, ...(b.data.to ? { to: b.data.to } : {}) }));
  } catch (e) {
    if (e instanceof FeatureDisabledError) return c.json({ error: "draf dan kirim balasan dimatikan pengguna" }, 403);
    if (e instanceof RecipientBlockedError) return c.json({ error: e.message }, 422);
    throw e;
  }
});
app.post("/actions/:id/decision", async (c) => {
  const userId = uid(c); if (!userId) return c.json({ error: "x-user-id diperlukan" }, 401);
  const b = z.object({ channel: z.enum(["voice", "popup"]), decision: z.enum(["approve", "reject", "modify", "ambiguous"]) }).safeParse(await c.req.json().catch(() => null));
  if (!b.success) return c.json({ error: "isi permintaan tidak valid" }, 400);
  return c.json({ messages: await replies.decide(c.req.param("id"), b.data.channel, b.data.decision) });
});
app.get("/audit/verify", (c) => c.json({ entries: audit.entries.length, ...audit.verify() }));

export default {
  fetch: app.fetch,
  // Cron Trigger: tiap menit menjalankan tick pengingat (versi nyata: store Postgres dan sumber Calendar)
  async scheduled(_e: unknown, _env: Env, ctx: { waitUntil: (p: Promise<unknown>) => void }) {
    const svc = new ReminderService({ store: reminderStore, sink: new FakeSink(), meta: { get: async () => null },
      users: () => ({ quiet: { startMin: 1320, endMin: 360, tzOffsetMin: 420 }, gate: () => ({ minutesIntoDay: 0, quiet: { startMin: 1320, endMin: 360 }, mode: { focus: false, call: false, dnd: false }, usedThisHour: 0, usedToday: 0, voiceAllowed: false }) }) });
    ctx.waitUntil(svc.tick(new Date()).then(() => undefined));
  },
};
