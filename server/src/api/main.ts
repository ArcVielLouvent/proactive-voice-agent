import { buildApp } from "./app.js";
import { registerWs } from "./ws.js";
import { createServices } from "../services.js";

export async function startApi(): Promise<void> {
  const port = Number(process.env.PORT ?? 8080);
  if (!process.env.JWT_SECRET) console.warn("PERINGATAN: JWT_SECRET kosong; token hangus setiap server dimulai ulang.");
  const svc = createServices(process.env);
  const app = await buildApp(svc, { trustProxy: process.env.TRUST_PROXY === "1", websocket: registerWs });
  await app.listen({ port, host: "0.0.0.0" });
  console.log(`api listening on :${port} (penyimpanan: ${process.env.DATABASE_URL ? "postgres" : "memori"}; Google: ${svc.google ? "aktif" : "belum dikonfigurasi, hanya demo"})`);
}
