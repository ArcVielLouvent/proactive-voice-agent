import type { SourceMessage } from "./recipient.js";

/** Gateway email di balik antarmuka: Gmail API nyata menyusul; Fake dipakai untuk uji dan mode demo. */
export interface OutgoingMail {
  to: string[]; cc: string[]; bcc: string[];
  subject: string; body: string; inReplyToId: string;
}

export interface MailSummary extends SourceMessage {
  important: boolean;
  receivedAt: Date;
}

export interface MailGateway {
  /** email masuk terbaru, untuk digest dan untuk mencari pesan asal dari nama pengirim */
  listRecent(userId: string): Promise<MailSummary[]>;
  /** isi lengkap, hanya diambil saat pengguna meminta dibacakan atau dibalas (FR-MAIL-06) */
  getBody(userId: string, messageId: string): Promise<string | null>;
  getMessage(userId: string, messageId: string): Promise<SourceMessage | null>;
  send(userId: string, mail: OutgoingMail): Promise<{ id: string }>;
}

export class FakeMailGateway implements MailGateway {
  readonly sent: (OutgoingMail & { userId: string; id: string })[] = [];
  failNext = false;
  private owned = new Map<string, Map<string, SourceMessage>>();
  /** pesan tanpa pemilik dipakai uji; pesan demo selalu diikat ke pengguna demo */
  constructor(private messages: Record<string, SourceMessage> = {}) {}
  add(m: SourceMessage, userId?: string) {
    if (!userId) { this.messages[m.id] = m; return; }
    this.owned.set(userId, (this.owned.get(userId) ?? new Map()).set(m.id, m));
  }
  async getBody(userId: string, id: string) { return (await this.getMessage(userId, id))?.snippet ?? null; }
  async getMessage(userId: string, id: string) { return this.owned.get(userId)?.get(id) ?? this.messages[id] ?? null; }
  async listRecent(userId: string): Promise<MailSummary[]> {
    return [...Object.values(this.messages), ...(this.owned.get(userId)?.values() ?? [])]
      .filter((m) => m.channel === "gmail")
      .map((m) => ({ ...m, important: false, receivedAt: new Date() }));
  }
  async send(userId: string, mail: OutgoingMail) {
    if (this.failNext) { this.failNext = false; throw new Error("pengiriman ditolak penyedia"); }
    const id = `sent-${this.sent.length + 1}`;
    this.sent.push({ ...mail, userId, id });
    return { id };
  }
}
