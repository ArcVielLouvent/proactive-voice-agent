import websocket from "@fastify/websocket";
import type { FastifyInstance } from "fastify";
import { ClientMessage } from "./messages.js";
import { Session } from "./session.js";
import { PARAMS } from "../core/params.js";
import type { WsContext } from "./app.js";

/** WebSocket `/ws` (header Authorization saat tersambung). */
export async function registerWs(app: FastifyInstance, { svc, now, limiter, claimsOf }: WsContext): Promise<void> {
  await app.register(websocket, { options: { maxPayload: 64 * 1024 } });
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
}
