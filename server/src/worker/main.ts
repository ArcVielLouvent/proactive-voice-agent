import pg from "pg";
import { InMemoryReminderStore, PgReminderStore } from "./reminderStore.js";
import type { NotificationSink } from "./reminderService.js";
import { createServices } from "../services.js";
import { CalendarSync } from "./calendarSync.js";
import { scanMail } from "./mailScan.js";
import { FcmSink, type ServiceAccount } from "../google/fcm.js";
import { PARAMS } from "../core/params.js";

// Titik masuk Worker: sinkron kalender berkala (FR-PRO-10) dan pengingat tahan restart.
// Akun demo tidak ikut (datanya hidup di proses API); hanya akun yang tersambung Google.
export function startWorker(): void {
  const pool = process.env.DATABASE_URL ? new pg.Pool({ connectionString: process.env.DATABASE_URL }) : undefined;
  // tanpa model cadangan demo: bila model gagal, email dicoba lagi pada pemindaian berikutnya
  const svc = createServices({ ...process.env, DEMO_FALLBACK: "0" }, pool ? { pool } : {});
  const store = pool ? new PgReminderStore(pool) : new InMemoryReminderStore();
  const sa = process.env.FCM_SERVICE_ACCOUNT_B64
    ? (JSON.parse(Buffer.from(process.env.FCM_SERVICE_ACCOUNT_B64, "base64").toString("utf8")) as ServiceAccount) : null;
  const sink: NotificationSink = sa
    ? new FcmSink(sa, (u) => svc.accounts.devices(u))
    : { send: async (u, n) => console.log("[notifikasi tiruan]", u, n.title) };
  const sync = new CalendarSync({ store, calendar: svc.calendar, settings: (u) => svc.settings.get(u), sink });

  const every = Number(process.env.TICK_SECONDS ?? 30) * 1000;
  let lastScan = 0;
  let running = false;
  console.log(`worker: tick tiap ${every / 1000} detik (FCM: ${sa ? "aktif" : "tiruan"})`);
  setInterval(async () => {
    if (running) return;
    running = true;
    try {
      const now = new Date();
      if (+now - lastScan >= PARAMS.scanIntervalMinutes * 60_000) {
        lastScan = +now;
        for (const u of await svc.accounts.listLinked()) {
          await sync.syncUser(u, now).catch((e) => console.error("sinkron kalender gagal", u, e.message));
          await scanMail(u, now, { mail: svc.mail, router: svc.router, repo: svc.repo, sink, settings: (x) => svc.settings.get(x) })
            .catch((e) => console.error("pindai email gagal", u, e.message));
        }
      }
      const r = await sync.service.tick(now);
      if (r.delivered + r.held + r.expired > 0) console.log("tick", r);
    } catch (e) {
      console.error("tick gagal", e);
    } finally {
      running = false;
    }
  }, every);
}
