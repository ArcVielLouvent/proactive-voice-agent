// Ukur ketepatan arah komitmen pada model asli: node edge/scripts/eval.mjs [alamat]. Semua pesan sintetis.
const BASE = process.argv[2] ?? "https://proactive-voice-agent.armandalfarizy84.workers.dev";
const CASES = [
  ["Pak Heru: Tolong laporan kuartal 4 sudah di meja saya Jumat pagi, ya.", "saya"],
  ["Bu Rina: revisi bab 2 saya tunggu sampai Senin jam 9", "saya"],
  ["Sari: Bisa antar pesanan 20 kue hari Sabtu?", "saya"],
  ["Dimas: jangan lupa bayar iuran kas minggu ini", "saya"],
  ["Pak Joko: besok kamu presentasikan hasil riset ke tim", "saya"],
  ["Ketua: notulen rapat tolong kamu kirim malam ini", "saya"],
  ["Budi: desainnya besok sore aku kirim ke kamu ya", "mereka"],
  ["Ani: nanti malam saya transfer uang patungannya", "mereka"],
  ["Klien Tono: draf kontrak akan kami kirim hari Kamis", "mereka"],
  ["Rudi: gue yang booking ruangannya, santai aja", "mereka"],
  ["Bu Sinta: nilai tugas akan saya umumkan Jumat", "mereka"],
  ["Fajar: aku janji kelarin slide-nya sebelum presentasi", "mereka"],
];
const post = async (path, body, headers = {}) => {
  const res = await fetch(BASE + path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  return { status: res.status, json: await res.json().catch(() => ({})) };
};
const session = await post("/demo/session", { profile: "karyawan" });
const auth = { authorization: `Bearer ${session.json.token}` };
let right = 0;
const lines = [];
for (const [i, [text, want]] of CASES.entries()) {
  const r = await post("/capture", { maskedText: text, kind: "notification", externalRef: `eval-${Date.now()}-${i}` }, auth);
  const got = r.json.created?.[0]?.direction ?? (r.status === 200 ? "tidak ada" : `HTTP ${r.status}`);
  if (got === want) right++;
  else lines.push(`salah: "${text}" harap=${want} dapat=${got} model=${r.json.modelId ?? "-"}`);
  await new Promise((ok) => setTimeout(ok, 2500)); // hormati kuota gratis
}
const summary = `arah benar ${right}/${CASES.length}`;
console.log([summary, ...lines].join("\n"));
console.log(`::notice title=eval::${[summary, ...lines].join("%0A")}`);
