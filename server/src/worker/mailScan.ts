import { captureFromMaskedText } from "../core/capture.js";
import type { MailGateway } from "../core/mail.js";
import { mask } from "../core/privacy.js";
import type { ModelRouter } from "../core/router.js";
import type { UserSettings } from "../core/settings.js";
import { TZ_OFFSET } from "../core/time.js";
import type { CommitmentRepo } from "../db/repo.js";
import type { NotificationSink } from "./reminderService.js";

/**
 * Pemicu email (FR-PRO-09, FR-MAIL-01, 02): email baru disamarkan, diekstrak, dan menjadi usulan komitmen.
 * Tidak ada tugas atau balasan tanpa persetujuan. Hanya pengirim, subjek, dan cuplikan yang dibaca.
 */
export interface MailScanDeps {
  mail: MailGateway;
  router: ModelRouter;
  repo: CommitmentRepo;
  sink: NotificationSink;
  settings: (userId: string) => Promise<UserSettings>;
}

export async function scanMail(userId: string, now: Date, d: MailScanDeps, max = 10): Promise<{ read: number; proposed: number; failed: number }> {
  const out = { read: 0, proposed: 0, failed: 0 };
  const recent = (await d.mail.listRecent(userId)).sort((a, b) => +b.receivedAt - +a.receivedAt);
  for (const m of recent) {
    if (out.read >= max) break; // hemat kuota model gratis; sisanya pada pemindaian berikutnya
    if (await d.repo.hasSource(userId, "email", m.id)) continue;
    out.read++;
    try {
      const maskedText = mask(`${m.senderName}: ${m.subject ?? ""}. ${m.snippet}`).masked;
      const r = await captureFromMaskedText(d.router, d.repo, { userId, maskedText, kind: "email", externalRef: m.id, now });
      out.proposed += r.created.length;
    } catch {
      out.failed++; // tidak disimpan, jadi dicoba lagi nanti
    }
  }
  if (out.proposed) {
    const s = await d.settings(userId);
    const local = (((Math.floor(now.getTime() / 60_000) + TZ_OFFSET[s.timezone]) % 1440) + 1440) % 1440;
    // jam tenang: usulan tetap ada di aplikasi, hanya tidak dibunyikan
    if (local >= 6 * 60 && local < 22 * 60) {
      await d.sink.send(userId, { channel: "notification", title: "Usulan komitmen baru", body: `${out.proposed} usulan dari email menunggu persetujuan Anda.` });
    }
  }
  return out;
}
