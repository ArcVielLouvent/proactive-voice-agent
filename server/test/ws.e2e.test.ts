import { registerWs } from "../src/api/ws.js";
import { describe, it, expect } from "vitest";
import { buildApp } from "../src/api/app.js";
import { ReplyService } from "../src/core/reply.js";
import { FakeMailGateway } from "../src/core/mail.js";
import { DEFAULT_SETTINGS } from "../src/core/settings.js";
import { issueToken } from "../src/core/auth.js";
import { createServices } from "../src/services.js";

const SRC = { id: "m1", channel: "gmail" as const, senderName: "Bu Rina", senderAddress: "rina@kampus.ac.id", snippet: "Mohon kirim revisi laporan", subject: "Revisi" };
const SECRET = "rahasia-uji-yang-panjangnya-lebih-dari-32-karakter";
const H = { authorization: `Bearer ${issueToken(SECRET, "u1", "google").token}` };

async function setup(settings = DEFAULT_SETTINGS) {
  const svc = createServices({ JWT_SECRET: SECRET });
  await svc.settings.update("u1", settings);
  svc.demoMail.add(SRC);
  const app = await buildApp(svc, { websocket: registerWs });
  await app.ready();
  const audit = { verify: () => svc.audit.verify("u1") };
  return { app, mail: svc.demoMail, audit, svc };
}
const nextMsg = (ws: { once: (e: string, f: (d: Buffer) => void) => void }) =>
  new Promise<Record<string, unknown>>((res) => ws.once("message", (d) => res(JSON.parse(d.toString()))));

describe("end-to-end lewat REST dan WebSocket", () => {
  it("usul lewat REST, dua konfirmasi lewat WebSocket, terkirim sekali, audit valid", async () => {
    const { app, mail, audit } = await setup();
    const prop = await app.inject({ method: "POST", url: "/replies/propose", headers: H, payload: { sourceMessageId: "m1", body: "Baik Bu, saya kirim Sabtu." } });
    expect(prop.statusCode).toBe(200);
    const actionId = prop.json().actionId as string;

    const ws = await app.injectWS("/ws", { headers: H });
    ws.send(JSON.stringify({ type: "approval.voice", actionId, decision: "approve" }));
    const final = await nextMsg(ws);
    expect(final.type).toBe("approval.request");
    expect(mail.sent).toHaveLength(0);

    ws.send(JSON.stringify({ type: "approval.voice", actionId, decision: "approve" })); // ucapan tidak cukup
    const hint = await nextMsg(ws);
    expect(hint).toMatchObject({ type: "assistant.sentence" });
    expect(String(hint.text)).toContain("ketuk");
    expect(mail.sent).toHaveLength(0);
    ws.send(JSON.stringify({ type: "approval.popup", actionId, decision: "approve" }));
    const done = await nextMsg(ws);
    expect(done).toMatchObject({ type: "action.result", status: "EXECUTED" });
    expect(mail.sent).toHaveLength(1);
    expect((await audit.verify()).ok).toBe(true);
    ws.terminate();
    await app.close();
  });
  it("REST: 401 tanpa identitas, 403 saat dimatikan, 422 bila pesan asal tidak ada", async () => {
    const { app } = await setup();
    const p = { sourceMessageId: "m1", body: "x" };
    expect((await app.inject({ method: "POST", url: "/replies/propose", payload: p })).statusCode).toBe(401);
    expect((await app.inject({ method: "POST", url: "/replies/propose", headers: H, payload: { sourceMessageId: "tidak-ada", body: "x" } })).statusCode).toBe(422);
    await app.close();
    const off = await setup({ ...DEFAULT_SETTINGS, replyDraftingEnabled: false });
    expect((await off.app.inject({ method: "POST", url: "/replies/propose", headers: H, payload: p })).statusCode).toBe(403);
    await off.app.close();
  });
  it("pesan WebSocket tidak valid ditolak", async () => {
    const { app } = await setup();
    const ws = await app.injectWS("/ws", { headers: H });
    ws.send(JSON.stringify({ type: "hack" }));
    expect(await nextMsg(ws)).toMatchObject({ type: "error", code: "BAD_MESSAGE" });
    ws.terminate();
    await app.close();
  });
});

describe("keputusan aksi lewat HTTP (klien Android)", () => {
  it("dua konfirmasi lewat REST: suara ditolak di tahap akhir, ketukan mengirim sekali", async () => {
    const { app, mail } = await setup();
    const prop = await app.inject({ method: "POST", url: "/replies/propose", headers: H, payload: { sourceMessageId: "m1", body: "Baik Bu." } });
    const id = prop.json().actionId as string;
    const first = await app.inject({ method: "POST", url: `/actions/${id}/decision`, headers: H, payload: { channel: "popup", decision: "approve" } });
    expect(first.json().messages[0]).toMatchObject({ type: "approval.request" });
    const voice = await app.inject({ method: "POST", url: `/actions/${id}/decision`, headers: H, payload: { channel: "voice", decision: "approve" } });
    expect(voice.json().messages[0]).toMatchObject({ type: "assistant.sentence" });
    expect(mail.sent).toHaveLength(0);
    const fin = await app.inject({ method: "POST", url: `/actions/${id}/decision`, headers: H, payload: { channel: "popup", decision: "approve" } });
    expect(fin.json().messages[0]).toMatchObject({ type: "action.result", status: "EXECUTED" });
    expect(mail.sent).toHaveLength(1);
    expect((await app.inject({ method: "POST", url: `/actions/${id}/decision`, payload: { channel: "popup", decision: "approve" } })).statusCode).toBe(401);
    expect((await app.inject({ method: "POST", url: `/actions/${id}/decision`, headers: H, payload: { channel: "x", decision: "approve" } })).statusCode).toBe(400);
    await app.close();
  });
});
