// Titik masuk produksi. ROLE=all (bawaan) menjalankan API dan Worker dalam satu proses, cocok untuk hosting
// kecil (satu mesin); ROLE=api atau ROLE=worker memisahkannya bila diperlukan (SRS 4.1).
const role = process.env.ROLE ?? "all";
if (role !== "api" && role !== "worker" && role !== "all") throw new Error(`ROLE tidak dikenal: ${role}`);
if (role === "api" || role === "all") await (await import("./api/main.js")).startApi();
if (role === "worker" || role === "all") (await import("./worker/main.js")).startWorker();
