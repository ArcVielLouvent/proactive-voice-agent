import type { Pool } from "pg";
import type { Reminder, ReminderStatus, Role } from "../core/reminders.js";

/** Penyimpanan pengingat yang tahan restart (NFR-REL-05). Dua implementasi: memori (uji) dan Postgres. */
export interface StoredReminder extends Reminder { id: string; userId: string }

export interface ReminderStore {
  listActive(userId: string, eventId: string): Promise<StoredReminder[]>;
  insert(userId: string, items: Reminder[]): Promise<void>;
  cancel(ids: string[]): Promise<void>;
  /** pengingat yang waktu picunya sudah lewat dan belum dikirim */
  due(now: Date): Promise<StoredReminder[]>;
  setStatus(id: string, status: ReminderStatus | "SENT"): Promise<void>;
  /** pengingat yang ditahan sejak `since`, untuk disebut di Daily Briefing (FR-PRO-06) */
  listHeld(userId: string, since: Date): Promise<StoredReminder[]>;
}

const ACTIVE: ReminderStatus[] = ["SCHEDULED", "SHIFTED"];
const label = (lead: number) => `T-${lead}m`;
const lead = (l: string) => Number(l.replace(/^T-/, "").replace(/m$/, ""));

export class InMemoryReminderStore implements ReminderStore {
  private rows: (StoredReminder & { sent?: boolean; state: string })[] = [];
  private n = 0;
  async listActive(userId: string, eventId: string) {
    return this.rows.filter((r) => r.userId === userId && r.eventId === eventId && ACTIVE.includes(r.state as ReminderStatus));
  }
  async insert(userId: string, items: Reminder[]) {
    for (const r of items) this.rows.push({ ...r, id: `rem-${++this.n}`, userId, state: r.status });
  }
  async cancel(ids: string[]) { for (const r of this.rows) if (ids.includes(r.id)) r.state = "CANCELLED"; }
  async listHeld(userId: string, since: Date) { return this.rows.filter((r) => r.userId === userId && r.state === "HELD" && r.fireAt >= since); }
  async due(now: Date) { return this.rows.filter((r) => ACTIVE.includes(r.state as ReminderStatus) && r.fireAt <= now); }
  async setStatus(id: string, status: ReminderStatus | "SENT") { const r = this.rows.find((x) => x.id === id); if (r) r.state = status; }
}

export class PgReminderStore implements ReminderStore {
  constructor(private pool: Pool) {}
  private map = (r: Record<string, unknown>): StoredReminder => ({
    id: String(r.id), userId: String(r.user_id), eventId: String(r.source_id), role: r.role as Role,
    leadMinutes: lead(String(r.lead_label)), fireAt: new Date(String(r.fire_at)), status: r.status as ReminderStatus,
  });
  async listActive(userId: string, eventId: string) {
    const r = await this.pool.query(`SELECT * FROM reminders WHERE user_id=$1 AND source_type='calendar_event' AND source_id=$2 AND status = ANY($3)`, [userId, eventId, ACTIVE]);
    return r.rows.map(this.map);
  }
  async insert(userId: string, items: Reminder[]) {
    for (const x of items) {
      await this.pool.query(
        `INSERT INTO reminders (user_id, source_type, source_id, role, lead_label, fire_at, status)
         VALUES ($1,'calendar_event',$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,
        [userId, x.eventId, x.role, label(x.leadMinutes), x.fireAt, x.status]);
    }
  }
  async cancel(ids: string[]) { if (ids.length) await this.pool.query(`UPDATE reminders SET status='CANCELLED' WHERE id = ANY($1::uuid[])`, [ids]); }
  async listHeld(userId: string, since: Date) {
    const r = await this.pool.query(`SELECT * FROM reminders WHERE user_id::text=$1 AND status='HELD' AND fire_at >= $2 ORDER BY fire_at`, [userId, since]);
    return r.rows.map(this.map);
  }
  async due(now: Date) {
    const r = await this.pool.query(`SELECT * FROM reminders WHERE status = ANY($1) AND fire_at <= $2 ORDER BY fire_at`, [ACTIVE, now]);
    return r.rows.map(this.map);
  }
  async setStatus(id: string, status: ReminderStatus | "SENT") { await this.pool.query(`UPDATE reminders SET status=$2 WHERE id=$1`, [id, status]); }
}
