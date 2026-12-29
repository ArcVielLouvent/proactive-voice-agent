// Uji alur inti terhadap server yang sudah online: node edge/scripts/smoke.mjs [alamat]
const BASE = process.argv[2] ?? "https://proactive-voice-agent.armandalfarizy84.workers.dev";
const out = [];
let failed = 0;
let auth = {};

async function call(method, path, body) {
  const t = Date.now();
  const res = await fetch(BASE + path, { method, headers: { ...auth, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch { json = { raw: text.slice(0, 200) }; }
  return { status: res.status, json, ms: Date.now() - t };
}
function check(name, r, ok, info = "") {
  if (!ok) failed++;
  out.push(`${ok ? "LOLOS" : "GAGAL"} ${name}: HTTP ${r.status} ${r.ms} ms ${info}${ok ? "" : " " + JSON.stringify(r.json).slice(0, 200)}`);
}

let r = await call("GET", "/health");
check("health", r, r.json.ok === true);
r = await call("GET", "/commitments");
check("tanpa token ditolak", r, r.status === 401);

r = await call("POST", "/demo/session", { profile: "karyawan" });
check("sesi demo", r, !!r.json.token);
auth = { authorization: `Bearer ${r.json.token}` };
const msg = r.json.messages?.[0] ?? {};

r = await call("POST", "/capture", { maskedText: msg.maskedText, kind: "notification", externalRef: msg.id });
const c = r.json.created?.[0];
check("tangkap komitmen", r, !!c, `model=${r.json.modelId} arah=${c?.direction}`);
check("permintaan atasan = tugas saya", r, c?.direction === "saya");
r = await call("POST", `/commitments/${c?.id}/decision`, { decision: "approve" });
check("setujui komitmen", r, !!r.json.task);
r = await call("GET", "/briefing");
check("briefing", r, !!r.json.spoken, r.json.spoken ?? "");
r = await call("POST", "/advice", { estimateMinutes: 180, dueIso: new Date(Date.now() + 6 * 86_400_000).toISOString() });
check("penasihat", r, !!r.json.decision, `${r.json.decision} saldo=${r.json.balanceAfter}`);
r = await call("POST", "/replies/propose", { sourceMessageId: msg.id, body: "Siap, saya kerjakan." });
const id = r.json.actionId;
check("usul balasan R3", r, r.json.tier === "R3");
r = await call("POST", `/actions/${id}/decision`, { channel: "voice", decision: "approve" });
check("konfirmasi 1", r, r.json.messages?.[0]?.type === "approval.request");
r = await call("POST", `/actions/${id}/decision`, { channel: "popup", decision: "approve" });
check("konfirmasi 2 lalu kirim", r, r.json.messages?.[0]?.status === "EXECUTED");
r = await call("GET", "/auth/config");
check("konfigurasi Google", r, "googleClientId" in r.json, r.json.googleClientId ? "aktif" : "belum diisi");
// model asli: hanya diperiksa, kegagalan kuota gratis tidak menggagalkan uji inti
r = await call("POST", "/command", { text: "besok aku ada jadwal apa aja?" });
out.push(`INFO perintah bebas: HTTP ${r.status} ${r.ms} ms ${JSON.stringify(r.json.messages?.[0]?.text ?? r.json.messages?.[0]?.message ?? r.json).slice(0, 160)}`);
r = await call("POST", "/capture", { maskedText: "Bu Sari: tolong kirim notulen rapat hari Senin jam 9 ya", kind: "notification", externalRef: `smoke-${Date.now()}` });
out.push(`INFO ekstraksi pesan baru: HTTP ${r.status} ${r.ms} ms model=${r.json.modelId ?? "-"} usulan=${r.json.created?.length ?? 0} ${r.json.created?.[0]?.title ?? r.json.detail ?? ""}`);
r = await call("POST", "/capture", { maskedText: "Budi: desainnya besok sore aku kirim ke kamu ya", kind: "notification", externalRef: `smoke2-${Date.now()}` });
out.push(`INFO janji orang lain: model=${r.json.modelId ?? "-"} arah=${r.json.created?.[0]?.direction ?? "-"} ${r.json.created?.[0]?.title ?? r.json.detail ?? ""}`);
r = await call("POST", "/command", { text: "batalkan acara presentasi ke klien" });
out.push(`INFO batalkan acara: HTTP ${r.status} ${JSON.stringify(r.json.messages?.[0]?.readback ?? r.json.messages?.[0]?.text ?? r.json).slice(0, 160)}`);
r = await call("GET", "/audit/verify");
check("audit sah", r, r.json.ok === true, `entri=${r.json.entries}`);
for (let i = 0; i < 3; i++) {
  r = await call("GET", "/tasks");
  check(`ulang tugas ${i + 1}`, r, r.json.tasks?.length >= 1);
}

// hapus akun uji: membuktikan penghapusan di server online dan tidak menumpuk data demo
r = await call("DELETE", "/account", { confirm: "HAPUS" });
check("hapus seluruh data akun", r, r.json.erased === true);
r = await call("GET", "/tasks");
check("data sudah kosong", r, r.json.tasks?.length === 0);

console.log(out.join("\n"));
console.log(`::notice title=smoke::${out.join("%0A")}`);
if (failed) process.exit(1);
