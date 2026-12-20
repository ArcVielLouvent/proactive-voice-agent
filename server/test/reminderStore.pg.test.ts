import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { PgReminderStore } from "../src/worker/reminderStore.js";
import { FakeSink, ReminderService, type EventMeta } from "../src/worker/reminderService.js";

const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;
const WIB = 420;
const wib = (day: number, h: number, m = 0) => new Date(Date.UTC(2026, 11, day, h, m) - WIB * 60_000);

d("pengingat tahan restart (Postgres nyata)", () => {
  let pool: pg.Pool; let userId: string;
  beforeAll(async () => {
    pool = new pg.Pool({ connectionString: url });
    userId = String((await pool.query(`INSERT INTO users (email, display_name) VALUES ($1,'Uji') RETURNING id`, [`r${Date.now()}@test`])).rows[0].id);
  });
  afterAll(async () => { await pool.query(`DELETE FROM users WHERE id=$1`, [userId]); await pool.end(); });

  const mk = (store: PgReminderStore, sink: FakeSink, start: Date) => new ReminderService({
    store, sink, tz: WIB,
    users: () => ({ quiet: { startMin: 1320, endMin: 360, tzOffsetMin: WIB }, gate: () => ({ minutesIntoDay: 540, quiet: { startMin: 1320, endMin: 360 }, mode: { focus: false, call: false, dnd: false }, usedThisHour: 0, usedToday: 0, voiceAllowed: false }) }),
    meta: { get: async (): Promise<EventMeta> => ({ title: "Rapat", start, isHost: true, hasDescription: true, hasDocs: true, attendeeCount: 2, hasPrepTask: true }) },
  });

  it("dijadwalkan oleh satu instance, dikirim oleh instance baru setelah restart, tepat sekali", async () => {
    const start = wib(21, 14);
    const sinkA = new FakeSink();
    const a = mk(new PgReminderStore(pool), sinkA, start);
    const r = await a.syncEvent(userId, { id: "ev-restart", start, isHost: true }, wib(21, 6));
    expect(r.created).toBe(2);
    expect((await a.syncEvent(userId, { id: "ev-restart", start, isHost: true }, wib(21, 6))).created).toBe(0); // idempoten
    // "restart": objek baru, tanpa memori
    const sinkB = new FakeSink();
    const b = mk(new PgReminderStore(pool), sinkB, start);
    expect((await b.tick(wib(21, 11, 0))).delivered).toBe(1);
    expect((await b.tick(wib(21, 11, 1))).delivered).toBe(0);
    expect((await b.tick(wib(21, 13, 0))).delivered).toBe(1);
    expect(sinkB.sent).toHaveLength(2);
    expect(sinkA.sent).toHaveLength(0);
  });
  it("event diubah: yang lama dibatalkan di database", async () => {
    const s1 = wib(22, 14), s2 = wib(22, 17);
    const svc = mk(new PgReminderStore(pool), new FakeSink(), s2);
    await svc.syncEvent(userId, { id: "ev-change", start: s1, isHost: true }, wib(22, 6));
    const r = await svc.syncEvent(userId, { id: "ev-change", start: s2, isHost: true }, wib(22, 6));
    expect(r.cancelled).toBe(2);
    expect(r.created).toBe(2);
    const n = await pool.query(`SELECT count(*)::int AS n FROM reminders WHERE user_id=$1 AND source_id='ev-change' AND status IN ('SCHEDULED','SHIFTED')`, [userId]);
    expect(n.rows[0].n).toBe(2);
  });
});
