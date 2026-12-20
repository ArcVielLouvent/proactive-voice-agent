import type { SourceMessage } from "./recipient.js";

/** Gateway email di balik antarmuka: Gmail API nyata menyusul; Fake dipakai untuk uji dan mode demo. */
export interface OutgoingMail {
  to: string[]; cc: string[]; bcc: string[];
  subject: string; body: string; inReplyToId: string;
}

export interface MailGateway {
  getMessage(userId: string, messageId: string): Promise<SourceMessage | null>;
  send(userId: string, mail: OutgoingMail): Promise<{ id: string }>;
}

export class FakeMailGateway implements MailGateway {
  readonly sent: (OutgoingMail & { userId: string; id: string })[] = [];
  failNext = false;
  constructor(private messages: Record<string, SourceMessage> = {}) {}
  add(m: SourceMessage) { this.messages[m.id] = m; }
  async getMessage(_userId: string, id: string) { return this.messages[id] ?? null; }
  async send(userId: string, mail: OutgoingMail) {
    if (this.failNext) { this.failNext = false; throw new Error("pengiriman ditolak penyedia"); }
    const id = `sent-${this.sent.length + 1}`;
    this.sent.push({ ...mail, userId, id });
    return { id };
  }
}
