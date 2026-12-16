import { describe, it, expect } from "vitest";
import { buildDigest, estimateSeconds } from "../src/core/digest.js";

const mail = (id: number, sender: string, important = false) => ({ id: String(id), sender, important });

describe("digest email", () => {
  it("menyebut jumlah dan pengirim, yang penting lebih dulu, tanpa isi", () => {
    const d = buildDigest([mail(1, "Sinta"), mail(2, "Budi", true), mail(3, "Budi", true), mail(4, "PT Maju", true), mail(5, "Sinta")]);
    expect(d.total).toBe(5);
    expect(d.importantTotal).toBe(3);
    expect(d.groups[0]!.sender).toBe("Budi");
    expect(d.spoken).toContain("5 email baru");
    expect(d.spoken).toContain("3 di antaranya penting");
  });
  it("membatasi jumlah kelompok dan durasi bicara", () => {
    const many = Array.from({ length: 40 }, (_, i) => mail(i, `Pengirim ${i % 12}`, i % 5 === 0));
    const d = buildDigest(many);
    expect(d.estimatedSeconds).toBeLessThanOrEqual(30);
    expect(d.omittedSenders).toBeGreaterThan(0);
    expect(d.spoken).toContain("pengirim lainnya");
    expect(d.spoken).toContain("lihat daftarnya di layar");
  });
  it("tanpa email", () => {
    expect(buildDigest([]).spoken).toBe("Tidak ada email baru.");
  });
  it("anggaran sangat kecil tetap menghasilkan kalimat yang valid", () => {
    const d = buildDigest([mail(1, "A"), mail(2, "B")], 3, 3);
    expect(d.spoken.length).toBeGreaterThan(0);
    expect(estimateSeconds("satu dua tiga")).toBeCloseTo(1.2);
  });
});
