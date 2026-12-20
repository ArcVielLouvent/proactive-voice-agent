import { ProactiveScanner, type CalendarSource, type MailSource, type ScanContext } from "./scanner.js";
import type { NotificationSink } from "./reminderService.js";
import type { Digest } from "../core/digest.js";

/**
 * Digest email terjadwal (UC-40, FR-MAIL-05 sampai 07): hanya jumlah dan pengirim, bukan isi.
 * Hasil pemeriksaan melewati gerbang interupsi; yang ditahan masuk antrean Daily Briefing.
 */
export interface BriefingQueue { push(userId: string, digest: Digest): Promise<void>; drain(userId: string): Promise<Digest[]> }

export class InMemoryBriefingQueue implements BriefingQueue {
  private q = new Map<string, Digest[]>();
  async push(userId: string, d: Digest) { this.q.set(userId, [...(this.q.get(userId) ?? []), d]); }
  async drain(userId: string) { const x = this.q.get(userId) ?? []; this.q.delete(userId); return x; }
}

const noCalendar: CalendarSource = { changedEvents: async () => [] };

export class DigestJob {
  private scanner: ProactiveScanner;
  constructor(private d: { mail: MailSource; sink: NotificationSink; briefing: BriefingQueue }) {
    this.scanner = new ProactiveScanner(d.mail, noCalendar);
  }

  async run(ctx: ScanContext): Promise<"DELIVERED" | "HELD" | "DEFERRED" | "NONE"> {
    const r = await this.scanner.scanOnce(ctx);
    if (r.digest.total === 0) return "NONE";
    const g = r.digestGate;
    if (g.action === "DELIVER" || g.action === "PASSIVE_ONLY") {
      await this.d.sink.send(ctx.userId, { channel: g.channel, title: `${r.digest.total} email baru`, body: r.digest.spoken });
      return "DELIVERED";
    }
    if (g.action === "DEFER") return "DEFERRED"; // dicoba lagi pada pemeriksaan berikutnya
    await this.d.briefing.push(ctx.userId, r.digest); // tahan ke Daily Briefing
    return "HELD";
  }
}
