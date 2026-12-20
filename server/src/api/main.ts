import pg from "pg";
import { buildApp } from "./app.js";
import { PgRepo, InMemoryRepo } from "../db/repo.js";
import { buildRouterFromEnv } from "../llm/clients.js";

const port = Number(process.env.PORT ?? 8080);
const repo = process.env.DATABASE_URL
  ? new PgRepo(new pg.Pool({ connectionString: process.env.DATABASE_URL }))
  : new InMemoryRepo(); // tanpa DATABASE_URL: memori (hanya untuk pengembangan lokal)
const router = buildRouterFromEnv(process.env);
const app = await buildApp({ repo, router });
await app.listen({ port, host: "0.0.0.0" });
console.log(`api listening on :${port} (penyimpanan: ${process.env.DATABASE_URL ? "postgres" : "memori"})`);
