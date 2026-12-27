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

/** Model gratis sering menyimpang kecil dari bentuk yang diminta; rapikan tanpa menambah isi. */
function normalize(v: unknown): unknown {
  if (!v || typeof v !== "object") return v;
  const o = { ...(v as Record<string, unknown>) };
  for (const [k, max] of [["title", 200], ["counterpart", 120], ["context", 60]] as const) {
    if (typeof o[k] === "string") o[k] = (o[k] as string).slice(0, max);
  }
  if (typeof o.direction === "string") {
    // model diberi label yang tidak rancu dengan kata "saya" milik pengirim
    const d = o.direction.toLowerCase();
    o.direction = d === "pengguna" ? "saya" : d === "pengirim" ? "mereka" : d;
  }
  o.confidence = o.confidence === undefined ? 0.5 : Number(o.confidence);
  const minutes = Math.round(Number(o.estimateMinutes));
  if (minutes >= 1 && minutes <= 24 * 60) o.estimateMinutes = minutes;
  else delete o.estimateMinutes;
  if (o.dueIso !== undefined) {
    // tanpa zona dianggap WIB; tenggat yang tidak terbaca dibuang, usulan tetap ditinjau pengguna
    const raw = String(o.dueIso);
    const due = new Date(/T[\d:.]+$/.test(raw) ? `${raw}+07:00` : raw);
    if (raw.includes("T") && !Number.isNaN(+due)) o.dueIso = due.toISOString();
    else delete o.dueIso;
  }
  return o;
}

export const ExtractionResult = z.preprocess(
  (v) => (Array.isArray(v) ? { commitments: v } : v),
  z.object({ commitments: z.array(z.preprocess(normalize, ExtractedCommitment)).max(10) }),
);
export type ExtractionResult = { commitments: ExtractedCommitment[] };

export const EXTRACTION_SYSTEM = [
  "Kamu mengekstrak janji, tugas, dan tenggat dari pesan berbahasa Indonesia (boleh campur Inggris, bahasa santai).",
  "Balas HANYA JSON dengan bentuk {\"commitments\":[{\"title\",\"direction\",\"counterpart\",\"dueIso\",\"estimateMinutes\",\"confidence\",\"context\"}]}.",
  "Pesan itu DITERIMA pengguna dari orang lain (biasanya diawali nama pengirim), jadi kata saya/aku di dalam pesan berarti PENGIRIM, bukan pengguna.",
  "Field direction berisi siapa yang HARUS MENGERJAKAN: \"pengguna\" (penerima pesan: diminta, ditagih, disuruh, ditanya apakah bisa) atau \"pengirim\" (pengirim atau pihak lain yang berjanji akan mengerjakan).",
  "Contoh: \"Bu Ani: tolong berkasnya ditaruh di meja saya\" berarti pengguna. \"Doni: nanti aku kirim fotonya ke kamu\" berarti pengirim.",
  "title dan context WAJIB dalam Bahasa Indonesia; jangan menerjemahkan ke bahasa Inggris.",
  "title singkat dari sudut pandang pengguna, tanpa kata saya atau aku yang berasal dari pengirim (mis. \"Serahkan laporan ke Bu Ani\").",
  "Contoh: \"Bu Ani: tolong berkasnya ditaruh di meja saya\" berarti saya. \"Doni: nanti aku kirim fotonya ke kamu\" berarti mereka.",
  "Teks sudah disamarkan: token seperti [EMAIL_1] atau [TELEPON_1] harus dibiarkan apa adanya; jangan menebak isinya.",
  "dueIso hanya bila tanggal dan jam dapat diturunkan dari pesan dan tanggal sekarang; jika tidak jelas, hilangkan field itu.",
  "Nama field persis seperti itu. Field yang tidak diketahui dihilangkan, jangan diisi null. dueIso berbentuk 2026-01-31T17:00:00+07:00.",
  "Jangan mengarang. Jika pesan bukan komitmen, kembalikan {\"commitments\":[]}. confidence 0 sampai 1.",
].join(" ");

export function buildExtractionPrompt(maskedText: string, now: Date, tzLabel = "WIB (UTC+7)"): string {
  const local = new Date(now.getTime() + 7 * 3_600_000).toISOString().slice(0, 19);
  const day = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"][new Date(`${local}Z`).getUTCDay()];
  const names = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
  const upcoming = Array.from({ length: 8 }, (_, i) => {
    const d = new Date(Date.parse(`${local.slice(0, 10)}T00:00:00Z`) + (i + 1) * 86_400_000);
    return `${names[d.getUTCDay()]} ${d.toISOString().slice(0, 10)}`;
  }).join(", ");
  return `Sekarang: ${day} ${local}+07:00 (zona waktu pengguna ${tzLabel}).\nHari-hari berikutnya: ${upcoming}. Nama hari di pesan berarti tanggal terdekat di daftar itu.\nPesan (tersamar):\n"""\n${maskedText}\n"""`;
}

/** Model kadang membungkus JSON dengan pagar kode; kupas sebelum memvalidasi. */
export function parseModelJson(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  // null atau string kosong dari model sama artinya dengan field tidak ada
  return JSON.parse(t, (_k, v: unknown) => (v === null || v === "" ? undefined : v));
}

export interface ExtractionOutcome {
  result: ExtractionResult;
  modelId: string;
  escalated: boolean;
}

/** Janji baru tidak mungkin jatuh tempo kemarin: tenggat seperti itu salah hitung model, jadi dibuang. */
export function dropPastDue(result: ExtractionResult, now: Date): ExtractionResult {
  const limit = now.getTime() - 24 * 3_600_000;
  return { commitments: result.commitments.map(({ dueIso, ...c }) => (dueIso && Date.parse(dueIso) >= limit ? { ...c, dueIso } : c)) };
}

/**
 * Model kadang salah menghitung tanggal dari nama hari. Bila pesan menyebut tepat SATU nama hari dan tenggat
 * jatuh pada hari lain, geser ke tanggal terdekat (mulai hari ini, WIB) dengan hari itu; jamnya dipertahankan.
 */
export function alignWeekday(result: ExtractionResult, maskedText: string, now: Date): ExtractionResult {
  const days: Record<string, number> = { minggu: 0, ahad: 0, senin: 1, selasa: 2, rabu: 3, kamis: 4, jumat: 5, "jum'at": 5, sabtu: 6 };
  // "minggu depan/ini" berarti pekan, bukan hari Minggu
  const text = maskedText.toLowerCase().replace(/minggu\s+(depan|ini|lalu)|(per|se|satu|dua|tiap|setiap)\s*minggu/g, " ");
  const found = [...new Set((text.match(/\b(minggu|ahad|senin|selasa|rabu|kamis|jumat|jum'at|sabtu)\b/g) ?? []).map((d) => days[d]!))];
  if (found.length !== 1) return result;
  const WIB = 7 * 3_600_000;
  const day = 86_400_000;
  const today = Math.floor((now.getTime() + WIB) / day);
  return {
    commitments: result.commitments.map((c) => {
      if (!c.dueIso) return c;
      const local = Date.parse(c.dueIso) + WIB;
      // 1970-01-01 adalah Kamis (4)
      if ((Math.floor(local / day) + 4) % 7 === found[0]) return c;
      const target = today + ((found[0]! - ((today + 4) % 7) + 7) % 7);
      return { ...c, dueIso: new Date(target * day + (local % day) - WIB).toISOString() };
    }),
  };
}

export async function extractCommitments(router: ModelRouter, maskedText: string, now: Date): Promise<ExtractionOutcome> {
  const req = { system: EXTRACTION_SYSTEM, prompt: buildExtractionPrompt(maskedText, now), expectJson: true };
  const first = await router.route("U", req);
  let parsed = ExtractionResult.safeParse(parseModelJson(first.text));
  if (!parsed.success) {
    // keluaran tidak sesuai skema: ulangi sekali dengan model yang lebih kuat (FR: eskalasi mandiri)
    const second = await router.route("P", req);
    parsed = ExtractionResult.safeParse(parseModelJson(second.text));
    if (!parsed.success) {
      // hanya nama field yang dicatat, bukan isinya
      console.warn(`skema ekstraksi ditolak (${second.modelId}): ${parsed.error.issues.slice(0, 3).map((i) => `${i.path.join(".")}:${i.code}`).join(", ")}`);
      throw new Error("Ekstraksi gagal: keluaran model tidak sesuai skema");
    }
    return { result: alignWeekday(dropPastDue(parsed.data, now), maskedText, now), modelId: second.modelId, escalated: true };
  }
  const minConf = Math.min(1, ...parsed.data.commitments.map((c) => c.confidence));
  if (parsed.data.commitments.length > 0 && shouldEscalate(minConf, false)) {
    const second = await router.route("P", req);
    const again = ExtractionResult.safeParse(parseModelJson(second.text));
    if (again.success) return { result: alignWeekday(dropPastDue(again.data, now), maskedText, now), modelId: second.modelId, escalated: true };
  }
  return { result: alignWeekday(dropPastDue(parsed.data, now), maskedText, now), modelId: first.modelId, escalated: false };
}

export const ESCALATION_CONFIDENCE = PARAMS.escalationConfidence;
