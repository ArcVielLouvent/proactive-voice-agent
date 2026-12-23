import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import websocket from "@fastify/websocket";
import { z } from "zod";
import { ClientMessage } from "./messages.js";
import { Session } from "./session.js";
import { ringStatus } from "../core/capacity.js";
import { captureFromMaskedText } from "../core/capture.js";
import { RecipientBlockedError } from "../core/reply.js";
import { FeatureDisabledError } from "../core/settings.js";
import { isDemoProfile, listProfiles, seedDemo } from "../demo/demoService.js";
import { RateLimiter, bearer, issueToken, verifyToken, type Claims } from "../core/auth.js";
import { PARAMS } from "../core/params.js";
import { buildBriefing } from "../core/briefing.js";
import { adviseRequest, planDay } from "../core/planner.js";
import { TZ_OFFSET, addDays, atLocal, isTimeZone, localDate, type TimeZone } from "../core/time.js";
import type { Services } from "../services.js";

export interface AppOptions { now?: () => Date; trustProxy?: boolean }

const CaptureBody = z.object({
  maskedText: z.string().min(1).max(8000),
  kind: z.enum(["notification", "share", "email"]),
  externalRef: z.string().max(200).optional(),
});
const DecisionBody = z.object({ decision: z.enum(["approve", "reject"]) });
const ListQuery = z.object({
  direction: z.enum(["saya", "mereka"]).optional(),
  status: z.enum(["PROPOSED", "ACTIVE", "REJECTED", "DONE"]).optional(),
});
const ReplyBody = z.object({
  sourceMessageId: z.string().min(1).max(200),
  body: z.string().min(1).max(5000),
  to: z.array(z.string().max(320)).max(20).optional(),
  cc: z.array(z.string().max(320)).max(20).optional(),
  bcc: z.array(z.string().max(320)).max(20).optional(),
  replyAll: z.boolean().optional(),
});
const ActionDecision = z.object({ channel: z.enum(["voice", "popup"]), decision: z.enum(["approve", "reject", "modify", "ambiguous"]) });
const SettingsBody = z.object({
  voiceEnabled: z.boolean(), replyDraftingEnabled: z.boolean(),
  timezone: z.custom<TimeZone>(isTimeZone),
  dayStartMin: z.number().int().min(0).max(1439), dayEndMin: z.number().int().min(1).max(1440),
}).partial().strict();
const TaskBody = z.object({
  title: z.string().min(1).max(200), dueIso: z.string().datetime({ offset: true }).optional(),
  estimateMinutes: z.number().int().min(1).max(1440).optional(), priority: z.number().int().min(1).max(3).optional(),
});
const AdviceBody = z.object({ estimateMinutes: z.number().int().min(1).max(10_000), dueIso: z.string().datetime({ offset: true }) });
const CommandBody = z.object({ text: z.string().min(1).max(2000) });
const AuthBody = z.object({ idToken: z.string().min(20).max(4000), serverAuthCode: z.string().max(2000).optional() });
const DateQuery = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() });

/** Semua rute data memerlukan token; identitas tidak pernah diambil dari isi permintaan (NFR-SEC-02, 04). */
export async function buildApp(svc: Services, opts: AppOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({ logger: false, bodyLimit: 64 * 1024, trustProxy: opts.trustProxy ?? false });
  await app.register(websocket, { options: { maxPayload: 64 * 1024 } });
  const now = opts.now ?? (() => new Date());
  const limiter = new RateLimiter(() => now().getTime());

  app.addHook("onRequest", async (req, reply) => {
    if (req.url !== "/health" && !limiter.allow(`ip:${req.ip}`, PARAMS.rateLimitPerMin.api * 2)) return reply.code(429).send({ error: "terlalu banyak permintaan" });
  });

  const claimsOf = (req: FastifyRequest): Claims | null => {
    const t = bearer(req.headers.authorization);
    return t ? verifyToken(svc.authSecret, t, now().getTime()) : null;
  };
  type Handler = (userId: string, req: FastifyRequest, reply: FastifyReply) => Promise<unknown>;
  const authed = (h: Handler, bucket: "api" | "model" = "api") => async (req: FastifyRequest, reply: FastifyReply) => {
    const c = claimsOf(req);
    if (!c) return reply.code(401).send({ error: "token tidak ada atau kedaluwarsa" });
    if (!limiter.allow(`${bucket}:${c.sub}`, PARAMS.rateLimitPerMin[bucket])) return reply.code(429).send({ error: "terlalu banyak permintaan" });
    return h(c.sub, req, reply);
  };
  const invalid = (reply: FastifyReply) => reply.code(400).send({ error: "isi permintaan tidak valid" });

  app.get("/health", async () => ({ ok: true, service: "api" }));

  // ---------------------------------------------------------- masuk
  app.get("/demo/profiles", async () => ({ profiles: listProfiles() }));
  app.post("/demo/session", async (req, reply) => {
    if (!limiter.allow(`demo:${req.ip}`, PARAMS.rateLimitPerMin.demoSession)) return reply.code(429).send({ error: "terlalu banyak permintaan" });
    const prof = (req.body as { profile?: unknown } | null)?.profile;
    if (typeof prof !== "string" || !isDemoProfile(prof)) return reply.code(400).send({ error: "profil demo tidak dikenal" });
    const seeded = await seedDemo(prof, { repo: svc.repo, mail: svc.demoMail, calendar: svc.demoCalendar, now: now() });
    return { ...seeded, ...issueToken(svc.authSecret, seeded.userId, "demo", now().getTime()) };
  });
  app.post("/auth/google", async (req, reply) => {
    if (!svc.google) return reply.code(503).send({ error: "masuk dengan Google belum dikonfigurasi" });
    if (!limiter.allow(`auth:${req.ip}`, PARAMS.rateLimitPerMin.demoSession)) return reply.code(429).send({ error: "terlalu banyak permintaan" });
    const b = AuthBody.safeParse(req.body);
    if (!b.success) return invalid(reply);
    try {
      const out = await svc.google.signIn(b.data.idToken, b.data.serverAuthCode);
      if (!out) return reply.code(401).send({ error: "ID token Google tidak sah" });
      return { ...out, ...issueToken(svc.authSecret, out.userId, "google", now().getTime()) };
    } catch {
      return reply.code(502).send({ error: "Google tidak dapat dihubungi atau menolak kode" });
    }
  });

  // ---------------------------------------------------------- tangkap dan Buku Komitmen
  app.post("/capture", authed(async (userId, req, reply) => {
    const body = CaptureBody.safeParse(req.body);
    if (!body.success) return invalid(reply);
    try {
      const out = await captureFromMaskedText(svc.router, svc.repo, {
        userId, maskedText: body.data.maskedText, kind: body.data.kind, now: now(),
        ...(body.data.externalRef ? { externalRef: body.data.externalRef } : {}),
      });
      return { created: out.created, duplicates: out.duplicates, modelId: out.modelId, escalated: out.escalated };
    } catch (e) {
      // kegagalan dilaporkan jujur (NFR-REL-03); tidak ada klaim sukses palsu
      return reply.code(502).send({ error: "ekstraksi gagal", detail: e instanceof Error ? e.message : "tidak diketahui" });
    }
  }, "model"));
  app.get("/commitments", authed(async (userId, req, reply) => {
    const q = ListQuery.safeParse(req.query);
    if (!q.success) return reply.code(400).send({ error: "parameter tidak valid" });
    const o = { ...(q.data.direction ? { direction: q.data.direction } : {}), ...(q.data.status ? { status: q.data.status } : {}) };
    return { commitments: await svc.repo.list(userId, o) };
  }));
  app.post("/commitments/:id/decision", authed(async (userId, req, reply) => {
    const body = DecisionBody.safeParse(req.body);
    if (!body.success) return invalid(reply);
    const out = await svc.repo.decide(userId, (req.params as { id: string }).id, body.data.decision);
    return out ?? reply.code(404).send({ error: "komitmen tidak ditemukan atau sudah diputuskan" });
  }));

  // ---------------------------------------------------------- tugas, rencana, penasihat, briefing
  const context = async (userId: string, from: Date, days: number) => {
    const s = await svc.settings.get(userId);
    const off = TZ_OFFSET[s.timezone];
    const start = atLocal(localDate(from, off), 0, off);
    const [events, tasks] = await Promise.all([
      svc.calendar.listEvents(userId, start, atLocal(addDays(localDate(from, off), days), 0, off)),
      svc.repo.listOpenTasks(userId),
    ]);
    return { s, off, events, tasks };
  };
  app.get("/tasks", authed(async (userId) => ({ tasks: await svc.repo.listOpenTasks(userId) })));
  app.post("/tasks", authed(async (userId, req, reply) => {
    const b = TaskBody.safeParse(req.body);
    if (!b.success) return invalid(reply);
    const d = b.data; // diketik pengguna sendiri: tidak perlu persetujuan kedua
    return svc.repo.createTask(userId, { title: d.title, ...(d.dueIso ? { dueAt: new Date(d.dueIso) } : {}), ...(d.estimateMinutes ? { estMinutes: d.estimateMinutes } : {}), ...(d.priority ? { priority: d.priority } : {}) });
  }));
  app.post("/tasks/:id/done", authed(async (userId, req, reply) =>
    (await svc.repo.completeTask(userId, (req.params as { id: string }).id)) ? { ok: true } : reply.code(404).send({ error: "tugas tidak ditemukan" })));
  app.get("/briefing", authed(async (userId, _req, reply) => {
    try {
      const { s, events, tasks } = await context(userId, now(), 1);
      return buildBriefing(now(), events, tasks, s);
    } catch { return reply.code(502).send({ error: "kalender tidak dapat dibaca" }); }
  }));
  app.get("/plan", authed(async (userId, req, reply) => {
    const q = DateQuery.safeParse(req.query);
    if (!q.success) return reply.code(400).send({ error: "parameter tidak valid" });
    const s = await svc.settings.get(userId);
    const date = q.data.date ?? localDate(now(), TZ_OFFSET[s.timezone]);
    const { events, tasks } = await context(userId, atLocal(date, 0, TZ_OFFSET[s.timezone]), 1);
    return planDay(date, now(), events, tasks, s);
  }));
  app.post("/advice", authed(async (userId, req, reply) => {
    const b = AdviceBody.safeParse(req.body);
    if (!b.success) return invalid(reply);
    const due = new Date(b.data.dueIso);
    const days = Math.ceil((+due - +now()) / 86_400_000);
    if (days < 0 || days > 180) return reply.code(400).send({ error: "tenggat harus di masa depan, paling jauh 180 hari" });
    const { s, events, tasks } = await context(userId, now(), days + 32);
    const advice = adviseRequest(now(), due, b.data.estimateMinutes, events, tasks, s);
    await svc.audit.append(userId, "advice.given", `${advice.decision} estimate=${b.data.estimateMinutes}`, now().getTime()); // FR-ADV-04
    return advice;
  }));

  // ---------------------------------------------------------- perintah bebas, balasan, persetujuan
  app.post("/command", authed(async (userId, req, reply) => {
    const b = CommandBody.safeParse(req.body);
    if (!b.success) return invalid(reply);
    return { messages: await svc.orchestrator.handle(userId, b.data.text) };
  }, "model"));
  app.post("/replies/propose", authed(async (userId, req, reply) => {
    const body = ReplyBody.safeParse(req.body);
    if (!body.success) return invalid(reply);
    try {
      const d = body.data;
      return await svc.replies.propose({ userId, sourceMessageId: d.sourceMessageId, body: d.body,
        ...(d.to ? { to: d.to } : {}), ...(d.cc ? { cc: d.cc } : {}), ...(d.bcc ? { bcc: d.bcc } : {}), ...(d.replyAll ? { replyAll: d.replyAll } : {}) });
    } catch (e) {
      if (e instanceof FeatureDisabledError) return reply.code(403).send({ error: "draf dan kirim balasan dimatikan pengguna" });
      if (e instanceof RecipientBlockedError) return reply.code(422).send({ error: e.message });
      throw e;
    }
  }));
  app.post("/actions/:id/decision", authed(async (userId, req, reply) => {
    const body = ActionDecision.safeParse(req.body);
    if (!body.success) return invalid(reply);
    return { messages: await svc.actions.decide(userId, (req.params as { id: string }).id, body.data.channel, body.data.decision) };
  }));

  // ---------------------------------------------------------- pengaturan, perangkat, audit
  app.get("/settings", authed(async (userId) => svc.settings.get(userId)));
  app.put("/settings", authed(async (userId, req, reply) => {
    const b = SettingsBody.safeParse(req.body);
    if (!b.success) return invalid(reply);
    const next = { ...(await svc.settings.get(userId)), ...b.data };
    if (next.dayEndMin <= next.dayStartMin) return reply.code(400).send({ error: "jam selesai harus setelah jam mulai" });
    return svc.settings.update(userId, b.data as Parameters<typeof svc.settings.update>[1]);
  }));
  app.post("/devices", authed(async (userId, req, reply) => {
    const b = z.object({ fcmToken: z.string().min(10).max(500) }).safeParse(req.body);
    if (!b.success) return invalid(reply);
    await svc.accounts.addDevice(userId, b.data.fcmToken);
    return { ok: true };
  }));
  app.get("/audit/verify", authed(async (userId) => svc.audit.verify(userId)));

  // Contoh sederhana jalur cepat: status cincin dari kapasitas dan beban (angka dihitung kode)
  app.get<{ Querystring: { capacity: string; load: string } }>("/capacity", async (req, reply) => {
    const capacity = Number(req.query.capacity);
    const load = Number(req.query.load);
    if (!Number.isFinite(capacity) || !Number.isFinite(load)) return reply.code(400).send({ error: "capacity dan load harus angka" });
    return { ring: ringStatus(load, capacity) };
  });

  // ---------------------------------------------------------- WebSocket (header Authorization saat tersambung)
  app.get("/ws", { websocket: true }, (socket, req) => {
    const claims = claimsOf(req);
    if (!claims) {
      socket.send(JSON.stringify({ type: "error", code: "UNAUTHORIZED", message: "Token tidak ada atau kedaluwarsa." }));
      socket.close(1008);
      return;
    }
    const userId = claims.sub;
    const session = new Session(() => now().getTime());
    const send = (m: unknown) => socket.send(JSON.stringify(m));
    socket.on("message", async (raw: Buffer) => {
      try {
        if (claims.exp * 1000 <= now().getTime()) return socket.close(1008);
        const parsed = ClientMessage.safeParse(JSON.parse(raw.toString()));
        if (!parsed.success) return send({ type: "error", code: "BAD_MESSAGE", message: "Pesan tidak valid." });
        const m = parsed.data;
        if (m.type === "approval.voice" || m.type === "approval.popup") {
          for (const o of await svc.actions.decide(userId, m.actionId, m.type === "approval.voice" ? "voice" : "popup", m.decision)) send(o);
          return;
        }
        for (const out of session.handle(m)) send(out);
        if (m.type === "transcript.final") {
          if (!limiter.allow(`model:${userId}`, PARAMS.rateLimitPerMin.model)) return send({ type: "error", code: "RATE_LIMITED", message: "Terlalu banyak permintaan." });
          for (const out of await svc.orchestrator.handle(userId, m.text)) send(out);
        }
      } catch (e) {
        send({ type: "error", code: e instanceof SyntaxError ? "BAD_JSON" : "INTERNAL", message: e instanceof SyntaxError ? "Pesan bukan JSON." : "Terjadi kesalahan." });
      }
    });
  });

  return app;
}
