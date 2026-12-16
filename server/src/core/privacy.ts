/**
 * Penyamaran data pribadi (FR-PRIV, UC-35). Di produksi logika yang sama berjalan di HP (Kotlin).
 * Batasan jujur: nama orang di luar kontak, alamat, dan konteks sensitif lain dapat lolos.
 */
export interface MaskResult {
  masked: string;
  map: Record<string, string>;
}

function luhn(digits: string): boolean {
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = digits.charCodeAt(i) - 48;
    if (alt) { n *= 2; if (n > 9) n -= 9; }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const LONG_DIGITS = /(?<![\d])(?:\d[ -]?){12,19}(?![\d])/g; // kartu, NIK, rekening panjang
const PHONE = /(?<![\d])(?:\+62|62|0)[ -]?8[1-9](?:[ -]?\d){7,11}(?![\d])/g;
const ACCOUNT = /(?<![\d])\d{10,15}(?![\d])/g;

export function mask(text: string): MaskResult {
  const map: Record<string, string> = {};
  const counters: Record<string, number> = {};
  const token = (kind: string, original: string) => {
    counters[kind] = (counters[kind] ?? 0) + 1;
    const t = `[${kind}_${counters[kind]}]`;
    map[t] = original;
    return t;
  };
  let out = text.replace(EMAIL, (m) => token("EMAIL", m));
  out = out.replace(LONG_DIGITS, (m) => {
    const d = m.replace(/[ -]/g, "");
    if (d.length === 16 && /^\d+$/.test(d)) return luhn(d) ? token("KARTU", m) : token("NIK", m);
    if (d.length >= 13 && d.length <= 19 && luhn(d)) return token("KARTU", m);
    return m;
  });
  out = out.replace(PHONE, (m) => token("TELEPON", m));
  out = out.replace(ACCOUNT, (m) => token("REKENING", m));
  return { masked: out, map };
}

export function unmask(text: string, map: Record<string, string>): string {
  return text.replace(/\[[A-Z]+_\d+\]/g, (t) => map[t] ?? t);
}
