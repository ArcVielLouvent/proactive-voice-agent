import { describe, it, expect } from "vitest";
import { hasHardFailure, percentile, summarize, timeIt, toMarkdown, type ProbeRow } from "../src/llm/probe.js";

describe("statistik uji koneksi", () => {
  it("persentil dan ringkasan", () => {
    expect(percentile([10, 20, 30, 40, 50], 50)).toBe(30);
    expect(percentile([], 50)).toBeNull();
    const s = summarize([{ ok: true, ms: 120, status: 200 }, { ok: true, ms: 80, status: 200 }, { ok: false, ms: 5000, status: 429, error: "HTTP 429" }]);
    expect(s).toMatchObject({ runs: 3, okRuns: 2, minMs: 80, p50Ms: 80, maxMs: 120, lastStatus: 429, lastError: "HTTP 429" });
  });
  it("timeIt mencatat sukses, status 4xx, dan kegagalan", async () => {
    expect((await timeIt(async () => ({ status: 200 }))).ok).toBe(true);
    expect((await timeIt(async () => ({ status: 404 }))).ok).toBe(true); // host terjangkau
    expect((await timeIt(async () => ({ status: 503 }))).ok).toBe(false);
    const bad = await timeIt(async () => { throw Object.assign(new Error("boom"), { status: 429 }); });
    expect(bad).toMatchObject({ ok: false, status: 429, error: "boom" });
  });
  it("tabel markdown memuat catatan latensi dan baris yang dilewati", () => {
    const rows: ProbeRow[] = [
      { target: "groq", kind: "ping", summary: summarize([{ ok: true, ms: 100, status: 200 }]) },
      { target: "gemini", kind: "completion", summary: summarize([]), skipped: "kunci API tidak tersedia" },
    ];
    const md = toMarkdown(rows, { runner: "linux x64", at: "2026-12-20T00:00:00Z" });
    expect(md).toContain("bukan latensi dari Indonesia");
    expect(md).toContain("| groq | ping | 1/1 | 100 ms | 100 ms | 100 ms | 200 |");
    expect(md).toContain("dilewati: kunci API tidak tersedia");
  });
  it("kegagalan keras hanya untuk target terkonfigurasi", () => {
    const skipped: ProbeRow = { target: "a", kind: "completion", summary: summarize([]), skipped: "x" };
    const failed: ProbeRow = { target: "b", kind: "completion", summary: summarize([{ ok: false, ms: 1, error: "e" }]) };
    expect(hasHardFailure([skipped])).toBe(false);
    expect(hasHardFailure([skipped, failed])).toBe(true);
  });
});
