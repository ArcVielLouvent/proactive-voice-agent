import { PARAMS } from "./params.js";

/** Gerbang interupsi (agen menginterupsi pengguna). Beda dengan "sela pengguna" (barge-in). */
export interface UrgencyInput {
  hoursToDeadline: number;
  /** dampak 0..1 (model boleh menilai kategori, kode yang memberi angka) */
  impact: number;
  /** keyakinan ekstraksi 0..1 */
  confidence: number;
  reminderCount: number;
  important?: boolean;
  vip?: boolean;
}

const clamp = (x: number) => Math.min(1, Math.max(0, x));

export function urgencyScore(u: UrgencyInput): number {
  const time = u.hoursToDeadline <= 0 ? 1 : 1 / (1 + u.hoursToDeadline / 8);
  const sender = u.vip ? 1 : u.important ? 0.7 : 0;
  return clamp(
    0.45 * time + 0.25 * clamp(u.impact) + 0.15 * sender + 0.1 * clamp(u.confidence) +
      0.05 * (Math.min(u.reminderCount, 3) / 3),
  );
}

export type Channel = "bubble_pulse" | "silent_notification" | "notification" | "voice";
export type GateResult =
  | { action: "HOLD_TO_BRIEFING"; reason: string }
  | { action: "DEFER"; reason: string }
  | { action: "PASSIVE_ONLY"; channel: Channel; reason: string }
  | { action: "DELIVER"; channel: Channel; reason: string };

export interface GateContext {
  urgency: number;
  minutesIntoDay: number;
  quiet: { startMin: number; endMin: number };
  mode: { focus: boolean; call: boolean; dnd: boolean };
  usedThisHour: number;
  usedToday: number;
  voiceAllowed: boolean;
}

export function inQuietHours(min: number, q: { startMin: number; endMin: number }): boolean {
  return q.startMin <= q.endMin ? min >= q.startMin && min < q.endMin : min >= q.startMin || min < q.endMin;
}

export function pickChannel(urgency: number, voiceAllowed: boolean): Channel {
  if (urgency >= PARAMS.urgency.emergency) return voiceAllowed ? "voice" : "notification";
  if (urgency >= 0.6) return "silent_notification";
  return "bubble_pulse";
}

export function decide(c: GateContext): GateResult {
  if (c.urgency < PARAMS.urgency.min) return { action: "HOLD_TO_BRIEFING", reason: "Skor urgensi di bawah ambang." };
  const emergency = c.urgency >= PARAMS.urgency.emergency;
  const busy = c.mode.focus || c.mode.call || c.mode.dnd || inQuietHours(c.minutesIntoDay, c.quiet);
  if (busy) {
    return emergency
      ? { action: "PASSIVE_ONLY", channel: "bubble_pulse", reason: "Darurat saat fokus atau jam tenang: hanya kanal pasif." }
      : { action: "DEFER", reason: "Mode fokus, panggilan, DND, atau jam tenang." };
  }
  const overBudget =
    c.usedThisHour >= PARAMS.interruptionBudget.perHour || c.usedToday >= PARAMS.interruptionBudget.perDay;
  if (overBudget && !emergency) return { action: "HOLD_TO_BRIEFING", reason: "Anggaran interupsi habis." };
  return { action: "DELIVER", channel: pickChannel(c.urgency, c.voiceAllowed), reason: "Lolos gerbang interupsi." };
}
