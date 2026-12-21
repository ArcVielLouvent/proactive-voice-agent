import Fastify, { type FastifyInstance } from "fastify";
import websocket from "@fastify/websocket";
import { ClientMessage } from "./messages.js";
import { Session } from "./session.js";
import { ringStatus } from "../core/capacity.js";
import { z } from "zod";
import type { ModelRouter } from "../core/router.js";
import type { CommitmentRepo } from "../db/repo.js";
import { captureFromMaskedText } from "../core/capture.js";
import { RecipientBlockedError, type ReplyService } from "../core/reply.js";
import { FeatureDisabledError } from "../core/settings.js";
import type { FakeMailGateway } from "../core/mail.js";
import { isDemoProfile, listProfiles, seedDemo } from "../demo/demoService.js";

export interface AppDeps {
  router?: ModelRouter;
  repo?: CommitmentRepo;
  replies?: ReplyService;
  /** gateway email tiruan untuk mode demo */
  demoMail?: FakeMailGateway;
  now?: () => Date;
}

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

export async function buildApp(deps: AppDeps = {}): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });
  await app.register(websocket);

  app.get("/health", async () => ({ ok: true, service: "api" }));

  // Contoh sederhana jalur cepat: status cincin dari kapasitas dan beban (angka dihitung kode)
  app.get<{ Querystring: { capacity: string; load: string } }>("/capacity", async (req, reply) => {
    const capacity = Number(req.query.capacity);
    const load = Number(req.query.load);
    if (!Number.isFinite(capacity) || !Number.isFinite(load)) {
      return reply.code(400).send({ error: "capacity dan load harus angka" });
    }
    return { ring: ringStatus(load, capacity) };
  });

  // Identitas sementara lewat header x-user-id sampai JWT berumur pendek tersambung (NFR-SEC-02).
  const userOf = (headers: Record<string, unknown>): string | null => {
    const v = headers["x-user-id"];
    return typeof v === "string" && v.length > 0 && v.length <= 64 ? v : null;
  };
  const now = deps.now ?? (() => new Date());

  app.post("/capture", async (req, reply) => {
    const userId = userOf(req.headers);
    if (!userId) return reply.code(401).send({ error: "x-user-id diperlukan" });
    if (!deps.router || !deps.repo) return reply.code(503).send({ error: "penangkapan belum dikonfigurasi" });
    const body = CaptureBody.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "isi permintaan tidak valid" });
    try {
      const out = await captureFromMaskedText(deps.router, deps.repo, {
        userId, maskedText: body.data.maskedText, kind: body.data.kind, now: now(),
        ...(body.data.externalRef ? { externalRef: body.data.externalRef } : {}),
      });
      return { created: out.created, duplicates: out.duplicates, modelId: out.modelId, escalated: out.escalated };
    } catch (e) {
      // kegagalan dilaporkan jujur (NFR-REL-03); tidak ada klaim sukses palsu
      return reply.code(502).send({ error: "ekstraksi gagal", detail: e instanceof Error ? e.message : "tidak diketahui" });
    }
  });

  const ReplyBody = z.object({
    sourceMessageId: z.string().min(1).max(200),
    body: z.string().min(1).max(5000),
    to: z.array(z.string().max(320)).max(20).optional(),
    cc: z.array(z.string().max(320)).max(20).optional(),
    bcc: z.array(z.string().max(320)).max(20).optional(),
    replyAll: z.boolean().optional(),
  });
  app.post("/replies/propose", async (req, reply) => {
    const userId = userOf(req.headers);
    if (!userId) return reply.code(401).send({ error: "x-user-id diperlukan" });
    if (!deps.replies) return reply.code(503).send({ error: "balasan belum dikonfigurasi" });
    const body = ReplyBody.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "isi permintaan tidak valid" });
    try {
      const d = body.data;
      return await deps.replies.propose({ userId, sourceMessageId: d.sourceMessageId, body: d.body,
        ...(d.to ? { to: d.to } : {}), ...(d.cc ? { cc: d.cc } : {}), ...(d.bcc ? { bcc: d.bcc } : {}), ...(d.replyAll ? { replyAll: d.replyAll } : {}) });
    } catch (e) {
      if (e instanceof FeatureDisabledError) return reply.code(403).send({ error: "draf dan kirim balasan dimatikan pengguna" });
      if (e instanceof RecipientBlockedError) return reply.code(422).send({ error: e.message });
      throw e;
    }
  });

  app.get("/demo/profiles", async () => ({ profiles: listProfiles() }));
  let demoSeq = 0;
  app.post("/demo/session", async (req, reply) => {
    if (!deps.repo || !deps.demoMail) return reply.code(503).send({ error: "mode demo belum dikonfigurasi" });
    const prof = (req.body as { profile?: unknown } | null)?.profile;
    if (typeof prof !== "string" || !isDemoProfile(prof)) return reply.code(400).send({ error: "profil demo tidak dikenal" });
    return seedDemo(prof, { repo: deps.repo, mail: deps.demoMail, now: now(), suffix: String(++demoSeq) });
  });

  // Keputusan atas aksi tertunda lewat HTTP (setara pesan WebSocket approval.*): dipakai klien Android.
  const ActionDecision = z.object({ channel: z.enum(["voice", "popup"]), decision: z.enum(["approve", "reject", "modify", "ambiguous"]) });
  app.post<{ Params: { id: string } }>("/actions/:id/decision", async (req, reply) => {
    const userId = userOf(req.headers);
    if (!userId) return reply.code(401).send({ error: "x-user-id diperlukan" });
    if (!deps.replies) return reply.code(503).send({ error: "balasan belum dikonfigurasi" });
    const body = ActionDecision.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "isi permintaan tidak valid" });
    return { messages: await deps.replies.decide(req.params.id, body.data.channel, body.data.decision) };
  });

  app.get("/commitments", async (req, reply) => {
    const userId = userOf(req.headers);
    if (!userId) return reply.code(401).send({ error: "x-user-id diperlukan" });
    if (!deps.repo) return reply.code(503).send({ error: "penyimpanan belum dikonfigurasi" });
    const q = ListQuery.safeParse(req.query);
    if (!q.success) return reply.code(400).send({ error: "parameter tidak valid" });
    const opts = { ...(q.data.direction ? { direction: q.data.direction } : {}), ...(q.data.status ? { status: q.data.status } : {}) };
    return { commitments: await deps.repo.list(userId, opts) };
  });

  app.post<{ Params: { id: string } }>("/commitments/:id/decision", async (req, reply) => {
    const userId = userOf(req.headers);
    if (!userId) return reply.code(401).send({ error: "x-user-id diperlukan" });
    if (!deps.repo) return reply.code(503).send({ error: "penyimpanan belum dikonfigurasi" });
    const body = DecisionBody.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "isi permintaan tidak valid" });
    const out = await deps.repo.decide(userId, req.params.id, body.data.decision);
    if (!out) return reply.code(404).send({ error: "komitmen tidak ditemukan atau sudah diputuskan" });
    return out;
  });

  app.get("/ws", { websocket: true }, (socket) => {
    const session = new Session();
    socket.on("message", async (raw: Buffer) => {
      let parsed;
      try {
        parsed = ClientMessage.safeParse(JSON.parse(raw.toString()));
      } catch {
        socket.send(JSON.stringify({ type: "error", code: "BAD_JSON", message: "Pesan bukan JSON." }));
        return;
      }
      if (!parsed.success) {
        socket.send(JSON.stringify({ type: "error", code: "BAD_MESSAGE", message: "Pesan tidak valid." }));
        return;
      }
      const m = parsed.data;
      if ((m.type === "approval.voice" || m.type === "approval.popup") && deps.replies) {
        const out = await deps.replies.decide(m.actionId, m.type === "approval.voice" ? "voice" : "popup", m.decision);
        for (const o of out) socket.send(JSON.stringify(o));
        return;
      }
      for (const out of session.handle(m)) socket.send(JSON.stringify(out));
    });
  });

  return app;
}
