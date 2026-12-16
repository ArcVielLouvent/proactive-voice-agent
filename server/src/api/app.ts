import Fastify, { type FastifyInstance } from "fastify";
import websocket from "@fastify/websocket";
import { ClientMessage } from "./messages.js";
import { Session } from "./session.js";
import { ringStatus } from "../core/capacity.js";

export async function buildApp(): Promise<FastifyInstance> {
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
