/** Statistik uji koneksi (ping dan lama respons) untuk CI. Fungsi murni agar dapat diuji. */
export interface Sample { ok: boolean; ms: number; status?: number; error?: string }

export interface Summary {
  runs: number;
  okRuns: number;
  minMs: number | null;
  p50Ms: number | null;
  maxMs: number | null;
  lastStatus: number | null;
  lastError: string | null;
}

export function percentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx] ?? null;
}

export function summarize(samples: Sample[]): Summary {
  const okMs = samples.filter((s) => s.ok).map((s) => s.ms).sort((a, b) => a - b);
  const last = samples[samples.length - 1];
  return {
    runs: samples.length,
    okRuns: okMs.length,
    minMs: okMs.length ? okMs[0]! : null,
    p50Ms: percentile(okMs, 50),
    maxMs: okMs.length ? okMs[okMs.length - 1]! : null,
    lastStatus: last?.status ?? null,
    lastError: last?.error ?? null,
  };
}

export async function timeIt(fn: () => Promise<{ status?: number }>): Promise<Sample> {
  const t0 = performance.now();
  try {
    const r = await fn();
    const ms = Math.round(performance.now() - t0);
    const status = r.status;
    return { ok: status === undefined || status < 500, ms, ...(status !== undefined ? { status } : {}) };
  } catch (e) {
    const err = e as { status?: number; message?: string };
    return { ok: false, ms: Math.round(performance.now() - t0), ...(err.status ? { status: err.status } : {}), error: err.message ?? "gagal" };
  }
}

export interface ProbeRow { target: string; kind: "ping" | "completion"; summary: Summary; skipped?: string }

export function toMarkdown(rows: ProbeRow[], meta: { runner: string; at: string }): string {
  const f = (n: number | null) => (n === null ? "-" : `${n} ms`);
  const lines = [
    "## Uji koneksi penyedia model",
    "",
    `Waktu: ${meta.at}. Dijalankan dari: ${meta.runner}. Latensi dari runner CI bukan latensi dari Indonesia; gunakan sebagai pembanding antarpenyedia dan penanda perubahan.`,
    "",
    "| Target | Jenis | Berhasil | Min | p50 | Maks | Status terakhir | Catatan |",
    "|---|---|---|---|---|---|---|---|",
  ];
  for (const r of rows) {
    if (r.skipped) { lines.push(`| ${r.target} | ${r.kind} | - | - | - | - | - | dilewati: ${r.skipped} |`); continue; }
    const s = r.summary;
    lines.push(`| ${r.target} | ${r.kind} | ${s.okRuns}/${s.runs} | ${f(s.minMs)} | ${f(s.p50Ms)} | ${f(s.maxMs)} | ${s.lastStatus ?? "-"} | ${s.lastError ?? ""} |`);
  }
  return lines.join("\n") + "\n";
}

/** Gagal bila ada target terkonfigurasi (tidak dilewati) yang tidak berhasil sekali pun. */
export function hasHardFailure(rows: ProbeRow[]): boolean {
  return rows.some((r) => !r.skipped && r.summary.okRuns === 0);
}
