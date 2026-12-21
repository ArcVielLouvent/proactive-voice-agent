import pg from "pg";
import { InMemoryReminderStore, PgReminderStore } from "./reminderStore.js";
import { FakeSink, ReminderService } from "./reminderService.js";

// Titik masuk Worker. Pengingat sudah tahan restart (disimpan di Postgres). Yang BELUM tersambung:
// pembacaan Google Calendar (menunggu OAuth) dan pengiriman FCM (sink masih tiruan yang mencatat ke log).
export function startWorker(): void {
const store = process.env.DATABASE_URL ? new PgReminderStore(new pg.Pool({ connectionString: process.env.DATABASE_URL })) : new InMemoryReminderStore();
const sink = { send: async (u: string, n: unknown) => console.log("[notifikasi tiruan]", u, JSON.stringify(n)) };
void FakeSink;
const svc = new ReminderService({
  store, sink,
  users: () => ({ quiet: { startMin: 22 * 60, endMin: 6 * 60, tzOffsetMin: 420 }, gate: () => ({ minutesIntoDay: 0, quiet: { startMin: 22 * 60, endMin: 6 * 60 }, mode: { focus: false, call: false, dnd: false }, usedThisHour: 0, usedToday: 0, voiceAllowed: false }) }),
  meta: { get: async () => null },
});
const every = Number(process.env.TICK_SECONDS ?? 30) * 1000;
console.log(`worker: tick tiap ${every / 1000} detik (penyimpanan: ${process.env.DATABASE_URL ? "postgres" : "memori"})`);
setInterval(() => svc.tick(new Date()).then((r) => (r.delivered + r.held + r.expired > 0 ? console.log("tick", r) : undefined)).catch((e) => console.error("tick gagal", e)), every);
}
