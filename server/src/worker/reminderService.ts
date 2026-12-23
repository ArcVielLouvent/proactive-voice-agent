import { decide, urgencyScore, type Channel, type GateContext } from "../core/interruption.js";
import { planReminders, reconcile, type EventInfo, type QuietHours } from "../core/reminders.js";
import type { ReminderStore, StoredReminder } from "./reminderStore.js";

/**
 * Pengingat meeting (UC-10, UC-11; FR-PRO-11 sampai 14). Menjadwalkan dari event, menjadwalkan ulang saat
 * event berubah, dan mengirim melalui gerbang interupsi. Pemeriksaan berkala tidak berarti bicara (FR-PRO-10).
 */
export interface EventMeta {
  title: string;
  start: Date;
  isHost: boolean;
  hasDescription: boolean;
  hasDocs: boolean;
  attendeeCount: number;
  hasPrepTask: boolean;
}

export interface EventMetaProvider { get(userId: string, eventId: string): Promise<EventMeta | null> }
export interface Notification { channel: Channel; title: string; body: string }
export interface NotificationSink { send(userId: string, n: Notification): Promise<void> }
export interface UserContext { quiet: QuietHours; gate: () => Omit<GateContext, "urgency"> }

const hhmm = (d: Date, tz: number) => {
  const m = ((Math.floor(d.getTime() / 60000) + tz) % 1440 + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}.${String(m % 60).padStart(2, "0")}`;
};

/** Teks pengingat dengan alasan (FR-PRO-05) dan, untuk host, pemeriksaan kesiapan (FR-PRO-12). */
export function buildReminderText(meta: EventMeta, r: Pick<StoredReminder, "role" | "leadMinutes">, tz: number): { title: string; body: string } {
  const when = `pukul ${hhmm(meta.start, tz)}`;
  const lead = r.leadMinutes >= 60 ? `${r.leadMinutes / 60} jam` : `${r.leadMinutes} menit`;
  const title = `${meta.title} dimulai ${lead} lagi`;
  if (r.role !== "host") return { title, body: `Rapat "${meta.title}" ${when}. Saya mengingatkan karena Anda peserta.` };
  const missing: string[] = [];
  if (!meta.hasDescription) missing.push("agenda");
  if (!meta.hasDocs) missing.push("dokumen terkait");
  if (!meta.hasPrepTask) missing.push("tugas persiapan");
  if (meta.attendeeCount === 0) missing.push("daftar peserta");
  const prep = missing.length ? ` Yang belum ada: ${missing.join(", ")}. Mau saya bantu menyiapkannya?` : " Kesiapan tampak lengkap.";
  return { title, body: `Rapat "${meta.title}" ${when}. Saya mengingatkan karena Anda penyelenggara.${prep}` };
}

export class ReminderService {
  constructor(private d: { store: ReminderStore; meta: EventMetaProvider; sink: NotificationSink; users: (userId: string) => UserContext; tz?: number }) {}

  /** Sinkronkan pengingat sebuah event (dipanggil setelah pemeriksaan kalender). */
  async syncEvent(userId: string, e: EventInfo, now: Date): Promise<{ created: number; cancelled: number }> {
    const ctx = this.d.users(userId);
    const planned = planReminders(e, ctx.quiet, now);
    const existing = await this.d.store.listActive(userId, e.id);
    const diff = reconcile(existing, planned);
    const cancelIds = diff.cancel.map((x) => (x as StoredReminder).id);
    await this.d.store.cancel(cancelIds);
    await this.d.store.insert(userId, diff.create);
    return { created: diff.create.length, cancelled: cancelIds.length };
  }

  /** Dijalankan berkala (mis. tiap 30 detik). Aman dipanggil berulang: hanya yang jatuh tempo dan belum terkirim. */
  async tick(now: Date): Promise<{ delivered: number; deferred: number; held: number; expired: number }> {
    const out = { delivered: 0, deferred: 0, held: 0, expired: 0 };
    for (const r of await this.d.store.due(now)) {
      let meta: EventMeta | null;
      try { meta = await this.d.meta.get(r.userId, r.eventId); } catch { out.deferred++; continue; }
      if (!meta || meta.start <= now) { await this.d.store.setStatus(r.id, "CANCELLED"); out.expired++; continue; } // event berubah atau sudah mulai
      const ctx = this.d.users(r.userId);
      const g = ctx.gate();
      const urgency = urgencyScore({ hoursToDeadline: (meta.start.getTime() - now.getTime()) / 3_600_000, impact: r.role === "host" ? 0.8 : 0.6, confidence: 1, reminderCount: 0 });
      const res = decide({ ...g, urgency: Math.max(urgency, 0.45) }); // pengingat meeting selalu di atas ambang minimum
      if (res.action === "DEFER") { out.deferred++; continue; } // coba lagi pada tick berikutnya selama event belum mulai
      if (res.action === "HOLD_TO_BRIEFING") { await this.d.store.setStatus(r.id, "HELD"); out.held++; continue; }
      const text = buildReminderText(meta, r, this.d.tz ?? 420);
      try {
        await this.d.sink.send(r.userId, { channel: res.channel, ...text });
      } catch (e) {
        // tetap terjadwal dan dicoba lagi; satu kegagalan tidak menghentikan pengingat lain
        console.error("kirim pengingat gagal", r.id, e instanceof Error ? e.message : e);
        out.deferred++;
        continue;
      }
      await this.d.store.setStatus(r.id, "SENT");
      out.delivered++;
    }
    return out;
  }
}

export class FakeSink implements NotificationSink {
  readonly sent: { userId: string; n: Notification }[] = [];
  async send(userId: string, n: Notification) { this.sent.push({ userId, n }); }
}
