import { describe, it, expect } from "vitest";
import { mask, unmask } from "../src/core/privacy.js";

describe("penyamaran data", () => {
  it("menyamarkan email, telepon, dan rekening, dan dapat dipulihkan di HP", () => {
    const t = "Hubungi budi@maju.co.id atau 0812-3456-7890 (rek 1234567890123)";
    const { masked, map } = mask(t);
    expect(masked).not.toContain("budi@maju.co.id");
    expect(masked).not.toContain("0812");
    expect(masked).not.toContain("1234567890123");
    expect(masked).toContain("[EMAIL_1]");
    expect(masked).toContain("[TELEPON_1]");
    expect(masked).toContain("[REKENING_1]");
    expect(unmask(masked, map)).toBe(t);
  });
  it("nomor telepon format +62", () => {
    const { masked } = mask("WA saya +62 812 3456 7890 ya");
    expect(masked).toContain("[TELEPON_1]");
  });
  it("kartu valid Luhn menjadi KARTU, 16 digit lain menjadi NIK", () => {
    const card = mask("kartu 4539 1488 0343 6467");
    expect(card.masked).toContain("[KARTU_1]");
    const nik = mask("NIK 3273011203900001");
    expect(nik.masked).toContain("[NIK_1]");
  });
  it("teks tanpa data pribadi tidak berubah", () => {
    const t = "Rapat besok jam 10 membahas anggaran 2027";
    expect(mask(t).masked).toBe(t);
  });
  it("token tak dikenal dibiarkan saat pemulihan", () => {
    expect(unmask("[EMAIL_9]", {})).toBe("[EMAIL_9]");
  });
});
