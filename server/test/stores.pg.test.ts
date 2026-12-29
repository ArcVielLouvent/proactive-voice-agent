import { readFile } from "node:fs/promises";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import pg from "pg";
import { createServices } from "../src/services.js";
import { PgSettingsStore, PgAuditStore, PgAccountStore } from "../src/db/stores.js";

const url = process.env.TEST_DATABASE_URL;
describe.skipIf(!url)("Postgres: aksi, audit, saklar, dan tugas bertahan setelah restart", () => {
  let pool: pg.Pool;
  let userId: string;
  const env = { TOKEN_ENC_KEY: "k".repeat(40) };
  beforeAll(async () => {
    pool = new pg.Pool({ connectionString: url });
    // skema aman dijalankan berulang
    const sql = await readFile(new URL("../src/db/schema.sql", import.meta.url), "utf8");
    await pool.query("SELECT pg_advisory_lock(42)").then(() => pool.query(sql)).finally(() => pool.query("SELECT pg_advisory_unlock(42)"));
    userId = await createServices(env, { pool }).repo.createDemoUser("uji");
  });
  afterAll(async () => { await pool.end(); });

  it("persetujuan yang menunggu dilanjutkan proses baru, isi terenkripsi, dan hanya sekali", async () => {
    const a = createServices(env, { pool });
    await a.demoMail.add({ id: "m1", channel: "gmail", senderName: "Bu Rina", senderAddress: "rina@a.example", snippet: "halo" }, userId);
    const req = (await a.replies.propose({ userId, sourceMessageId: "m1", body: "Rahasia sekali" })) as { actionId: string };
    await a.actions.decide(userId, req.actionId, "voice", "approve");
    const raw = (await pool.query("SELECT payload::text AS p FROM pending_actions WHERE id=$1", [req.actionId])).rows[0].p as string;
    expect(raw).not.toContain("Rahasia");
    expect(raw).not.toContain("rina@");

    const b = createServices(env, { pool }); // "restart"
    const done = await b.actions.decide(userId, req.actionId, "popup", "approve");
    expect(done[0]).toMatchObject({ status: "EXECUTED" });
    expect(b.demoMail.sent).toHaveLength(1);
    expect((await b.actions.decide(userId, req.actionId, "popup", "approve"))[0]).toMatchObject({ status: "EXECUTED" });
    expect(b.demoMail.sent).toHaveLength(1);

    // isi yang sama diusulkan lagi: tidak dikirim dua kali
    await b.demoMail.add({ id: "m1", channel: "gmail", senderName: "Bu Rina", senderAddress: "rina@a.example", snippet: "halo" }, userId);
    const again = (await b.replies.propose({ userId, sourceMessageId: "m1", body: "Rahasia sekali" })) as { actionId: string };
    await b.actions.decide(userId, again.actionId, "voice", "approve");
    const dup = await b.actions.decide(userId, again.actionId, "popup", "approve");
    expect(dup.some((m) => m.type === "assistant.sentence")).toBe(true);
    expect(b.demoMail.sent).toHaveLength(1);
  });
  it("rantai audit tersimpan, sah, dan perubahan di basis data terdeteksi", async () => {
    const store = new PgAuditStore(pool);
    await Promise.all(Array.from({ length: 5 }, (_, i) => store.append(userId, "uji", `n${i}`, Date.now())));
    expect((await store.verify(userId)).ok).toBe(true);
    await pool.query("UPDATE audit_logs SET detail='\"diubah\"' WHERE user_id=$1 AND seq=2", [userId]);
    expect(await store.verify(userId)).toMatchObject({ ok: false, brokenAt: 2 });
  });
  it("saklar dan tugas tersimpan", async () => {
    await new PgSettingsStore(pool).update(userId, { voiceEnabled: false, timezone: "Asia/Jayapura" });
    await new PgSettingsStore(pool).update(userId, { dayStartMin: 420 });
    expect(await new PgSettingsStore(pool).get(userId)).toMatchObject({ voiceEnabled: false, timezone: "Asia/Jayapura", dayStartMin: 420 });
    const repo = createServices(env, { pool }).repo;
    const t = await repo.createTask(userId, { title: "uji", estMinutes: 30 });
    expect((await repo.listOpenTasks(userId)).map((x) => x.id)).toContain(t.id);
    expect(await repo.completeTask(userId, t.id)).toBe(true);
    expect(await repo.completeTask(userId, t.id)).toBe(false);
  });
  it("akun Google: simpan, baca, dan putus", async () => {
    const accounts = new PgAccountStore(pool);
    const sub = `uji-${Date.now()}`;
    const id = await accounts.upsertUser({ sub, email: "uji@contoh.example" });
    expect(await accounts.upsertUser({ sub })).toBe(id);
    expect(await accounts.get(id)).toBeNull();
    await accounts.saveTokens({ userId: id, googleSub: sub, refreshTokenEnc: Buffer.from("sandi").toString("base64"), scopes: "a b" });
    expect(await accounts.get(id)).toMatchObject({ refreshTokenEnc: Buffer.from("sandi").toString("base64"), scopes: "a b" });
    expect(await accounts.listLinked()).toContain(id);
    await accounts.unlink(id);
    expect(await accounts.get(id)).toBeNull();
    expect(await accounts.isGoogleUser(id)).toBe(true);
  });
});

describe.skipIf(!url)("Postgres: hapus akun menghapus semua baris milik pengguna", () => {
  it("komitmen, tugas, aksi, audit, dan data demo ikut terhapus", async () => {
    const pool = new pg.Pool({ connectionString: url });
    const svc = createServices({ TOKEN_ENC_KEY: "k".repeat(40) }, { pool });
    const id = await svc.repo.createDemoUser("hapus");
    await svc.repo.createTask(id, { title: "t" });
    await svc.demoMail.add({ id: "m", channel: "gmail", senderName: "a", senderAddress: "a@b.example", snippet: "x" }, id);
    await svc.settings.update(id, { voiceEnabled: false });
    await svc.audit.append(id, "uji", "x", Date.now());
    await svc.erase(id);
    for (const t of ["tasks", "demo_mail", "audit_logs"]) {
      expect((await pool.query(`SELECT count(*)::int AS n FROM ${t} WHERE user_id=$1`, [id])).rows[0].n).toBe(0);
    }
    expect((await pool.query("SELECT count(*)::int AS n FROM users WHERE id=$1", [id])).rows[0].n).toBe(0);
    await pool.end();
  });
});
