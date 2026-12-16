import { describe, it, expect } from "vitest";
import { planReminders, reconcile, type QuietHours } from "../src/core/reminders.js";

const WIB = 420;
const quiet: QuietHours = { startMin: 22 * 60, endMin: 6 * 60, tzOffsetMin: WIB };
// bantu: waktu lokal WIB -> Date UTC
const wib = (day: number, h: number, m = 0) => new Date(Date.UTC(2026, 11, day, h, m) - WIB * 60_000);
const hm = (d: Date) => new Date(d.getTime() + WIB * 60_000).toISOString().slice(8, 16).replace("T", " ");

describe("pengingat berbasis waktu", () => {
  const now = wib(16, 6, 0);
  it("peserta: meeting 10.00 diingatkan 08.00", () => {
    const r = planReminders({ id: "e1", start: wib(16, 10), isHost: false }, quiet, now);
    expect(r).toHaveLength(1);
    expect(hm(r[0]!.fireAt)).toBe("16 08:00");
    expect(r[0]!.status).toBe("SCHEDULED");
  });
  it("host: 3 jam dan 1 jam sebelum", () => {
    const r = planReminders({ id: "e2", start: wib(16, 14), isHost: true }, quiet, now);
    expect(r.map((x) => hm(x.fireAt))).toEqual(["16 11:00", "16 13:00"]);
    expect(r.every((x) => x.role === "host")).toBe(true);
  });
  it("pengingat di jam tenang digeser ke akhir jam tenang bila masih sebelum event", () => {
    // event 07.00, pengingat host 3 jam = 04.00 (tenang) -> 06.00; 1 jam = 06.00
    const r = planReminders({ id: "e3", start: wib(17, 7), isHost: true }, quiet, wib(16, 12));
    expect(r.map((x) => hm(x.fireAt))).toEqual(["17 06:00"]); // duplikat waktu digabung
    expect(r[0]!.status).toBe("SHIFTED");
  });
  it("event terlalu pagi: digeser ke malam sebelumnya", () => {
    // event 06.10; pengingat peserta 2 jam = 04.10 (tenang); akhir tenang 06.00 terlalu dekat -> malam sebelumnya 21.59
    const r = planReminders({ id: "e4", start: wib(17, 6, 10), isHost: false }, quiet, wib(16, 12));
    expect(hm(r[0]!.fireAt)).toBe("16 21:59");
    expect(r[0]!.status).toBe("SHIFTED");
  });
  it("event dibatalkan tidak punya pengingat; pengingat yang sudah lewat dilewati", () => {
    expect(planReminders({ id: "e5", start: wib(16, 10), isHost: false, cancelled: true }, quiet, now)).toEqual([]);
    expect(planReminders({ id: "e6", start: wib(16, 7), isHost: false }, quiet, now)).toEqual([]);
  });
  it("jadwal ulang saat event berubah", () => {
    const before = planReminders({ id: "e7", start: wib(16, 14), isHost: false }, quiet, now);
    const after = planReminders({ id: "e7", start: wib(16, 15), isHost: false }, quiet, now);
    const diff = reconcile(before, after);
    expect(diff.cancel).toHaveLength(1);
    expect(diff.create).toHaveLength(1);
    expect(hm(diff.create[0]!.fireAt)).toBe("16 13:00");
  });
});
