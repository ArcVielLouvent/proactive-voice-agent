import { registerWs } from "../src/api/ws.js";
import { describe, it, expect } from "vitest";
import { createSign, generateKeyPairSync } from "node:crypto";
import { buildApp } from "../src/api/app.js";
import { createServices } from "../src/services.js";
import { RateLimiter, issueToken, verifyGoogleIdToken, verifyToken, type Jwk } from "../src/core/auth.js";
import { SecretBox } from "../src/core/crypto.js";

const SECRET = "rahasia-uji-yang-panjangnya-lebih-dari-32-karakter";
const bearerOf = (u: string) => ({ authorization: `Bearer ${issueToken(SECRET, u, "google").token}` });
const SRC = { id: "m1", channel: "gmail" as const, senderName: "Bu Rina", senderAddress: "rina@kampus.ac.id", snippet: "Kirim revisi", subject: "Revisi" };

describe("token akses (NFR-SEC-02)", () => {
  it("sah, lalu ditolak setelah kedaluwarsa, diubah, atau beda rahasia", () => {
    const { token, expiresIn } = issueToken(SECRET, "u1", "google", 0);
    expect(verifyToken(SECRET, token, 1000)).toMatchObject({ sub: "u1" });
    expect(verifyToken(SECRET, token, (expiresIn + 1) * 1000)).toBeNull();
    expect(verifyToken("x".repeat(40), token, 1000)).toBeNull();
    const [h, , s] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ sub: "u2", kind: "google", iat: 0, exp: 9e9 })).toString("base64url");
    expect(verifyToken(SECRET, `${h}.${forged}.${s}`, 1000)).toBeNull();
    const none = Buffer.from('{"alg":"none"}').toString("base64url");
    expect(verifyToken(SECRET, `${none}.${forged}.`, 1000)).toBeNull();
  });
  it("header x-user-id lama tidak lagi memberi akses", async () => {
    const app = await buildApp(createServices({ JWT_SECRET: SECRET }));
    for (const url of ["/commitments", "/tasks", "/briefing", "/plan", "/settings", "/audit/verify"]) {
      expect((await app.inject({ method: "GET", url, headers: { "x-user-id": "u1" } })).statusCode).toBe(401);
    }
    await app.close();
  });
  it("WebSocket tanpa token ditutup", async () => {
    const app = await buildApp(createServices({ JWT_SECRET: SECRET }), { websocket: registerWs });
    await app.ready();
    let code = 0;
    const ws = await app.injectWS("/ws", {}, { onInit: (s) => s.on("close", (c: number) => (code = c)) });
    await new Promise((r) => setTimeout(r, 50));
    expect(code).toBe(1008);
    ws.terminate();
    await app.close();
  });
  it("rahasia pendek ditolak saat mulai", () => {
    expect(() => createServices({ JWT_SECRET: "pendek" })).toThrow();
  });
  it("pembatas laju", () => {
    let t = 0;
    const l = new RateLimiter(() => t);
    expect([l.allow("a", 2), l.allow("a", 2), l.allow("a", 2)]).toEqual([true, true, false]);
    t = 61_000;
    expect(l.allow("a", 2)).toBe(true);
  });
});

describe("isolasi pengguna (NFR-SEC-04)", () => {
  it("pengguna lain tidak bisa menyetujui aksi orang, lewat REST maupun WebSocket", async () => {
    const svc = createServices({ JWT_SECRET: SECRET });
    svc.demoMail.add(SRC);
    const app = await buildApp(svc, { websocket: registerWs });
    await app.ready();
    const prop = await app.inject({ method: "POST", url: "/replies/propose", headers: bearerOf("korban"), payload: { sourceMessageId: "m1", body: "Baik." } });
    const id = prop.json().actionId as string;
    for (let i = 0; i < 2; i++) {
      const r = await app.inject({ method: "POST", url: `/actions/${id}/decision`, headers: bearerOf("penyerang"), payload: { channel: "popup", decision: "approve" } });
      expect(r.json().messages[0]).toMatchObject({ code: "UNKNOWN_ACTION" });
    }
    expect(svc.demoMail.sent).toHaveLength(0);
    expect(await svc.actions.statusOf("korban", id)).toBe("AWAITING_FIRST");
    await app.close();
  });
  it("saklar pengguna dibaca server", async () => {
    const svc = createServices({ JWT_SECRET: SECRET });
    svc.demoMail.add(SRC);
    const app = await buildApp(svc, { websocket: registerWs });
    const put = await app.inject({ method: "PUT", url: "/settings", headers: bearerOf("u1"), payload: { replyDraftingEnabled: false, timezone: "Asia/Makassar" } });
    expect(put.json()).toMatchObject({ replyDraftingEnabled: false, timezone: "Asia/Makassar", voiceEnabled: true });
    const p = { sourceMessageId: "m1", body: "x" };
    expect((await app.inject({ method: "POST", url: "/replies/propose", headers: bearerOf("u1"), payload: p })).statusCode).toBe(403);
    expect((await app.inject({ method: "POST", url: "/replies/propose", headers: bearerOf("u2"), payload: p })).statusCode).toBe(200);
    expect((await app.inject({ method: "PUT", url: "/settings", headers: bearerOf("u1"), payload: { dayStartMin: 1300, dayEndMin: 600 } })).statusCode).toBe(400);
    expect((await app.inject({ method: "PUT", url: "/settings", headers: bearerOf("u1"), payload: { isAdmin: true } })).statusCode).toBe(400);
    await app.close();
  });
});

describe("sandi dan ID token Google", () => {
  it("SecretBox: hanya pemilik yang bisa membuka, perubahan terdeteksi", () => {
    const box = new SecretBox("k".repeat(32));
    const sealed = box.seal("refresh-token", "u1");
    expect(sealed).not.toContain("refresh-token");
    expect(box.open(sealed, "u1")).toBe("refresh-token");
    expect(() => box.open(sealed, "u2")).toThrow();
    const bytes = Buffer.from(sealed, "base64");
    bytes[bytes.length - 1]! ^= 1;
    expect(() => box.open(bytes.toString("base64"), "u1")).toThrow();
  });
  it("ID token RS256: tanda tangan, penerbit, audiens, dan masa berlaku diperiksa", () => {
    const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const keys: Jwk[] = [{ ...publicKey.export({ format: "jwk" }), kid: "k1" }];
    const make = (claims: object, alg = "RS256") => {
      const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
      const data = `${enc({ alg, kid: "k1" })}.${enc(claims)}`;
      return `${data}.${createSign("RSA-SHA256").update(data).sign(privateKey).toString("base64url")}`;
    };
    const ok = { iss: "https://accounts.google.com", aud: "klien", sub: "123", exp: 2000, email: "a@b.example" };
    expect(verifyGoogleIdToken(make(ok), keys, "klien", 1_000_000)).toMatchObject({ sub: "123" });
    expect(verifyGoogleIdToken(make({ ...ok, aud: "lain" }), keys, "klien", 1_000_000)).toBeNull();
    expect(verifyGoogleIdToken(make({ ...ok, iss: "https://jahat.example" }), keys, "klien", 1_000_000)).toBeNull();
    expect(verifyGoogleIdToken(make(ok), keys, "klien", 3_000_000)).toBeNull();
    expect(verifyGoogleIdToken(make(ok, "HS256"), keys, "klien", 1_000_000)).toBeNull();
  });
});
