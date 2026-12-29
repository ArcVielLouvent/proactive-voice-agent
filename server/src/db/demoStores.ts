import type { Pool } from "pg";
import type { CalEvent, CalendarGateway, NewEvent } from "../core/calendar.js";
import type { MailGateway, MailSummary, OutgoingMail } from "../core/mail.js";
import type { SourceMessage } from "../core/recipient.js";

/** Email dan kalender SINTETIS milik akun demo di Postgres, agar tidak hilang antar proses (Workers). */
export class PgDemoMail implements MailGateway {
  readonly sent: OutgoingMail[] = [];
  constructor(private pool: Pool) {}
  async add(m: SourceMessage, userId?: string) {
    if (!userId) throw new Error("data demo harus punya pemilik");
    await this.pool.query(
      `INSERT INTO demo_mail (user_id, id, payload) VALUES ($1,$2,$3) ON CONFLICT (user_id, id) DO UPDATE SET payload=$3, created_at=now()`,
      [userId, m.id, JSON.stringify(m)]);
  }
  async getMessage(userId: string, id: string) {
    const r = await this.pool.query(`SELECT payload FROM demo_mail WHERE user_id::text=$1 AND id=$2`, [userId, id]);
    return (r.rows[0]?.payload as SourceMessage | undefined) ?? null;
  }
  async listRecent(userId: string): Promise<MailSummary[]> {
    const r = await this.pool.query(`SELECT payload, created_at FROM demo_mail WHERE user_id::text=$1`, [userId]);
    return r.rows.map((x) => ({ ...(x.payload as SourceMessage), important: false, receivedAt: new Date(x.created_at) }))
      .filter((m) => m.channel === "gmail");
  }
  async getBody(userId: string, id: string) { return (await this.getMessage(userId, id))?.snippet ?? null; }
  /** akun demo tidak mengirim apa pun ke luar */
  async send(_userId: string, mail: OutgoingMail) {
    this.sent.push(mail);
    return { id: `sent-${this.sent.length}` };
  }
}

export class PgDemoCalendar implements CalendarGateway {
  constructor(private pool: Pool) {}
  async add(userId: string, e: CalEvent) {
    await this.pool.query(
      `INSERT INTO demo_events (user_id, id, payload) VALUES ($1,$2,$3) ON CONFLICT (user_id, id) DO UPDATE SET payload=$3`,
      [userId, e.id, JSON.stringify(e)]);
  }
  async listEvents(userId: string, from: Date, to: Date): Promise<CalEvent[]> {
    const r = await this.pool.query(`SELECT payload FROM demo_events WHERE user_id::text=$1`, [userId]);
    return r.rows
      .map((x) => ({ ...(x.payload as CalEvent), start: new Date(x.payload.start), end: new Date(x.payload.end) }))
      .filter((e) => e.end > from && e.start < to)
      .sort((a, b) => +a.start - +b.start);
  }
  async createEvent(userId: string, e: NewEvent) {
    const id = `evt-${crypto.randomUUID()}`;
    await this.add(userId, { id, title: e.title, start: e.start, end: e.end, isHost: true, attendeeCount: e.attendees?.length ?? 0, hasConference: false, hasDescription: false, hasDocs: false, busy: true });
    return { id };
  }
  async updateEvent(userId: string, id: string, when: { start: Date; end: Date }) {
    const r = await this.pool.query(`UPDATE demo_events SET payload = payload || $3::jsonb WHERE user_id::text=$1 AND id=$2`,
      [userId, id, JSON.stringify(when)]);
    if (!r.rowCount) throw new Error("acara tidak ditemukan");
  }
  async deleteEvent(userId: string, id: string) {
    const r = await this.pool.query(`DELETE FROM demo_events WHERE user_id::text=$1 AND id=$2`, [userId, id]);
    if (!r.rowCount) throw new Error("acara tidak ditemukan");
  }
}
