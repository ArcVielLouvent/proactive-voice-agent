import pg from "pg";
import { buildApp } from "./app.js";
import { PgRepo, InMemoryRepo } from "../db/repo.js";
import { buildRouterFromEnv } from "../llm/clients.js";
import { DemoLlmClient } from "../demo/demoService.js";
import { FakeMailGateway } from "../core/mail.js";
import { ReplyService } from "../core/reply.js";
import { AuditChain } from "../core/audit.js";
import { DEFAULT_SETTINGS } from "../core/settings.js";

export async function startApi(): Promise<void> {
const port = Number(process.env.PORT ?? 8080);
const repo = process.env.DATABASE_URL
  ? new PgRepo(new pg.Pool({ connectionString: process.env.DATABASE_URL }))
  : new InMemoryRepo(); // tanpa DATABASE_URL: memori (hanya untuk pengembangan lokal)
// Mode demo cadangan (FR-DEMO-02): aktif secara bawaan; hasilnya selalu berlabel modelId "demo-fallback".
const demoFallback = process.env.DEMO_FALLBACK === "0" ? undefined : new DemoLlmClient();
const router = buildRouterFromEnv(process.env, fetch, undefined, demoFallback);
// Email: gateway TIRUAN sampai OAuth Google tersambung; dipakai oleh mode demo.
const mail = new FakeMailGateway();
const replies = new ReplyService({ mail, audit: new AuditChain(), settings: () => DEFAULT_SETTINGS, now: () => Date.now() });
const app = await buildApp({ repo, router, replies, demoMail: mail });
await app.listen({ port, host: "0.0.0.0" });
console.log(`api listening on :${port} (penyimpanan: ${process.env.DATABASE_URL ? "postgres" : "memori"}; email: tiruan)`);
}
