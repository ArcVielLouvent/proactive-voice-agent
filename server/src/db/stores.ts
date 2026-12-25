import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { AuditChain, type AuditEntry } from "../core/audit.js";
import type { PendingAction, RiskTier, Status } from "../core/policy.js";
import { DEFAULT_SETTINGS, type UserSettings } from "../core/settings.js";
import { isTimeZone } from "../core/time.js";

/** Penyimpanan aksi tertunda, audit, saklar, akun Google, dan perangkat. Memori untuk uji/demo, Postgres untuk nyata. */
export interface StoredAction extends PendingAction { userId: string; tool: string; sealed: string }

export interface ActionStore {
  insert(a: StoredAction): Promise<void>;
  get(userId: string, id: string): Promise<StoredAction | null>;
  /** bandingkan-lalu-ubah: gagal bila status sudah berubah oleh permintaan lain */
  transition(userId: string, next: PendingAction, from: Status): Promise<boolean>;
  /** APPROVED -> EXECUTING; "duplicate" bila kunci yang sama sudah pernah dieksekusi */
  claim(userId: string, id: string): Promise<"ok" | "duplicate" | "not-approved">;
  finish(userId: string, id: string, status: "EXECUTED" | "FAILED"): Promise<void>;
}

export class MemoryActionStore implements ActionStore {
  private rows = new Map<string, StoredAction>();
  private mine(userId: string, id: string) {
    const r = this.rows.get(id);
    return r && r.userId === userId ? r : null;
  }
  async insert(a: StoredAction) { this.rows.set(a.id, { ...a }); }
  async get(userId: string, id: string) { const r = this.mine(userId, id); return r ? { ...r } : null; }
  async transition(userId: string, next: PendingAction, from: Status) {
    const r = this.mine(userId, next.id);
    if (!r || r.status !== from) return false;
    Object.assign(r, { status: next.status, expiresAt: next.expiresAt });
    return true;
  }
  async claim(userId: string, id: string) {
    const r = this.mine(userId, id);
    if (!r || r.status !== "APPROVED") return "not-approved" as const;
    for (const o of this.rows.values()) {
      if (o.id !== id && o.userId === userId && o.idempotencyKey === r.idempotencyKey && (o.status === "EXECUTING" || o.status === "EXECUTED")) return "duplicate" as const;
    }
    r.status = "EXECUTING";
    return "ok" as const;
  }
  async finish(userId: string, id: string, status: "EXECUTED" | "FAILED") { const r = this.mine(userId, id); if (r) r.status = status; }
}

export class PgActionStore implements ActionStore {
  constructor(private pool: Pool) {}
  async insert(a: StoredAction) {
    await this.pool.query(
      `INSERT INTO pending_actions (id, user_id, tool, payload, risk_tier, status, idempotency_key, expires_at, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [a.id, a.userId, a.tool, JSON.stringify({ sealed: a.sealed, kind: a.kind }), a.tier, a.status, a.idempotencyKey, new Date(a.expiresAt), new Date(a.createdAt)]);
  }
  async get(userId: string, id: string) {
    const r = (await this.pool.query(`SELECT * FROM pending_actions WHERE id::text=$1 AND user_id::text=$2`, [id, userId])).rows[0];
    if (!r) return null;
    return {
      id: String(r.id), userId, tool: String(r.tool), sealed: String(r.payload.sealed), kind: String(r.payload.kind), readback: "",
      tier: r.risk_tier as RiskTier, status: r.status as Status, idempotencyKey: String(r.idempotency_key),
      createdAt: new Date(r.created_at).getTime(), expiresAt: new Date(r.expires_at).getTime(),
    };
  }
  async transition(userId: string, next: PendingAction, from: Status) {
    const r = await this.pool.query(`UPDATE pending_actions SET status=$4, expires_at=$5 WHERE id::text=$1 AND user_id::text=$2 AND status=$3`,
      [next.id, userId, from, next.status, new Date(next.expiresAt)]);
    return (r.rowCount ?? 0) > 0;
  }
  async claim(userId: string, id: string) {
    try {
      const r = await this.pool.query(`UPDATE pending_actions SET status='EXECUTING' WHERE id::text=$1 AND user_id::text=$2 AND status='APPROVED'`, [id, userId]);
      return (r.rowCount ?? 0) > 0 ? ("ok" as const) : ("not-approved" as const);
    } catch (e) {
      if ((e as { code?: string }).code === "23505") return "duplicate" as const;
      throw e;
    }
  }
  async finish(userId: string, id: string, status: "EXECUTED" | "FAILED") {
    await this.pool.query(`UPDATE pending_actions SET status=$3 WHERE id::text=$1 AND user_id::text=$2`, [id, userId, status]);
  }
}

// ------------------------------------------------------------- audit
export interface AuditSink {
  append(userId: string, event: string, detail: string, at: number, actionId?: string): Promise<void>;
}
export interface AuditStore extends AuditSink {
  verify(userId: string): Promise<{ ok: boolean; brokenAt?: number; entries: number }>;
}

export const chainSink = (chain: AuditChain): AuditSink => ({ async append(_u, event, detail, at) { chain.append(event, detail, at); } });

export class MemoryAuditStore implements AuditStore {
  private chains = new Map<string, AuditChain>();
  private chain(u: string) {
    let c = this.chains.get(u);
    if (!c) this.chains.set(u, (c = new AuditChain()));
    return c;
  }
  async append(userId: string, event: string, detail: string, at: number) { this.chain(userId).append(event, detail, at); }
  async verify(userId: string) { const c = this.chain(userId); return { ...c.verify(), entries: c.entries.length }; }
}

export class PgAuditStore implements AuditStore {
  constructor(private pool: Pool) {}
  async append(userId: string, event: string, detail: string, at: number, actionId?: string) {
    const c = await this.pool.connect();
    try {
      await c.query("BEGIN");
      await c.query("SELECT pg_advisory_xact_lock(hashtext($1))", [userId]); // satu penulis rantai per pengguna
      const last = (await c.query(`SELECT seq, event, detail, created_at, prev_hash, hash FROM audit_logs WHERE user_id=$1 ORDER BY seq DESC LIMIT 1`, [userId])).rows[0];
      const prev = last ? String(last.hash) : "0".repeat(64);
      const seq = last ? Number(last.seq) + 1 : 1;
      const hash = AuditChain.hashOf(prev, seq, event, detail, at);
      await c.query(`INSERT INTO audit_logs (user_id, pending_action_id, event, detail, prev_hash, hash, created_at, seq) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [userId, actionId ?? null, event, JSON.stringify(detail), prev, hash, new Date(at), seq]);
      await c.query("COMMIT");
    } catch (err) {
      await c.query("ROLLBACK");
      throw err;
    } finally {
      c.release();
    }
  }
  async verify(userId: string) {
    const rows = (await this.pool.query(`SELECT seq, event, detail, created_at, prev_hash, hash FROM audit_logs WHERE user_id=$1 ORDER BY seq`, [userId])).rows;
    return { ...new AuditChain().verify(rows.map(toEntry)), entries: rows.length };
  }
}
const toEntry = (r: Record<string, unknown>): AuditEntry => ({
  seq: Number(r.seq), event: String(r.event), detail: String(r.detail), at: new Date(r.created_at as string).getTime(),
  prevHash: String(r.prev_hash), hash: String(r.hash),
});

// ------------------------------------------------------------- saklar pengguna
export interface SettingsStore {
  get(userId: string): Promise<UserSettings>;
  update(userId: string, patch: Partial<UserSettings>): Promise<UserSettings>;
}
export class MemorySettingsStore implements SettingsStore {
  private m = new Map<string, UserSettings>();
  async get(userId: string) { return this.m.get(userId) ?? DEFAULT_SETTINGS; }
  async update(userId: string, patch: Partial<UserSettings>) {
    const next = { ...(await this.get(userId)), ...patch };
    this.m.set(userId, next);
    return next;
  }
}
export class PgSettingsStore implements SettingsStore {
  constructor(private pool: Pool) {}
  async get(userId: string): Promise<UserSettings> {
    const r = (await this.pool.query(`SELECT * FROM preferences WHERE user_id::text=$1`, [userId])).rows[0];
    if (!r) return DEFAULT_SETTINGS;
    return {
      voiceEnabled: r.voice_enabled, replyDraftingEnabled: r.reply_drafting_enabled,
      timezone: isTimeZone(r.timezone) ? r.timezone : DEFAULT_SETTINGS.timezone, dayStartMin: r.day_start_min, dayEndMin: r.day_end_min,
    };
  }
  async update(userId: string, patch: Partial<UserSettings>) {
    const n = { ...(await this.get(userId)), ...patch };
    await this.pool.query(
      `INSERT INTO preferences (user_id, voice_enabled, reply_drafting_enabled, timezone, day_start_min, day_end_min) VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (user_id) DO UPDATE SET voice_enabled=$2, reply_drafting_enabled=$3, timezone=$4, day_start_min=$5, day_end_min=$6`,
      [userId, n.voiceEnabled, n.replyDraftingEnabled, n.timezone, n.dayStartMin, n.dayEndMin]);
    return n;
  }
}

// ------------------------------------------------------------- akun Google dan perangkat
export interface GoogleAccount { userId: string; googleSub: string; refreshTokenEnc: string; scopes: string }
export interface AccountStore {
  /** membuat atau menemukan pengguna untuk identitas Google */
  upsertUser(identity: { sub: string; email?: string; name?: string }): Promise<string>;
  saveTokens(a: GoogleAccount): Promise<void>;
  get(userId: string): Promise<GoogleAccount | null>;
  /** pengguna nyata (pernah masuk dengan Google), tersambung atau tidak */
  isGoogleUser(userId: string): Promise<boolean>;
  unlink(userId: string): Promise<void>;
  listLinked(): Promise<string[]>;
  addDevice(userId: string, fcmToken: string): Promise<void>;
  devices(userId: string): Promise<string[]>;
}
export class MemoryAccountStore implements AccountStore {
  private users = new Map<string, string>();
  private accounts = new Map<string, GoogleAccount>();
  private tokens = new Map<string, string>(); // fcm -> user
  async upsertUser(i: { sub: string }) {
    let id = this.users.get(i.sub);
    if (!id) this.users.set(i.sub, (id = randomUUID()));
    return id;
  }
  async saveTokens(a: GoogleAccount) { this.accounts.set(a.userId, a); }
  async get(userId: string) { return this.accounts.get(userId) ?? null; }
  async isGoogleUser(userId: string) { return [...this.users.values()].includes(userId); }
  async unlink(userId: string) { this.accounts.delete(userId); }
  async listLinked() { return [...this.accounts.keys()]; }
  async addDevice(userId: string, t: string) { this.tokens.set(t, userId); }
  async devices(userId: string) { return [...this.tokens].filter(([, u]) => u === userId).map(([t]) => t); }
}
export class PgAccountStore implements AccountStore {
  constructor(private pool: Pool) {}
  async upsertUser(i: { sub: string; email?: string; name?: string }) {
    const c = await this.pool.connect();
    try {
      await c.query("BEGIN");
      await c.query("SELECT pg_advisory_xact_lock(hashtext($1))", [i.sub]);
      const ex = (await c.query(`SELECT user_id FROM google_accounts WHERE google_sub=$1`, [i.sub])).rows[0];
      let id = ex ? String(ex.user_id) : "";
      if (!id) {
        id = String((await c.query(`INSERT INTO users (email, display_name) VALUES ($1,$2) RETURNING id`, [i.email ?? null, i.name ?? null])).rows[0].id);
        await c.query(`INSERT INTO google_accounts (user_id, google_sub, status) VALUES ($1,$2,'UNLINKED')`, [id, i.sub]);
      }
      await c.query("COMMIT");
      return id;
    } catch (e) {
      await c.query("ROLLBACK");
      throw e;
    } finally {
      c.release();
    }
  }
  async saveTokens(a: GoogleAccount) {
    await this.pool.query(`UPDATE google_accounts SET refresh_token_enc=$2, scopes=$3, status='LINKED' WHERE user_id=$1`,
      [a.userId, Buffer.from(a.refreshTokenEnc, "base64"), a.scopes]);
  }
  async get(userId: string) {
    const r = (await this.pool.query(`SELECT * FROM google_accounts WHERE user_id::text=$1 AND status='LINKED'`, [userId])).rows[0];
    return r ? { userId, googleSub: String(r.google_sub), refreshTokenEnc: (r.refresh_token_enc as Buffer).toString("base64"), scopes: String(r.scopes ?? "") } : null;
  }
  async isGoogleUser(userId: string) {
    return (await this.pool.query(`SELECT 1 FROM google_accounts WHERE user_id::text=$1`, [userId])).rows.length > 0;
  }
  async unlink(userId: string) {
    await this.pool.query(`UPDATE google_accounts SET status='UNLINKED', refresh_token_enc=NULL, scopes=NULL WHERE user_id::text=$1`, [userId]);
  }
  async listLinked() {
    return (await this.pool.query(`SELECT user_id FROM google_accounts WHERE status='LINKED'`)).rows.map((r) => String(r.user_id));
  }
  async addDevice(userId: string, t: string) {
    await this.pool.query(`INSERT INTO devices (user_id, fcm_token, platform, last_seen) VALUES ($1,$2,'android',now())
      ON CONFLICT (fcm_token) DO UPDATE SET user_id=$1, last_seen=now()`, [userId, t]);
  }
  async devices(userId: string) {
    return (await this.pool.query(`SELECT fcm_token FROM devices WHERE user_id::text=$1`, [userId])).rows.map((r) => String(r.fcm_token));
  }
}
