import { writeFileSync, appendFileSync } from "node:fs";
import os from "node:os";
import { GeminiClient, OpenAiCompatClient } from "../src/llm/clients.js";
import { hasHardFailure, summarize, timeIt, toMarkdown, type ProbeRow, type Sample } from "../src/llm/probe.js";

const RUNS = Number(process.env.PROBE_RUNS ?? 3);
const env = process.env;
const rows: ProbeRow[] = [];

// 1) ping tanpa kunci: waktu sampai ada respons HTTP dari host penyedia
const hosts: Record<string, string> = {
  groq: "https://api.groq.com/openai/v1/models",
  gemini: "https://generativelanguage.googleapis.com/",
  openrouter: "https://openrouter.ai/api/v1/models",
};
for (const [name, url] of Object.entries(hosts)) {
  const samples: Sample[] = [];
  for (let i = 0; i < RUNS + 2; i++) samples.push(await timeIt(async () => ({ status: (await fetch(url, { method: "GET", signal: AbortSignal.timeout(10_000) })).status })));
  rows.push({ target: name, kind: "ping", summary: summarize(samples.slice(1)) }); // buang sampel pertama (DNS dan TLS dingin)
}

// 2) completion kecil bila kunci tersedia; sengaja memakai klien yang sama dengan aplikasi
const req = { prompt: 'Balas hanya JSON: {"ok":true}', expectJson: true };
const clients: { name: string; key?: string; make: (k: string) => { complete: (r: typeof req, t: number) => Promise<string> } }[] = [
  { name: "groq", key: env.GROQ_API_KEY, make: (k) => new OpenAiCompatClient("groq", "https://api.groq.com/openai/v1", k, env.GROQ_MODEL_SMALL ?? "llama-3.1-8b-instant") },
  { name: "gemini", key: env.GEMINI_API_KEY, make: (k) => new GeminiClient("gemini", k, env.GEMINI_MODEL ?? "gemini-2.0-flash") },
  { name: "openrouter", key: env.OPENROUTER_API_KEY, make: (k) => new OpenAiCompatClient("openrouter", "https://openrouter.ai/api/v1", k, env.OPENROUTER_MODEL ?? "meta-llama/llama-3.3-70b-instruct:free") },
];
for (const c of clients) {
  if (!c.key) { rows.push({ target: c.name, kind: "completion", summary: summarize([]), skipped: "kunci API tidak tersedia (secret belum diisi)" }); continue; }
  const client = c.make(c.key);
  const samples: Sample[] = [];
  for (let i = 0; i < RUNS; i++) samples.push(await timeIt(async () => { await client.complete(req, 30_000); return { status: 200 }; }));
  rows.push({ target: c.name, kind: "completion", summary: summarize(samples) });
}

const md = toMarkdown(rows, { runner: `${os.platform()} ${os.arch()} (${env.GITHUB_ACTIONS ? "GitHub Actions" : "lokal"})`, at: new Date().toISOString() });
console.log(md);
if (env.GITHUB_ACTIONS) {
  // anotasi CI: dapat dibaca lewat API check-runs tanpa mengunduh artefak
  for (const r of rows) {
    const x = r.summary;
    const msg = r.skipped ? `dilewati: ${r.skipped}` : `${x.okRuns}/${x.runs} ok, min=${x.minMs} p50=${x.p50Ms} max=${x.maxMs} ms, status=${x.lastStatus ?? "-"}`;
    console.log(`::notice title=probe ${r.target} ${r.kind}::${msg}`);
  }
}
writeFileSync("probe-result.json", JSON.stringify({ at: new Date().toISOString(), rows }, null, 2));
if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, md);
if (hasHardFailure(rows)) { console.error("Ada target terkonfigurasi yang gagal total."); process.exit(1); }
