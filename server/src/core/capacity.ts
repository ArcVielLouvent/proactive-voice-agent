import { PARAMS } from "./params.js";

/** Penasihat kapasitas deterministik (FR-BAL, FR-ADV). Model bahasa TIDAK menentukan angka. */
export interface DayInput {
  activeMinutes: number;
  eventMinutes: number;
  protectedMinutes: number;
  breakMinutes: number;
  holiday: boolean;
}

export type Ring = "green" | "yellow" | "red";
export type Decision = "ACCEPT" | "ACCEPT_CONDITIONAL" | "ACCEPT_WITH_SHIFT" | "DECLINE_OR_COUNTER";

export function dayCapacityMinutes(d: DayInput, factor: number = PARAMS.productivityFactor): number {
  if (d.holiday) return 0;
  const available = Math.max(0, d.activeMinutes - d.eventMinutes - d.protectedMinutes - d.breakMinutes);
  return Math.round(available * factor);
}

export function periodCapacityMinutes(days: DayInput[], factor: number = PARAMS.productivityFactor): number {
  return days.reduce((sum, d) => sum + dayCapacityMinutes(d, factor), 0);
}

export function ringStatus(load: number, capacity: number): Ring {
  if (capacity <= 0) return "red";
  const ratio = load / capacity;
  if (ratio <= PARAMS.ring.green) return "green";
  if (ratio <= PARAMS.ring.yellow) return "yellow";
  return "red";
}

export interface AdviceInput {
  capacity: number;
  load: number;
  newEstimate: number;
  /** total menit tugas fleksibel yang dapat diusulkan untuk digeser */
  flexibleMinutes: number;
  alternativeDate?: string;
}

export interface Advice {
  decision: Decision;
  balanceBefore: number;
  balanceAfter: number;
  safeThreshold: number;
  ringAfter: Ring;
  reasons: string[];
  alternativeDate?: string;
}

export function advise(i: AdviceInput): Advice {
  const balanceBefore = i.capacity - i.load;
  const balanceAfter = balanceBefore - i.newEstimate;
  const safe = Math.round(i.capacity * PARAMS.safeBalanceRatio);
  const reasons: string[] = [
    `Kapasitas ${i.capacity} menit, beban ${i.load} menit, saldo sekarang ${balanceBefore} menit.`,
    `Permintaan baru ${i.newEstimate} menit; saldo setelah menerima ${balanceAfter} menit (batas aman ${safe} menit).`,
  ];
  let decision: Decision;
  if (balanceAfter >= safe) {
    decision = "ACCEPT";
  } else if (balanceAfter >= 0) {
    decision = "ACCEPT_CONDITIONAL";
    reasons.push("Saldo tidak negatif tetapi di bawah batas aman.");
  } else if (-balanceAfter <= i.flexibleMinutes) {
    decision = "ACCEPT_WITH_SHIFT";
    reasons.push(`Defisit ${-balanceAfter} menit dapat ditutup dengan menggeser tugas fleksibel (${i.flexibleMinutes} menit).`);
  } else {
    decision = "DECLINE_OR_COUNTER";
    reasons.push("Defisit tidak tertutup oleh tugas fleksibel.");
  }
  const advice: Advice = {
    decision,
    balanceBefore,
    balanceAfter,
    safeThreshold: safe,
    ringAfter: ringStatus(i.load + i.newEstimate, i.capacity),
    reasons,
  };
  if (decision === "DECLINE_OR_COUNTER" && i.alternativeDate) advice.alternativeDate = i.alternativeDate;
  return advice;
}
