import { createHash } from "node:crypto";
import { extractCommitments } from "./extract.js";
import type { ModelRouter } from "./router.js";
import type { CommitmentRepo, Commitment, NewCommitment } from "../db/repo.js";

/**
 * Alur tangkap (UC-24, FR-CAP-01 sampai 04, 07): teks TERSAMAR dari HP, diekstrak model,
 * disimpan sebagai komitmen PROPOSED. Menjadi tugas hanya setelah persetujuan pengguna.
 */
export interface CaptureInput {
  userId: string;
  /** teks sudah disamarkan di HP; server tidak pernah menerima teks asli */
  maskedText: string;
  kind: "notification" | "share" | "email";
  /** id stabil dari sumber (mis. id pesan atau hash isi) agar tidak ganda */
  externalRef?: string;
  now: Date;
}

export interface CaptureOutcome {
  created: Commitment[];
  duplicates: number;
  modelId: string;
  escalated: boolean;
}

export const stableRef = (maskedText: string) => createHash("sha256").update(maskedText).digest("hex").slice(0, 32);

export async function captureFromMaskedText(router: ModelRouter, repo: CommitmentRepo, i: CaptureInput): Promise<CaptureOutcome> {
  const out = await extractCommitments(router, i.maskedText, i.now);
  // model cadangan demo hanya mengenal pesan demo: "kosong" darinya untuk teks lain bukan hasil, jangan disimpan
  if (out.modelId === "demo-fallback" && out.result.commitments.length === 0) throw new Error("model tidak tersedia");
  const items: NewCommitment[] = out.result.commitments.map((c) => ({
    title: c.title,
    direction: c.direction,
    confidence: c.confidence,
    ...(c.counterpart ? { counterpartAlias: c.counterpart } : {}),
    ...(c.dueIso ? { dueAt: new Date(c.dueIso) } : {}),
    ...(c.estimateMinutes ? { estMinutes: c.estimateMinutes } : {}),
    ...(c.context ? { context: c.context } : {}),
  }));
  const saved = await repo.saveCaptured(
    i.userId,
    { kind: i.kind, externalRef: i.externalRef ?? stableRef(i.maskedText), maskedText: i.maskedText },
    items,
  );
  return { created: saved.created, duplicates: saved.duplicates, modelId: out.modelId, escalated: out.escalated };
}
