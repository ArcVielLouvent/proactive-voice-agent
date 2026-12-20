import { describe, it, expect } from "vitest";
import { FakeSink, ReminderService, buildReminderText, type EventMeta, type UserContext } from "../src/worker/reminderService.js";
import { InMemoryReminderStore } from "../src/worker/reminderStore.js";

const WIB = 420;
const wib = (day: number, h: number, m = 0) => new Date(Date.UTC(2026, 11, day, h, m) - WIB * 60_000);
const quiet = { startMin: 22 * 60, endMin: 6 * 60, tzOffsetMin: WIB };
const baseGate = { minutesIntoDay: 9 * 60, quiet: { startMin: 22 * 60, endMin: 6 * 60 }, mode: { focus: false, call: false, dnd: false }, usedThisHour: 0, usedToday: 0, voiceAllowed: false };

function setup(over: Partial<EventMeta> = {}, gate = baseGate) {
  const store = new InMemoryReminderStore();
  const sink = new FakeSink();
  const metaMap = new Map<string, EventMeta>();
  const users = (): UserContext => ({ quiet, gate: () => gate });
  const svc = new ReminderService({ store, sink, users, tz: WIB, meta: { get: async (_u, id) => metaMap.get(id) ?? null } });
  const meta = (id: string, start: Date, isHost: boolean): EventMeta => ({ title: "Sprint review", start, isHost, hasDescription: false, hasDocs: false, attendeeCount: 3, hasPrepTask: false, ...over });
  return { svc, store, sink, metaMap, meta };
}

describe("pengingat meeting (worker)", () => {
  it("peserta: meeting 10.00 diingatkan sekali pukul 08.00 dengan alasan", async () => {
    const { svc, sink, metaMap, meta } = setup();
    const start = wib(21, 10);
    metaMap.set("e1", meta("e1", start, false));
    await svc.syncEvent("u1", { id: "e1", start, isHost: false }, wib(21, 6));
    expect((await svc.tick(wib(21, 7, 59))).delivered).toBe(0);
    expect((await svc.tick(wib(21, 8, 0))).delivered).toBe(1);
    expect(sink.sent[0]!.n.body).toContain("pukul 10.00");
    expect(sink.sent[0]!.n.body).toContain("peserta");
    expect((await svc.tick(wib(21, 8, 1))).delivered).toBe(0); // tidak terkirim ganda
  });
  it("host: pengingat 3 jam dan 1 jam, menyebut yang belum siap dan menawarkan bantuan", async () => {
    const { svc, sink, metaMap, meta } = setup();
    const start = wib(21, 14);
    metaMap.set("e2", meta("e2", start, true));
    await svc.syncEvent("u1", { id: "e2", start, isHost: true }, wib(21, 6));
    await svc.tick(wib(21, 11, 0));
    await svc.tick(wib(21, 13, 0));
    expect(sink.sent).toHaveLength(2);
    const body = sink.sent[0]!.n.body;
    expect(body).toContain("penyelenggara");
    expect(body).toContain("agenda");
    expect(body).toContain("tugas persiapan");
    expect(body).toContain("Mau saya bantu");
    expect(sink.sent[0]!.n.title).toContain("3 jam");
    expect(sink.sent[1]!.n.title).toContain("1 jam");
  });
  it("event diubah: pengingat lama dibatalkan dan yang baru dijadwalkan; dibatalkan: semua batal", async () => {
    const { svc, store, sink, metaMap, meta } = setup();
    const s1 = wib(21, 14), s2 = wib(21, 16);
    metaMap.set("e3", meta("e3", s1, false));
    await svc.syncEvent("u1", { id: "e3", start: s1, isHost: false }, wib(21, 6));
    const r = await svc.syncEvent("u1", { id: "e3", start: s2, isHost: false }, wib(21, 6));
    expect(r).toEqual({ created: 1, cancelled: 1 });
    metaMap.set("e3", meta("e3", s2, false));
    await svc.tick(wib(21, 12, 5)); // waktu pengingat lama (12.00) tidak lagi terkirim; baru 14.00
    expect(sink.sent).toHaveLength(0);
    await svc.tick(wib(21, 14, 0));
    expect(sink.sent).toHaveLength(1);
    const c = await svc.syncEvent("u1", { id: "e3", start: s2, isHost: false, cancelled: true }, wib(21, 14, 1));
    expect(c.cancelled).toBeGreaterThanOrEqual(0);
    expect((await store.listActive("u1", "e3")).length).toBe(0);
  });
  it("mode fokus menunda, lalu terkirim setelah fokus selesai selama event belum mulai", async () => {
    let focus = true;
    const store = new InMemoryReminderStore(); const sink = new FakeSink();
    const start = wib(21, 10);
    const svc = new ReminderService({ store, sink, tz: WIB,
      users: () => ({ quiet, gate: () => ({ ...baseGate, mode: { focus, call: false, dnd: false } }) }),
      meta: { get: async () => ({ title: "Rapat", start, isHost: false, hasDescription: true, hasDocs: true, attendeeCount: 2, hasPrepTask: true }) } });
    await svc.syncEvent("u1", { id: "e4", start, isHost: false }, wib(21, 6));
    expect((await svc.tick(wib(21, 8, 0))).deferred).toBe(1);
    expect(sink.sent).toHaveLength(0);
    focus = false;
    expect((await svc.tick(wib(21, 8, 30))).delivered).toBe(1);
  });
  it("event yang sudah mulai atau hilang: pengingat kedaluwarsa, tidak dikirim", async () => {
    const { svc, sink, metaMap, meta } = setup();
    const start = wib(21, 10);
    metaMap.set("e5", meta("e5", start, false));
    await svc.syncEvent("u1", { id: "e5", start, isHost: false }, wib(21, 6));
    const r = await svc.tick(wib(21, 10, 5));
    expect(r.expired).toBe(1);
    expect(sink.sent).toHaveLength(0);
  });
  it("teks pengingat host lengkap tidak menawarkan bantuan palsu", () => {
    const t = buildReminderText({ title: "X", start: wib(21, 9), isHost: true, hasDescription: true, hasDocs: true, attendeeCount: 4, hasPrepTask: true }, { role: "host", leadMinutes: 60 }, WIB);
    expect(t.body).toContain("Kesiapan tampak lengkap");
    expect(t.body).not.toContain("Mau saya bantu");
  });
});
