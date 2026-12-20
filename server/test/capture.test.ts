import { describe, it, expect } from "vitest";
import { captureFromMaskedText } from "../src/core/capture.js";
import { InMemoryRepo } from "../src/db/repo.js";
import { ModelRouter, type LlmClient } from "../src/core/router.js";
import { buildApp } from "../src/api/app.js";

const reply = JSON.stringify({ commitments: [
  { title: "Kumpulkan laporan praktikum", direction: "saya", counterpart: "Bu Rina", dueIso: "2026-12-21T16:59:00+07:00", estimateMinutes: 90, confidence: 0.9, context: "kuliah" },
  { title: "Kirim materi presentasi", direction: "mereka", counterpart: "Dimas", confidence: 0.8 },
] });
const client = (text: string): LlmClient => ({ id: "m", complete: async () => text });
const router = (text = reply) => new ModelRouter({ U: [client(text)], P: [client(text)], B: [client(text)], BG: [client(text)] });
const NOW = new Date("2026-12-19T03:00:00Z");

describe("alur tangkap", () => {
  it("menyimpan komitmen PROPOSED, bukan tugas (FR-CAP-03)", async () => {
    const repo = new InMemoryRepo();
    const out = await captureFromMaskedText(router(), repo, { userId: "u1", maskedText: "pesan [EMAIL_1]", kind: "notification", now: NOW });
    expect(out.created).toHaveLength(2);
    expect(out.created.every((c) => c.status === "PROPOSED")).toBe(true);
    expect(repo.tasks).toHaveLength(0);
  });
  it("sumber yang sama tidak menggandakan komitmen (FR-CAP-04)", async () => {
    const repo = new InMemoryRepo();
    const i = { userId: "u1", maskedText: "pesan sama", kind: "notification" as const, now: NOW };
    await captureFromMaskedText(router(), repo, i);
    const again = await captureFromMaskedText(router(), repo, i);
    expect(again.created).toHaveLength(0);
    expect(again.duplicates).toBe(2);
    expect(await repo.list("u1")).toHaveLength(2);
  });
  it("persetujuan membuat tugas; penolakan tidak; tidak dapat diputuskan dua kali", async () => {
    const repo = new InMemoryRepo();
    const { created } = await captureFromMaskedText(router(), repo, { userId: "u1", maskedText: "x", kind: "share", now: NOW });
    const ok = await repo.decide("u1", created[0]!.id, "approve");
    expect(ok!.commitment.status).toBe("ACTIVE");
    expect(ok!.task!.title).toBe("Kumpulkan laporan praktikum");
    const no = await repo.decide("u1", created[1]!.id, "reject");
    expect(no!.commitment.status).toBe("REJECTED");
    expect(await repo.decide("u1", created[0]!.id, "approve")).toBeNull();
    expect(repo.tasks).toHaveLength(1);
  });
  it("data pengguna terisolasi", async () => {
    const repo = new InMemoryRepo();
    const { created } = await captureFromMaskedText(router(), repo, { userId: "u1", maskedText: "x", kind: "share", now: NOW });
    expect(await repo.list("u2")).toHaveLength(0);
    expect(await repo.decide("u2", created[0]!.id, "approve")).toBeNull();
  });
  it("buku dua arah: daftar per arah", async () => {
    const repo = new InMemoryRepo();
    await captureFromMaskedText(router(), repo, { userId: "u1", maskedText: "x", kind: "share", now: NOW });
    expect((await repo.list("u1", { direction: "saya" })).map((c) => c.title)).toEqual(["Kumpulkan laporan praktikum"]);
    expect((await repo.list("u1", { direction: "mereka" })).map((c) => c.title)).toEqual(["Kirim materi presentasi"]);
  });
});

describe("API tangkap", () => {
  const mk = async () => buildApp({ router: router(), repo: new InMemoryRepo(), now: () => NOW });
  const H = { "x-user-id": "u1" };
  it("menolak tanpa identitas dan isi tidak valid", async () => {
    const app = await mk();
    expect((await app.inject({ method: "POST", url: "/capture", payload: { maskedText: "a", kind: "share" } })).statusCode).toBe(401);
    expect((await app.inject({ method: "POST", url: "/capture", headers: H, payload: { kind: "share" } })).statusCode).toBe(400);
    await app.close();
  });
  it("alur lengkap: tangkap, daftar, setujui", async () => {
    const app = await mk();
    const cap = await app.inject({ method: "POST", url: "/capture", headers: H, payload: { maskedText: "pesan tugas", kind: "notification" } });
    expect(cap.statusCode).toBe(200);
    const id = cap.json().created[0].id as string;
    const list = await app.inject({ method: "GET", url: "/commitments?direction=saya", headers: H });
    expect(list.json().commitments).toHaveLength(1);
    const dec = await app.inject({ method: "POST", url: `/commitments/${id}/decision`, headers: H, payload: { decision: "approve" } });
    expect(dec.statusCode).toBe(200);
    expect(dec.json().task.title).toBeTruthy();
    expect((await app.inject({ method: "POST", url: `/commitments/${id}/decision`, headers: H, payload: { decision: "approve" } })).statusCode).toBe(404);
    await app.close();
  });
  it("kegagalan model dilaporkan jujur (502), bukan sukses palsu", async () => {
    const bad = new ModelRouter({ U: [client("bukan json {")], P: [client("bukan json {")], B: [], BG: [] });
    const app = await buildApp({ router: bad, repo: new InMemoryRepo() });
    const r = await app.inject({ method: "POST", url: "/capture", headers: H, payload: { maskedText: "x", kind: "share" } });
    expect(r.statusCode).toBe(502);
    await app.close();
  });
  it("tanpa konfigurasi: 503", async () => {
    const app = await buildApp();
    expect((await app.inject({ method: "POST", url: "/capture", headers: H, payload: { maskedText: "x", kind: "share" } })).statusCode).toBe(503);
    await app.close();
  });
});
