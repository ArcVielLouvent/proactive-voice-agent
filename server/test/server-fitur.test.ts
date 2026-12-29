import { describe, it, expect } from "vitest";
import { buildApp } from "../src/api/app.js";
import { createServices } from "../src/services.js";
import { issueToken } from "../src/core/auth.js";
import { ModelRouter, type LlmClient } from "../src/core/router.js";
import { textFromPayload } from "../src/google/gmail.js";
import type { CalEvent } from "../src/core/calendar.js";
import type { ServerMessage } from "../src/api/messages.js";

const SECRET = "rahasia-uji-yang-panjangnya-lebih-dari-32-karakter";
const NOW = new Date("2027-01-11T07:00:00+07:00");
const H = { authorization: `Bearer ${issueToken(SECRET, "u1", "google", NOW.getTime()).token}` };
const event = (id: string, title: string, hm: string, extra: Partial<CalEvent> = {}): CalEvent => ({
  id, title, start: new Date(`2027-01-12T${hm}:00+07:00`), end: new Date(new Date(`2027-01-12T${hm}:00+07:00`).getTime() + 3_600_000),
  isHost: true, attendeeCount: 0, hasConference: false, hasDescription: false, hasDocs: false, busy: true, ...extra,
});

function setup(replies: string[] = []) {
  const seen: string[] = [];
  const client: LlmClient = { id: "uji", complete: async (r) => { seen.push(r.prompt); return replies.shift() ?? "{}"; } };
  const router = new ModelRouter({ U: [client], P: [client], B: [client], BG: [client] });
  const svc = createServices({ JWT_SECRET: SECRET }, { router, now: () => NOW });
  return { svc, seen };
}
const texts = (m: ServerMessage[]) => m.map((x) => (x.type === "assistant.sentence" ? x.text : "")).join(" ");
const approvalOf = (m: ServerMessage[]) => m.find((x) => x.type === "approval.request") as Extract<ServerMessage, { type: "approval.request" }>;
const range = [new Date("2027-01-12T00:00:00+07:00"), new Date("2027-01-13T00:00:00+07:00")] as const;

describe("ubah dan batalkan acara (FR-CAL-04)", () => {
  it("pindah hanya setelah disetujui, lamanya dipertahankan", async () => {
    const { svc } = setup(['{"tool":"move_event","title":"evaluasi","startIso":"2027-01-12T15:00:00+07:00"}']);
    svc.demoCalendar.add("u1", event("e1", "Rapat Evaluasi", "10:00"));
    const req = approvalOf(await svc.orchestrator.handle("u1", "geser rapat evaluasi ke jam 3 sore"));
    expect(req.tier).toBe("R2");
    expect((await svc.calendar.listEvents("u1", ...range))[0]!.start.toISOString()).toBe("2027-01-12T03:00:00.000Z");
    await svc.actions.decide("u1", req.actionId, "popup", "approve");
    const [e] = await svc.calendar.listEvents("u1", ...range);
    expect([e!.start.toISOString(), e!.end.toISOString()]).toEqual(["2027-01-12T08:00:00.000Z", "2027-01-12T09:00:00.000Z"]);
  });
  it("batal rapat berpeserta butuh dua konfirmasi", async () => {
    const { svc } = setup(['{"tool":"cancel_event","title":"sinkron"}']);
    svc.demoCalendar.add("u1", event("e1", "Sinkronisasi", "10:00", { attendeeCount: 3 }));
    const req = approvalOf(await svc.orchestrator.handle("u1", "batalin sinkron"));
    expect(req.tier).toBe("R3");
    await svc.actions.decide("u1", req.actionId, "voice", "approve");
    expect(await svc.calendar.listEvents("u1", ...range)).toHaveLength(1);
    await svc.actions.decide("u1", req.actionId, "popup", "approve");
    expect(await svc.calendar.listEvents("u1", ...range)).toHaveLength(0);
  });
  it("tidak menebak bila cocok lebih dari satu, dan tidak mengubah rapat orang lain", async () => {
    const { svc } = setup(['{"tool":"cancel_event","title":"rapat"}', '{"tool":"cancel_event","title":"dosen"}']);
    for (const e of [event("a", "Rapat A", "09:00"), event("b", "Rapat B", "11:00"), event("c", "Bimbingan dosen", "13:00", { isHost: false, attendeeCount: 4 })]) svc.demoCalendar.add("u1", e);
    expect(texts(await svc.orchestrator.handle("u1", "x"))).toContain("Yang mana");
    expect(texts(await svc.orchestrator.handle("u1", "y"))).toContain("bukan penyelenggara");
  });
});

describe("isi email lengkap (FR-MAIL-06)", () => {
  it("mengambil teks biasa; HTML dibersihkan bila tidak ada teks biasa", () => {
    const b = (s: string) => Buffer.from(s).toString("base64url");
    expect(textFromPayload({ mimeType: "multipart/alternative", parts: [{ mimeType: "text/html", body: { data: b("<p>html</p>") } }, { mimeType: "text/plain", body: { data: b("teks biasa") } }] })).toBe("teks biasa");
    expect(textFromPayload({ mimeType: "text/html", body: { data: b("<style>x{}</style><p>Halo &amp; salam</p>") } })).toBe("Halo & salam");
    expect(textFromPayload(undefined)).toBe("");
  });
  it("draf balasan memakai isi email yang sudah disamarkan", async () => {
    const { svc, seen } = setup(['{"tool":"reply","sender":"Rina","intent":"oke"}', '{"body":"Baik Bu."}']);
    svc.demoMail.add({ id: "1", channel: "gmail", senderName: "Bu Rina", senderAddress: "rina@a.example", snippet: "Tolong hubungi 081234567890 ya" });
    await svc.orchestrator.handle("u1", "balas rina");
    expect(seen.at(-1)).not.toContain("081234567890");
  });
});

describe("pengingat ditahan, transkrip, dan hapus data", () => {
  it("pengingat yang ditahan disebut di briefing", async () => {
    const { svc } = setup();
    svc.demoCalendar.add("u1", { ...event("e1", "Rapat Pagi", "10:00"), start: new Date("2027-01-11T09:00:00+07:00"), end: new Date("2027-01-11T10:00:00+07:00") });
    await svc.reminders.insert("u1", [{ eventId: "e1", role: "host", leadMinutes: 60, fireAt: new Date("2027-01-11T06:00:00+07:00"), status: "SCHEDULED" } as never]);
    const [r] = await svc.reminders.listActive("u1", "e1");
    await svc.reminders.setStatus(r!.id, "HELD");
    const app = await buildApp(svc, { now: () => NOW });
    const out = (await app.inject({ method: "GET", url: "/briefing", headers: H })).json() as { spoken: string };
    expect(out.spoken).toContain("Pengingat yang saya tahan: Rapat Pagi");
    await app.close();
  });
  it("ucapan persetujuan masuk audit dalam bentuk tersamar (FR-APPR-07)", async () => {
    const { svc } = setup(['{"tool":"add_task","title":"x"}']);
    const req = approvalOf(await svc.orchestrator.handle("u1", "catat"));
    const spy: string[] = [];
    const real = svc.audit.append.bind(svc.audit);
    svc.audit.append = async (u, e, d, at, id) => { spy.push(d); return real(u, e, d, at, id); };
    await svc.actions.decide("u1", req.actionId, "voice", "approve", "iya, kabari 081234567890");
    expect(spy.join(" ")).toContain("ucapan=");
    expect(spy.join(" ")).not.toContain("081234567890");
  });
  it("hapus data butuh kata konfirmasi (NFR-PRV-04)", async () => {
    const { svc } = setup();
    await svc.repo.createTask("u1", { title: "rahasia" });
    const app = await buildApp(svc, { now: () => NOW });
    expect((await app.inject({ method: "DELETE", url: "/account", headers: H, payload: {} })).statusCode).toBe(400);
    expect(await svc.repo.listOpenTasks("u1")).toHaveLength(1);
    expect((await app.inject({ method: "DELETE", url: "/account", headers: H, payload: { confirm: "HAPUS" } })).json()).toEqual({ erased: true });
    expect(await svc.repo.listOpenTasks("u1")).toHaveLength(0);
    await app.close();
  });
});
