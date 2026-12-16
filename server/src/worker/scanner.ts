import { decide, urgencyScore, type GateContext, type GateResult } from "../core/interruption.js";
import { buildDigest, type EmailMeta, type Digest } from "../core/digest.js";
import { planReminders, type EventInfo, type QuietHours, type Reminder } from "../core/reminders.js";

/**
 * Pemindai proaktif (FR-PRO-01, 10 sampai 14). Sumber disuntik agar dapat diuji.
 * Pemeriksaan berkala TIDAK berarti agen berbicara: hasil melewati gerbang interupsi.
 */
export interface MailSource { newEmails(userId: string, sinceIso: string | null): Promise<EmailMeta[]> }
export interface CalendarSource { changedEvents(userId: string, syncToken: string | null): Promise<EventInfo[]> }

export interface ScanContext {
  userId: string;
  now: Date;
  sinceIso: string | null;
  syncToken: string | null;
  quiet: QuietHours;
  gate: Omit<GateContext, "urgency">;
}

export interface ScanResult {
  digest: Digest;
  digestGate: GateResult;
  reminders: Reminder[];
}

export class ProactiveScanner {
  constructor(private mail: MailSource, private cal: CalendarSource) {}

  async scanOnce(ctx: ScanContext): Promise<ScanResult> {
    const emails = await this.mail.newEmails(ctx.userId, ctx.sinceIso);
    const digest = buildDigest(emails);
    // urgensi digest: email penting yang masuk menaikkan skor; kode, bukan model
    const urgency = digest.importantTotal > 0
      ? urgencyScore({ hoursToDeadline: 2, impact: 0.6, confidence: 0.9, reminderCount: 0, important: true })
      : 0;
    const digestGate = decide({ ...ctx.gate, urgency });

    const events = await this.cal.changedEvents(ctx.userId, ctx.syncToken);
    const reminders = events.flatMap((e) => planReminders(e, ctx.quiet, ctx.now));
    return { digest, digestGate, reminders };
  }
}
