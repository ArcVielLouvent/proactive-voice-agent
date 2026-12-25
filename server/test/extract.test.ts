import { describe, it, expect } from "vitest";
import { extractCommitments, parseModelJson, buildExtractionPrompt } from "../src/core/extract.js";
import { ModelRouter, type LlmClient } from "../src/core/router.js";

const client = (id: string, text: string): LlmClient => ({ id, complete: async () => text });
const router = (u: LlmClient[], p: LlmClient[] = u) => new ModelRouter({ U: u, P: p, B: u, BG: u });
const NOW = new Date("2026-12-19T03:00:00Z");

const good = JSON.stringify({ commitments: [{ title: "Kumpulkan laporan praktikum", direction: "saya", counterpart: "Bu Rina", dueIso: "2026-12-21T16:59:00+07:00", estimateMinutes: 90, confidence: 0.9, context: "kuliah" }] });

describe("ekstraksi komitmen", () => {
  it("mengekstrak komitmen valid dari teks tersamar", async () => {
    const out = await extractCommitments(router([client("kecil", good)]), "Kumpulkan laporan paling lambat Minggu jam 17.00 ke [EMAIL_1]", NOW);
    expect(out.result.commitments).toHaveLength(1);
    expect(out.result.commitments[0]!.direction).toBe("saya");
    expect(out.escalated).toBe(false);
    expect(out.modelId).toBe("kecil");
  });
  it("mengupas pagar kode markdown", () => {
    expect(parseModelJson("```json\n{\"a\":1}\n```")).toEqual({ a: 1 });
  });
  it("pesan bukan komitmen menghasilkan daftar kosong", async () => {
    const out = await extractCommitments(router([client("k", '{"commitments":[]}')]), "Selamat pagi semua", NOW);
    expect(out.result.commitments).toEqual([]);
  });
  it("keluaran tidak sesuai skema naik ke model kuat", async () => {
    const out = await extractCommitments(router([client("kecil", '{"commitments":[{"title":"x"}]}')], [client("kuat", good)]), "teks", NOW);
    expect(out.escalated).toBe(true);
    expect(out.modelId).toBe("kuat");
  });
  it("keyakinan rendah naik ke model kuat", async () => {
    const low = JSON.stringify({ commitments: [{ title: "Mungkin rapat", direction: "mereka", confidence: 0.3 }] });
    const out = await extractCommitments(router([client("kecil", low)], [client("kuat", good)]), "teks", NOW);
    expect(out.escalated).toBe(true);
  });
  it("gagal bila kedua model tidak sesuai skema", async () => {
    await expect(extractCommitments(router([client("a", "bukan json valid {")]), "t", NOW)).rejects.toThrow();
    await expect(extractCommitments(router([client("a", '{"commitments":[{"x":1}]}')]), "t", NOW)).rejects.toThrow();
  });
  it("prompt memuat tanggal sekarang dan teks tersamar", () => {
    const p = buildExtractionPrompt("halo [TELEPON_1]", NOW);
    expect(p).toContain("Sabtu 2026-12-19T10:00:00+07:00");
    expect(p).toContain("[TELEPON_1]");
  });
});
