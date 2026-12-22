import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { PgRepo } from "../src/db/repo.js";

const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip; // integrasi nyata hanya bila ada Postgres (CI memakai service container)

d("PgRepo (Postgres nyata)", () => {
  let pool: pg.Pool; let repo: PgRepo; let userId: string; let other: string;
  beforeAll(async () => {
    pool = new pg.Pool({ connectionString: url });
    userId = String((await pool.query(`INSERT INTO users (email, display_name) VALUES ($1,'Uji') RETURNING id`, [`u${Date.now()}@test`])).rows[0].id);
    other = String((await pool.query(`INSERT INTO users (email, display_name) VALUES ($1,'Lain') RETURNING id`, [`o${Date.now()}@test`])).rows[0].id);
    repo = new PgRepo(pool);
  });
  afterAll(async () => { await pool.query(`DELETE FROM users WHERE id = ANY($1)`, [[userId, other]]); await pool.end(); });

  const src = { kind: "notification", externalRef: "ref-1", maskedText: "pesan tersamar" };
  const items = [
    { title: "Kumpulkan laporan", direction: "saya" as const, confidence: 0.9, counterpartAlias: "Bu Rina", dueAt: new Date("2026-12-21T09:59:00Z"), estMinutes: 90, context: "kuliah" },
    { title: "Kirim materi", direction: "mereka" as const, confidence: 0.8, counterpartAlias: "Dimas" },
  ];

  it("pengguna demo dibuat sebagai baris users bertipe uuid dan dapat dipakai menangkap komitmen", async () => {
    const id = await repo.createDemoUser("mahasiswa");
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    const r = await repo.saveCaptured(id, { kind: "notification", externalRef: "demo-1", maskedText: "x" }, [{ title: "Tugas demo", direction: "saya", confidence: 0.9 }]);
    expect(r.created).toHaveLength(1);
    await pool.query(`DELETE FROM users WHERE id=$1`, [id]);
  });
  it("menyimpan, menolak duplikat, dan memfilter per arah", async () => {
    const a = await repo.saveCaptured(userId, src, items);
    expect(a.created).toHaveLength(2);
    const b = await repo.saveCaptured(userId, src, items);
    expect(b.created).toHaveLength(0);
    expect(b.duplicates).toBe(2);
    expect((await repo.list(userId, { direction: "saya" })).map((c) => c.title)).toEqual(["Kumpulkan laporan"]);
    expect((await repo.list(userId))[0]!.counterpartAlias).toBeTruthy();
  });
  it("setuju membuat tugas; tidak dapat diputuskan dua kali; terisolasi per pengguna", async () => {
    const [first] = await repo.list(userId, { status: "PROPOSED", direction: "saya" });
    expect(await repo.decide(other, first!.id, "approve")).toBeNull();
    const ok = await repo.decide(userId, first!.id, "approve");
    expect(ok!.commitment.status).toBe("ACTIVE");
    expect(ok!.task!.title).toBe("Kumpulkan laporan");
    expect(await repo.decide(userId, first!.id, "approve")).toBeNull();
    const t = await pool.query(`SELECT count(*)::int AS n FROM tasks WHERE commitment_id=$1`, [first!.id]);
    expect(t.rows[0].n).toBe(1);
  });
});
