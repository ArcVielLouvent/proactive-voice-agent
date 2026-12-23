import { describe, it, expect } from "vitest";
import type { CalEvent } from "../src/core/calendar.js";
import { adviseRequest, assessPeriod, findConflicts, freeSlots, planDay, type PlanTask } from "../src/core/planner.js";
import { buildBriefing } from "../src/core/briefing.js";
import { HOLIDAYS, holidayOn, holidaysKnown } from "../src/core/holidays.js";
import { DEFAULT_SETTINGS as S } from "../src/core/settings.js";

const at = (day: string, hm: string) => new Date(`${day}T${hm}:00+07:00`);
const ev = (id: string, day: string, from: string, to: string, extra: Partial<CalEvent> = {}): CalEvent => ({
  id, title: id, start: at(day, from), end: at(day, to), isHost: false, attendeeCount: 0, hasConference: false, hasDescription: false, hasDocs: false, busy: true, ...extra,
});
const D = "2027-01-11"; // Senin biasa
const NOW = at(D, "07:00");
const hm = (d: Date) => new Date(+d + 7 * 3_600_000).toISOString().slice(11, 16);

describe("libur (FR-LOC-02)", () => {
  it("SKB 2027: 18 hari libur nasional dan 8 cuti bersama", () => {
    const y = HOLIDAYS.filter((h) => h.date.startsWith("2027"));
    expect(y.filter((h) => h.kind === "nasional")).toHaveLength(18);
    expect(y.filter((h) => h.kind === "cuti_bersama")).toHaveLength(8);
    expect(new Set(HOLIDAYS.map((h) => h.date)).size).toBe(HOLIDAYS.length);
    expect(holidayOn("2027-03-10")?.name).toBe("Idulfitri");
    expect(holidaysKnown("2028-01-01")).toBe(false);
  });
});

describe("jadwal (FR-CAL-02, 03)", () => {
  it("bentrok terdeteksi; acara bersambung tidak dianggap bentrok", () => {
    const list = [ev("a", D, "09:00", "10:00"), ev("b", D, "09:30", "10:30"), ev("c", D, "10:30", "11:00")];
    expect(findConflicts(list).map(([x, y]) => [x.id, y.id])).toEqual([["a", "b"]]);
  });
  it("slot kosong menghindari acara dengan penyangga dan istirahat siang", () => {
    const slots = freeSlots(D, [ev("a", D, "09:00", "10:00")], S, NOW);
    expect(slots.map((s) => `${hm(s.start)}-${hm(s.end)}`)).toEqual(["08:00-08:45", "10:15-12:00", "13:00-21:00"]);
  });
});

describe("Plan My Day (FR-PLAN)", () => {
  const tasks: PlanTask[] = [
    { id: "1", title: "rendah", priority: 3, estMinutes: 60 },
    { id: "2", title: "penting", priority: 1, estMinutes: 120 },
    { id: "3", title: "raksasa", priority: 2, estMinutes: 900 },
    { id: "4", title: "tanpa estimasi", priority: 1 },
  ];
  it("prioritas didahulukan, tidak menimpa acara, dan yang tidak muat disebut", () => {
    const busy = [ev("kelas", D, "08:00", "10:00")];
    const p = planDay(D, NOW, busy, tasks, S);
    expect(p.blocks[0]).toMatchObject({ title: "penting" });
    for (const b of p.blocks) {
      expect(b.start.getTime()).toBeGreaterThanOrEqual(at(D, "10:15").getTime());
      expect(b.end.getTime()).toBeLessThanOrEqual(at(D, "21:00").getTime());
    }
    for (let i = 1; i < p.blocks.length; i++) expect(p.blocks[i]!.start >= p.blocks[i - 1]!.end).toBe(true);
    expect(p.unfit.map((u) => u.title)).toContain("raksasa");
    expect(p.unestimated).toEqual(["tanpa estimasi"]);
  });
  it("hari libur tidak dijadwalkan kecuali diminta (UC-27)", () => {
    const day = "2027-03-10";
    expect(planDay(day, NOW, [], tasks, S).blocks).toHaveLength(0);
    expect(planDay(day, NOW, [], tasks, S, { workOnHoliday: true }).blocks.length).toBeGreaterThan(0);
  });
});

describe("kapasitas dan penasihat (FR-BAL, UC-33)", () => {
  it("libur bernilai nol dan disebut", () => {
    const a = assessPeriod(at("2027-03-10", "07:00"), at("2027-03-11", "21:00"), [], [], S);
    expect(a.capacity).toBe(0);
    expect(a.holidays).toHaveLength(2);
  });
  it("angka dihitung dari waktu kosong x faktor 0,7", () => {
    // 08.00-21.00 dikurangi istirahat 60 menit = 720; x 0,7 = 504
    expect(assessPeriod(NOW, at(D, "21:00"), [], [], S).capacity).toBe(504);
  });
  it("hari tenggat hanya dihitung sampai jam tenggat", () => {
    expect(assessPeriod(NOW, at(D, "12:00"), [], [], S).capacity).toBe(168); // 240 menit x 0,7
  });
  it("tolak bila penuh, tawarkan tanggal lain, dan tidak mengubah data", () => {
    const tasks: PlanTask[] = [{ id: "1", title: "besar", priority: 1, estMinutes: 450, dueAt: at(D, "21:00") }];
    const a = adviseRequest(NOW, at(D, "21:00"), 300, [], tasks, S);
    expect(a.decision).toBe("DECLINE_OR_COUNTER");
    expect(a.alternativeDate).toBe("2027-01-12");
    expect(tasks).toHaveLength(1);
  });
  it("terima dengan geser bila ada tugas fleksibel", () => {
    const tasks: PlanTask[] = [{ id: "1", title: "santai", priority: 3, estMinutes: 450 }];
    expect(adviseRequest(NOW, at(D, "21:00"), 200, [], tasks, S).decision).toBe("ACCEPT_WITH_SHIFT");
  });
});

describe("Daily Briefing (UC-03)", () => {
  it("memuat tanggal, acara, bentrok, dan tugas jatuh tempo", () => {
    const b = buildBriefing(NOW, [ev("Rapat A", D, "09:00", "10:00"), ev("Rapat B", D, "09:30", "10:00")], [{ id: "1", title: "Laporan", priority: 1, estMinutes: 60, dueAt: at(D, "17:00") }], S);
    expect(b.spoken).toContain("Senin, 11 Januari");
    expect(b.spoken).toContain("Rapat A pukul 09.00 WIB");
    expect(b.spoken).toContain("bentrok");
    expect(b.dueTasks).toEqual(["Laporan"]);
  });
});
