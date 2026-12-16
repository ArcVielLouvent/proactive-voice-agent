import { describe, it, expect } from "vitest";
import { decide, inQuietHours, urgencyScore } from "../src/core/interruption.js";

const base = {
  minutesIntoDay: 10 * 60,
  quiet: { startMin: 22 * 60, endMin: 6 * 60 },
  mode: { focus: false, call: false, dnd: false },
  usedThisHour: 0, usedToday: 0, voiceAllowed: true,
};

describe("gerbang interupsi", () => {
  it("skor urgensi naik saat tenggat dekat dan pengirim VIP", () => {
    const far = urgencyScore({ hoursToDeadline: 72, impact: 0.3, confidence: 0.8, reminderCount: 0 });
    const near = urgencyScore({ hoursToDeadline: 1, impact: 0.8, confidence: 0.9, reminderCount: 1, vip: true });
    expect(near).toBeGreaterThan(far);
    expect(near).toBeLessThanOrEqual(1);
  });
  it("di bawah ambang masuk Daily Briefing", () => {
    expect(decide({ ...base, urgency: 0.2 }).action).toBe("HOLD_TO_BRIEFING");
  });
  it("jam tenang melewati tengah malam", () => {
    expect(inQuietHours(23 * 60, base.quiet)).toBe(true);
    expect(inQuietHours(3 * 60, base.quiet)).toBe(true);
    expect(inQuietHours(12 * 60, base.quiet)).toBe(false);
  });
  it("fokus menunda; darurat saat fokus hanya kanal pasif", () => {
    const focus = { ...base, mode: { ...base.mode, focus: true } };
    expect(decide({ ...focus, urgency: 0.6 }).action).toBe("DEFER");
    const r = decide({ ...focus, urgency: 0.9 });
    expect(r.action).toBe("PASSIVE_ONLY");
  });
  it("anggaran habis menahan kecuali darurat", () => {
    const full = { ...base, usedThisHour: 2 };
    expect(decide({ ...full, urgency: 0.6 }).action).toBe("HOLD_TO_BRIEFING");
    expect(decide({ ...full, urgency: 0.9 }).action).toBe("DELIVER");
  });
  it("kanal bertingkat menurut urgensi", () => {
    expect(decide({ ...base, urgency: 0.45 })).toMatchObject({ action: "DELIVER", channel: "bubble_pulse" });
    expect(decide({ ...base, urgency: 0.65 })).toMatchObject({ channel: "silent_notification" });
    expect(decide({ ...base, urgency: 0.9 })).toMatchObject({ channel: "voice" });
    expect(decide({ ...base, urgency: 0.9, voiceAllowed: false })).toMatchObject({ channel: "notification" });
  });
});
