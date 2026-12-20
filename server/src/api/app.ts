import Fastify, { type FastifyInstance } from "fastify";
import websocket from "@fastify/websocket";
import { ClientMessage } from "./messages.js";
import { Session } from "./session.js";
import { ringStatus } from "../core/capacity.js";
import { z } from "zod";
import type { ModelRouter } from "../core/router.js";
import type { CommitmentRepo } from "../db/repo.js";
import { captureFromMaskedText } from "../core/capture.js";

export interface AppDeps {
  router?: ModelRouter;
  repo?: CommitmentRepo;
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
    socket.on("message", (raw: Buffer) => {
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
      for (const out of session.handle(parsed.data)) socket.send(JSON.stringify(out));
    });
  });

  return app;
}
