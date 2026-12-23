import { PARAMS } from "./params.js";

/**
 * Kebijakan persetujuan (SRS 3.3.3, FR-APPR). Aksi tulis hanya boleh dieksekusi dari status APPROVED.
 * R0 baca saja; R1 data internal; R2 kalender pribadi; R3 berdampak ke pihak lain.
 *
 * v1.6: saluran fleksibel. Konfirmasi pertama boleh lewat suara ATAU ketukan di layar (suara hanya bila
 * saklar suara menyala). Aksi R3 butuh konfirmasi kedua (akhir) yang HARUS berupa ketukan di layar, agar
 * ucapan yang terpotong atau salah dengar tidak pernah mengirim apa pun sendirian.
 */
export type RiskTier = "R0" | "R1" | "R2" | "R3";
export type Status =
  | "AWAITING_FIRST"
  | "AWAITING_FINAL"
  | "APPROVED"
  | "EXECUTING"
  | "EXECUTED"
  | "REJECTED"
  | "EXPIRED"
  | "FAILED";
export type Channel = "voice" | "popup";
export type Decision = "approve" | "reject" | "modify" | "ambiguous";

export interface PendingAction {
  id: string;
  tier: RiskTier;
  kind: string;
  /** teks read-back dibentuk backend dari data aksi (FR-APPR-03) */
  readback: string;
  idempotencyKey: string;
  status: Status;
  createdAt: number;
  expiresAt: number;
  /** pertanyaan ulang bila jawaban ambigu */
  needsReask?: boolean;
}

export interface ApprovalSettings { voiceEnabled: boolean }
export const DEFAULT_APPROVAL_SETTINGS: ApprovalSettings = { voiceEnabled: true };

/** Jumlah konfirmasi yang diperlukan: R0 nol; R1 dan R2 satu; R3 dua. */
export const requiredConfirmations = (tier: RiskTier): number => (tier === "R0" ? 0 : tier === "R3" ? 2 : 1);

/** Saluran yang diterima pada tiap tahap. Tahap akhir R3 selalu ketukan di layar. */
export function allowedChannels(stage: "first" | "final", settings: ApprovalSettings): Channel[] {
  if (stage === "final") return ["popup"];
  return settings.voiceEnabled ? ["voice", "popup"] : ["popup"];
}

export function createPending(p: {
  id: string; tier: RiskTier; kind: string; readback: string; idempotencyKey: string; now: number;
}): PendingAction {
  const status: Status = requiredConfirmations(p.tier) === 0 ? "APPROVED" : "AWAITING_FIRST";
  return {
    id: p.id, tier: p.tier, kind: p.kind, readback: p.readback, idempotencyKey: p.idempotencyKey,
    status, createdAt: p.now, expiresAt: p.now + PARAMS.pendingExpiryMs.voice,
  };
}

/** Menerapkan keputusan; jawaban ambigu tidak pernah menyetujui (FR-APPR-04). */
export function applyDecision(
  a: PendingAction,
  channel: Channel,
  decision: Decision,
  now: number,
  settings: ApprovalSettings = DEFAULT_APPROVAL_SETTINGS,
): PendingAction {
  if (isTerminal(a.status)) return a;
  if (now > a.expiresAt) return { ...a, status: "EXPIRED" };
  if (decision === "ambiguous") return { ...a, needsReask: true };
  if (decision === "reject") return { ...a, status: "REJECTED" };
  if (decision === "modify") return { ...a, status: "REJECTED", needsReask: false }; // aksi baru dibuat dari perubahan
  // approve
  if (a.status === "AWAITING_FIRST" && allowedChannels("first", settings).includes(channel)) {
    if (a.tier === "R3") {
      return { ...a, status: "AWAITING_FINAL", needsReask: false, expiresAt: now + PARAMS.pendingExpiryMs.popup };
    }
    return { ...a, status: "APPROVED", needsReask: false };
  }
  if (a.status === "AWAITING_FINAL" && allowedChannels("final", settings).includes(channel)) {
    return { ...a, status: "APPROVED", needsReask: false };
  }
  return a; // kanal tidak diizinkan pada tahap ini: abaikan
}

export function isTerminal(s: Status): boolean {
  return s === "EXECUTING" || s === "EXECUTED" || s === "REJECTED" || s === "EXPIRED" || s === "FAILED";
}

/** Gerbang terakhir sebelum adapter tool menulis ke dunia luar (FR-APPR-02). */
export function assertExecutable(a: PendingAction, now: number): void {
  if (a.status !== "APPROVED") throw new Error(`Aksi ${a.id} tidak boleh dieksekusi: status ${a.status}`);
  if (now > a.expiresAt && a.tier !== "R0") {
    throw new Error(`Aksi ${a.id} kedaluwarsa`);
  }
}

/** Idempotensi: kunci yang sama tidak pernah dieksekusi dua kali (BR-08). */
export class ExecutionLedger {
  private done = new Set<string>();
  private inFlight = new Set<string>();

  /** Versi async: kunci ditandai sebelum menunggu, sehingga dua permintaan bersamaan tidak mengirim ganda. */
  async runAsync<T>(a: PendingAction, now: number, fn: () => Promise<T>): Promise<T | "ALREADY_EXECUTED"> {
    assertExecutable(a, now);
    const k = a.idempotencyKey;
    if (this.done.has(k) || this.inFlight.has(k)) return "ALREADY_EXECUTED";
    this.inFlight.add(k);
    try {
      const result = await fn();
      this.done.add(k);
      return result;
    } finally {
      this.inFlight.delete(k);
    }
  }

  run<T>(a: PendingAction, now: number, fn: () => T): T | "ALREADY_EXECUTED" {
    assertExecutable(a, now);
    if (this.done.has(a.idempotencyKey)) return "ALREADY_EXECUTED";
    const result = fn();
    this.done.add(a.idempotencyKey);
    return result;
  }
}
