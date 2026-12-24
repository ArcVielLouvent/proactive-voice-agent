import type { Services } from "../services.js";
import type { CalendarSync } from "./calendarSync.js";
import { scanMail } from "./mailScan.js";
import type { NotificationSink } from "./reminderService.js";

/**
 * Satu putaran pekerjaan latar: sinkron kalender dan email akun yang tersambung, lalu kirim pengingat.
 * `lookaheadMs` dipakai bila putaran jarang (cron): pengingat dikirim sedikit lebih awal, tidak pernah terlambat.
 */
export async function runTick(d: { svc: Services; sync: CalendarSync; sink: NotificationSink }, now: Date, opts: { scan: boolean; lookaheadMs?: number }) {
  if (opts.scan) {
    for (const u of await d.svc.accounts.listLinked()) {
      await d.sync.syncUser(u, now).catch((e) => console.error("sinkron kalender gagal", u, e.message));
      await scanMail(u, now, { mail: d.svc.mail, router: d.svc.router, repo: d.svc.repo, sink: d.sink, settings: (x) => d.svc.settings.get(x) })
        .catch((e) => console.error("pindai email gagal", u, e.message));
    }
  }
  const r = await d.sync.service.tick(new Date(+now + (opts.lookaheadMs ?? 0)));
  if (r.delivered + r.held + r.expired > 0) console.log("tick", r);
  return r;
}
