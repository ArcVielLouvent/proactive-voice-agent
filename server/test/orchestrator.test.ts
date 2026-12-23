import { describe, it, expect } from "vitest";
import { createServices } from "../src/services.js";
import { ModelRouter, type LlmClient } from "../src/core/router.js";
import type { ServerMessage } from "../src/api/messages.js";

/** Model tiruan: menjawab dengan JSON yang ditentukan uji, dan mencatat apa yang diterimanya. */
function setup(replies: string[]) {
  const seen: string[] = [];
  const client: LlmClient = { id: "uji", complete: async (r) => { seen.push(r.prompt); return replies.shift() ?? "{}"; } };
  const router = new ModelRouter({ U: [client], P: [client], B: [client], BG: [client] });
  const now = new Date("2027-01-11T07:00:00+07:00");
  const svc = createServices({}, { router, now: () => now });
  return { svc, seen, now };
}
const texts = (m: ServerMessage[]) => m.map((x) => (x.type === "assistant.sentence" ? x.text : "")).join(" ");
const approvalOf = (m: ServerMessage[]) => m.find((x) => x.type === "approval.request") as Extract<ServerMessage, { type: "approval.request" }>;

describe("perintah bebas", () => {
  it("tambah tugas: baru tersimpan setelah disetujui", async () => {
    const { svc } = setup(['{"tool":"add_task","title":"Cicil laporan","estimateMinutes":90}']);
    const req = approvalOf(await svc.orchestrator.handle("u1", "eh catetin dong gue mesti nyicil laporan sejam setengah"));
    expect(req.tier).toBe("R1");
    expect(await svc.repo.listOpenTasks("u1")).toHaveLength(0);
    await svc.actions.decide("u1", req.actionId, "voice", "approve");
    expect((await svc.repo.listOpenTasks("u1"))[0]).toMatchObject({ title: "Cicil laporan", estMinutes: 90 });
  });
  it("acara dengan undangan adalah R3 dan data pribadi tidak dikirim ke model", async () => {
    const { svc, seen } = setup(['{"tool":"create_event","title":"Diskusi","startIso":"2027-01-12T10:00:00+07:00","durationMinutes":60,"attendees":["[EMAIL_1]"]}']);
    const req = approvalOf(await svc.orchestrator.handle("u1", "jadwalin diskusi besok jam 10 sama budi@contoh.example"));
    expect(seen[0]).not.toContain("budi@contoh.example");
    expect(req.tier).toBe("R3");
    expect(req.readback).toContain("budi@contoh.example");
    const at = new Date("2027-01-12T00:00:00+07:00");
    const events = () => svc.calendar.listEvents("u1", at, new Date(+at + 86_400_000));
    await svc.actions.decide("u1", req.actionId, "voice", "approve");
    expect(await events()).toHaveLength(0);
    await svc.actions.decide("u1", req.actionId, "popup", "approve");
    expect(await events()).toHaveLength(1);
  });
  it("balas: penerima tidak ditebak bila nama cocok dengan dua orang", async () => {
    const { svc } = setup(['{"tool":"reply","sender":"Rina","intent":"oke"}']);
    for (const [id, a] of [["1", "rina@a.example"], ["2", "rina@b.example"]] as const) svc.demoMail.add({ id, channel: "gmail", senderName: "Rina", senderAddress: a, snippet: "halo" });
    const out = await svc.orchestrator.handle("u1", "balas rina oke");
    expect(texts(out)).toContain("Yang mana");
    expect(svc.demoMail.sent).toHaveLength(0);
  });
  it("balas: draf lalu dua konfirmasi", async () => {
    const { svc } = setup(['{"tool":"reply","sender":"Rina","intent":"besok saya kirim"}', '{"body":"Baik Bu, besok saya kirim."}']);
    svc.demoMail.add({ id: "1", channel: "gmail", senderName: "Bu Rina", senderAddress: "rina@a.example", snippet: "Mana revisinya?" });
    const req = approvalOf(await svc.orchestrator.handle("u1", "balas bu rina bilang besok saya kirim"));
    expect(req.readback).toContain("rina@a.example");
    await svc.actions.decide("u1", req.actionId, "voice", "approve");
    await svc.actions.decide("u1", req.actionId, "popup", "approve");
    expect(svc.demoMail.sent).toHaveLength(1);
  });
  it("tanpa model sungguhan: mengaku tidak bisa, tidak mengarang", async () => {
    const svc = createServices({});
    const out = await svc.orchestrator.handle("u1", "bikinin jadwal dong");
    expect(out[0]).toMatchObject({ type: "error", code: "COMMAND_FAILED" });
  });
  it("keluaran model di luar skema menjadi pertanyaan balik", async () => {
    const { svc } = setup(['{"tool":"hapus_semua"}', '{"tool":"hapus_semua"}']);
    expect(texts(await svc.orchestrator.handle("u1", "x"))).toContain("belum paham");
  });
  it("aksi yang sama dari dua persetujuan bersamaan hanya berjalan sekali", async () => {
    const { svc } = setup(['{"tool":"add_task","title":"Sekali saja"}']);
    const req = approvalOf(await svc.orchestrator.handle("u1", "catat"));
    await Promise.all([1, 2, 3].map(() => svc.actions.decide("u1", req.actionId, "popup", "approve")));
    expect(await svc.repo.listOpenTasks("u1")).toHaveLength(1);
  });
});
