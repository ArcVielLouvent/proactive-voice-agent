import { describe, it, expect } from "vitest";
import { ProactiveScanner } from "../src/worker/scanner.js";

const ctx = (over = {}) => ({
  userId: "u1", now: new Date("2026-12-16T01:00:00Z"), sinceIso: null, syncToken: null,
  quiet: { startMin: 22 * 60, endMin: 6 * 60, tzOffsetMin: 420 },
  gate: { minutesIntoDay: 10 * 60, quiet: { startMin: 22 * 60, endMin: 6 * 60 }, mode: { focus: false, call: false, dnd: false }, usedThisHour: 0, usedToday: 0, voiceAllowed: true },
  ...over,
});

describe("pemindai proaktif", () => {
  it("email penting lolos gerbang; digest tidak membacakan isi", async () => {
    const sc = new ProactiveScanner(
      { newEmails: async () => [{ id: "1", sender: "Budi", important: true }, { id: "2", sender: "Sinta", important: false }] },
      { changedEvents: async () => [] },
    );
    const r = await sc.scanOnce(ctx());
    expect(r.digest.total).toBe(2);
    expect(r.digestGate.action).toBe("DELIVER");
  });
  it("tanpa email penting hanya memperbarui hitungan (masuk briefing)", async () => {
    const sc = new ProactiveScanner({ newEmails: async () => [{ id: "1", sender: "Promo", important: false }] }, { changedEvents: async () => [] });
    expect((await sc.scanOnce(ctx())).digestGate.action).toBe("HOLD_TO_BRIEFING");
  });
  it("event kalender berubah menghasilkan pengingat terjadwal", async () => {
    const sc = new ProactiveScanner(
      { newEmails: async () => [] },
      { changedEvents: async () => [{ id: "e1", start: new Date("2026-12-16T07:00:00Z"), isHost: true }] },
    );
    const r = await sc.scanOnce(ctx());
    expect(r.reminders.length).toBeGreaterThan(0);
    expect(r.reminders.every((x) => x.role === "host")).toBe(true);
  });
});
