import { z } from "zod";
import { PARAMS } from "./params.js";
import { shouldEscalate, type ModelRouter } from "./router.js";

/**
 * Ekstraksi komitmen dari teks TERSAMAR (UC-24, FR-CAP-01). Model hanya mengekstrak;
 * komitmen baru menjadi tugas setelah persetujuan pengguna (FR-CAP-03).
 */
export const ExtractedCommitment = z.object({
  title: z.string().min(1).max(200),
  direction: z.enum(["saya", "mereka"]),
  counterpart: z.string().max(120).optional(),
  dueIso: z.string().datetime({ offset: true }).optional(),
  estimateMinutes: z.number().int().min(1).max(24 * 60).optional(),
  confidence: z.number().min(0).max(1),
  context: z.string().max(60).optional(),
});
export type ExtractedCommitment = z.infer<typeof ExtractedCommitment>;

export const ExtractionResult = z.object({
  commitments: z.array(ExtractedCommitment).max(10),
});
export type ExtractionResult = z.infer<typeof ExtractionResult>;

export const EXTRACTION_SYSTEM = [
  "Kamu mengekstrak janji, tugas, dan tenggat dari pesan berbahasa Indonesia (boleh campur Inggris, bahasa santai).",
  "Balas HANYA JSON dengan bentuk {\"commitments\":[{\"title\",\"direction\",\"counterpart\",\"dueIso\",\"estimateMinutes\",\"confidence\",\"context\"}]}.",
  "direction: \"saya\" bila pengguna yang harus melakukan sesuatu; \"mereka\" bila pihak lain yang berjanji kepada pengguna.",
  "Teks sudah disamarkan: token seperti [EMAIL_1] atau [TELEPON_1] harus dibiarkan apa adanya; jangan menebak isinya.",
  "dueIso hanya bila tanggal dan jam dapat diturunkan dari pesan dan tanggal sekarang; jika tidak jelas, hilangkan field itu.",
  "Jangan mengarang. Jika pesan bukan komitmen, kembalikan {\"commitments\":[]}. confidence 0 sampai 1.",
].join(" ");

export function buildExtractionPrompt(maskedText: string, now: Date, tzLabel = "WIB (UTC+7)"): string {
  return `Sekarang: ${now.toISOString()} (zona waktu pengguna ${tzLabel}).\nPesan (tersamar):\n"""\n${maskedText}\n"""`;
}

/** Model kadang membungkus JSON dengan pagar kode; kupas sebelum memvalidasi. */
export function parseModelJson(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  return JSON.parse(t);
}

export interface ExtractionOutcome {
  result: ExtractionResult;
  modelId: string;
  escalated: boolean;
}

export async function extractCommitments(router: ModelRouter, maskedText: string, now: Date): Promise<ExtractionOutcome> {
  const req = { system: EXTRACTION_SYSTEM, prompt: buildExtractionPrompt(maskedText, now), expectJson: true };
  const first = await router.route("U", req);
  let parsed = ExtractionResult.safeParse(parseModelJson(first.text));
  if (!parsed.success) {
    // keluaran tidak sesuai skema: ulangi sekali dengan model yang lebih kuat (FR: eskalasi mandiri)
    const second = await router.route("P", req);
    parsed = ExtractionResult.safeParse(parseModelJson(second.text));
    if (!parsed.success) throw new Error("Ekstraksi gagal: keluaran model tidak sesuai skema");
    return { result: parsed.data, modelId: second.modelId, escalated: true };
  }
  const minConf = Math.min(1, ...parsed.data.commitments.map((c) => c.confidence));
  if (parsed.data.commitments.length > 0 && shouldEscalate(minConf, false)) {
    const second = await router.route("P", req);
    const again = ExtractionResult.safeParse(parseModelJson(second.text));
    if (again.success) return { result: again.data, modelId: second.modelId, escalated: true };
  }
  return { result: parsed.data, modelId: first.modelId, escalated: false };
}

export const ESCALATION_CONFIDENCE = PARAMS.escalationConfidence;
