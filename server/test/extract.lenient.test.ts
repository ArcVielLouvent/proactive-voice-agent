import { describe, it, expect } from "vitest";
import { ExtractionResult, parseModelJson, dropPastDue, buildExtractionPrompt, alignWeekday } from "../src/core/extract.js";

describe("jawaban model yang sedikit menyimpang tetap terbaca", () => {
  it("null dibuang, waktu tanpa zona dianggap WIB, angka berbentuk teks diterima", () => {
    const raw = '```json\n{"commitments":[{"title":"Kirim notulen","direction":"Saya","counterpart":null,"dueIso":"2026-12-28T09:00:00","estimateMinutes":0,"confidence":"0.9","context":""}]}\n```';
    const r = ExtractionResult.parse(parseModelJson(raw));
    expect(r.commitments[0]).toEqual({ title: "Kirim notulen", direction: "saya", dueIso: "2026-12-28T02:00:00.000Z", confidence: 0.9 });
  });
  it("tenggat yang tidak terbaca dibuang, bukan menggagalkan seluruh usulan", () => {
    const r = ExtractionResult.parse([{ title: "x", direction: "mereka", dueIso: "Senin depan" }]);
    expect(r.commitments[0]).toEqual({ title: "x", direction: "mereka", confidence: 0.5 });
  });
  it("yang benar-benar salah tetap ditolak", () => {
    expect(ExtractionResult.safeParse({ commitments: [{ direction: "saya" }] }).success).toBe(false);
    expect(ExtractionResult.safeParse({ commitments: [{ title: "x", direction: "dia" }] }).success).toBe(false);
  });
  it("label model pengguna/pengirim dipetakan ke saya/mereka", () => {
    const r = ExtractionResult.parse([{ title: "a", direction: "Pengguna" }, { title: "b", direction: "pengirim" }]);
    expect(r.commitments.map((c) => c.direction)).toEqual(["saya", "mereka"]);
  });
  it("tenggat yang sudah lewat dibuang; hari ini dan ke depan dipertahankan", () => {
    const now = new Date("2026-12-26T12:00:00+07:00");
    const r = dropPastDue({ commitments: [
      { title: "lewat", direction: "saya", confidence: 1, dueIso: "2026-12-23T02:00:00.000Z" },
      { title: "besok", direction: "saya", confidence: 1, dueIso: "2026-12-27T02:00:00.000Z" },
    ] }, now);
    expect(r.commitments.map((c) => c.dueIso)).toEqual([undefined, "2026-12-27T02:00:00.000Z"]);
  });
  it("prompt memuat tanggal untuk nama hari", () => {
    expect(buildExtractionPrompt("x", new Date("2026-12-26T12:00:00+07:00"))).toContain("Jumat 2027-01-01");
  });
  it("tenggat disesuaikan dengan nama hari di pesan", () => {
    const now = new Date("2026-12-27T04:30:00+07:00"); // Minggu
    const due = (text: string, dueIso: string) => alignWeekday({ commitments: [{ title: "x", direction: "saya", confidence: 1, dueIso }] }, text, now).commitments[0]!.dueIso;
    expect(due("sudah di meja saya Jumat pagi", "2026-12-31T02:00:00.000Z")).toBe("2027-01-01T02:00:00.000Z");
    expect(due("Jumat pagi ya", "2027-01-08T02:00:00.000Z")).toBe("2027-01-08T02:00:00.000Z"); // hari sudah cocok
    expect(due("minggu depan dikirim", "2026-12-31T02:00:00.000Z")).toBe("2026-12-31T02:00:00.000Z"); // pekan, bukan hari
    expect(due("Senin atau Rabu", "2026-12-31T02:00:00.000Z")).toBe("2026-12-31T02:00:00.000Z"); // ambigu
  });
});
