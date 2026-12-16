import { describe, it, expect } from "vitest";
import { advise, dayCapacityMinutes, ringStatus } from "../src/core/capacity.js";

describe("kapasitas dan penasihat", () => {
  it("hari libur berkapasitas nol dan cincin merah", () => {
    const d = { activeMinutes: 600, eventMinutes: 0, protectedMinutes: 0, breakMinutes: 0, holiday: true };
    expect(dayCapacityMinutes(d)).toBe(0);
    expect(ringStatus(10, 0)).toBe("red");
  });
  it("menghitung kapasitas dengan faktor produktivitas", () => {
    const d = { activeMinutes: 600, eventMinutes: 120, protectedMinutes: 60, breakMinutes: 60, holiday: false };
    expect(dayCapacityMinutes(d, 0.7)).toBe(Math.round(360 * 0.7));
  });
  it("ambang cincin", () => {
    expect(ringStatus(70, 100)).toBe("green");
    expect(ringStatus(71, 100)).toBe("yellow");
    expect(ringStatus(91, 100)).toBe("red");
  });
  it("terima bila saldo setelah melewati batas aman", () => {
    const a = advise({ capacity: 1000, load: 500, newEstimate: 100, flexibleMinutes: 0 });
    expect(a.decision).toBe("ACCEPT");
  });
  it("terima bersyarat bila saldo di bawah batas aman tetapi tidak negatif", () => {
    const a = advise({ capacity: 1000, load: 800, newEstimate: 100, flexibleMinutes: 0 });
    expect(a.decision).toBe("ACCEPT_CONDITIONAL");
  });
  it("terima dengan geser bila defisit tertutup tugas fleksibel", () => {
    const a = advise({ capacity: 1000, load: 950, newEstimate: 100, flexibleMinutes: 60 });
    expect(a.decision).toBe("ACCEPT_WITH_SHIFT");
  });
  it("tolak atau tawar bila defisit tidak tertutup", () => {
    const a = advise({ capacity: 1000, load: 950, newEstimate: 300, flexibleMinutes: 60, alternativeDate: "2026-12-22" });
    expect(a.decision).toBe("DECLINE_OR_COUNTER");
    expect(a.alternativeDate).toBe("2026-12-22");
  });
});
