import type { Pool } from "pg";

/** Penyimpanan komitmen (Buku Komitmen, FR-LED, FR-CAP). Hanya teks TERSAMAR yang disimpan. */
export type Direction = "saya" | "mereka";
export type CommitmentStatus = "PROPOSED" | "ACTIVE" | "REJECTED" | "DONE";

export interface NewCommitment {
  title: string;
  direction: Direction;
  counterpartAlias?: string;
  dueAt?: Date;
  estMinutes?: number;
  confidence: number;
  context?: string;
}

export interface Commitment {
  id: string;
  userId: string;
  sourceId: string;
  direction: Direction;
  title: string;
  counterpartAlias?: string;
  dueAt?: Date;
  estMinutes?: number;
  status: CommitmentStatus;
  confidence: number;
  context?: string;
}

export interface TaskRow { id: string; commitmentId: string; title: string; dueAt?: Date; estMinutes?: number; status: string }
export interface OpenTask { id: string; title: string; dueAt?: Date; estMinutes?: number; priority: number; context?: string }
export interface NewTask { title: string; dueAt?: Date; estMinutes?: number; priority?: number; context?: string }

export interface SourceInput { kind: string; externalRef: string; maskedText: string }

export interface CommitmentRepo {
  /** Membuat pengguna demo (data sintetis) dan mengembalikan id-nya; di Postgres berupa baris users bertipe uuid. */
  createDemoUser(profile: string): Promise<string>;
  /** Menyimpan sumber lalu komitmen berstatus PROPOSED; mengembalikan yang baru (duplikat diabaikan). */
  saveCaptured(userId: string, source: SourceInput, items: NewCommitment[]): Promise<{ sourceId: string; created: Commitment[]; duplicates: number }>;
  /** sudah pernah diproses? dipakai agar model tidak dipanggil ulang untuk sumber yang sama */
  hasSource(userId: string, kind: string, externalRef: string): Promise<boolean>;
  list(userId: string, opts?: { direction?: Direction; status?: CommitmentStatus }): Promise<Commitment[]>;
  /** Setuju: komitmen menjadi ACTIVE dan tugas dibuat (FR-CAP-03). Tolak: REJECTED. */
  decide(userId: string, commitmentId: string, decision: "approve" | "reject"): Promise<{ commitment: Commitment; task?: TaskRow } | null>;
  /** Tugas yang harus dikerjakan pengguna sendiri (janji pihak lain tidak membebani kapasitas). */
  listOpenTasks(userId: string): Promise<OpenTask[]>;
  createTask(userId: string, t: NewTask): Promise<OpenTask>;
  completeTask(userId: string, taskId: string): Promise<boolean>;
  deleteUser(userId: string): Promise<void>;
}

// ---------------------------------------------------------------- memori (uji dan mode demo)
export class InMemoryRepo implements CommitmentRepo {
  private seq = 0;
  private sources = new Map<string, string>(); // user|kind|ref -> sourceId
  private commitments: Commitment[] = [];
  readonly tasks: TaskRow[] = [];
  private id = (p: string) => `${p}-${++this.seq}`;

  async createDemoUser(profile: string) { return `demo-${profile}-${++this.seq}`; }

  async saveCaptured(userId: string, source: SourceInput, items: NewCommitment[]) {
    const key = `${userId}|${source.kind}|${source.externalRef}`;
    let sourceId = this.sources.get(key);
    if (!sourceId) { sourceId = this.id("src"); this.sources.set(key, sourceId); }
    const created: Commitment[] = [];
    let duplicates = 0;
    for (const it of items) {
      if (this.commitments.some((c) => c.userId === userId && c.sourceId === sourceId && c.title === it.title)) { duplicates++; continue; }
      const c: Commitment = { id: this.id("cmt"), userId, sourceId, direction: it.direction, title: it.title, status: "PROPOSED", confidence: it.confidence,
        ...(it.counterpartAlias ? { counterpartAlias: it.counterpartAlias } : {}), ...(it.dueAt ? { dueAt: it.dueAt } : {}),
        ...(it.estMinutes ? { estMinutes: it.estMinutes } : {}), ...(it.context ? { context: it.context } : {}) };
      this.commitments.push(c); created.push(c);
    }
    return { sourceId, created, duplicates };
  }
  async hasSource(userId: string, kind: string, externalRef: string) { return this.sources.has(`${userId}|${kind}|${externalRef}`); }
  async list(userId: string, opts: { direction?: Direction; status?: CommitmentStatus } = {}) {
    return this.commitments.filter((c) => c.userId === userId && (!opts.direction || c.direction === opts.direction) && (!opts.status || c.status === opts.status));
  }
  async decide(userId: string, commitmentId: string, decision: "approve" | "reject") {
    const c = this.commitments.find((x) => x.id === commitmentId && x.userId === userId);
    if (!c || c.status !== "PROPOSED") return null;
    if (decision === "reject") { c.status = "REJECTED"; return { commitment: c }; }
    c.status = "ACTIVE";
    const task: TaskRow = { id: this.id("tsk"), commitmentId: c.id, title: c.title, status: "OPEN",
      ...(c.dueAt ? { dueAt: c.dueAt } : {}), ...(c.estMinutes ? { estMinutes: c.estMinutes } : {}) };
    this.tasks.push(task);
    this.owners.set(task.id, { userId, priority: 2, mine: c.direction === "saya", ...(c.context ? { context: c.context } : {}) });
    return { commitment: c, task };
  }
  private owners = new Map<string, { userId: string; priority: number; mine: boolean; context?: string }>();
  async listOpenTasks(userId: string): Promise<OpenTask[]> {
    return this.tasks.flatMap((t) => {
      const o = this.owners.get(t.id);
      if (!o || o.userId !== userId || !o.mine || t.status !== "OPEN") return [];
      return [{ id: t.id, title: t.title, priority: o.priority, ...(t.dueAt ? { dueAt: t.dueAt } : {}), ...(t.estMinutes ? { estMinutes: t.estMinutes } : {}), ...(o.context ? { context: o.context } : {}) }];
    });
  }
  async createTask(userId: string, t: NewTask): Promise<OpenTask> {
    const row: TaskRow = { id: this.id("tsk"), commitmentId: "", title: t.title, status: "OPEN", ...(t.dueAt ? { dueAt: t.dueAt } : {}), ...(t.estMinutes ? { estMinutes: t.estMinutes } : {}) };
    this.tasks.push(row);
    this.owners.set(row.id, { userId, priority: t.priority ?? 2, mine: true, ...(t.context ? { context: t.context } : {}) });
    return { id: row.id, title: t.title, priority: t.priority ?? 2, ...(t.dueAt ? { dueAt: t.dueAt } : {}), ...(t.estMinutes ? { estMinutes: t.estMinutes } : {}), ...(t.context ? { context: t.context } : {}) };
  }
  async completeTask(userId: string, taskId: string) {
    const t = this.tasks.find((x) => x.id === taskId);
    if (!t || this.owners.get(taskId)?.userId !== userId || t.status !== "OPEN") return false;
    t.status = "DONE";
    return true;
  }
  async deleteUser(userId: string) {
    this.commitments = this.commitments.filter((c) => c.userId !== userId);
    for (let i = this.tasks.length - 1; i >= 0; i--) if (this.owners.get(this.tasks[i]!.id)?.userId === userId) this.tasks.splice(i, 1);
    for (const key of this.sources.keys()) if (key.startsWith(`${userId}|`)) this.sources.delete(key);
  }
}

// ---------------------------------------------------------------- PostgreSQL
type Row = Record<string, unknown>;
const toCommitment = (r: Row): Commitment => ({
  id: String(r.id), userId: String(r.user_id), sourceId: String(r.source_id), direction: r.direction as Direction,
  title: String(r.title), status: r.status as CommitmentStatus, confidence: Number(r.confidence),
  ...(r.alias_masked ? { counterpartAlias: String(r.alias_masked) } : {}),
  ...(r.due_at ? { dueAt: new Date(String(r.due_at)) } : {}),
  ...(r.est_minutes != null ? { estMinutes: Number(r.est_minutes) } : {}),
  ...(r.context ? { context: String(r.context) } : {}),
});

export class PgRepo implements CommitmentRepo {
  constructor(private pool: Pool) {}

  async createDemoUser(profile: string) {
    const r = await this.pool.query(
      `INSERT INTO users (email, display_name) VALUES ($1, $2) RETURNING id`,
      [`demo-${profile}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@demo.example`, `Demo ${profile} (sintetis)`]);
    return String(r.rows[0].id);
  }

  async saveCaptured(userId: string, source: SourceInput, items: NewCommitment[]) {
    const c = await this.pool.connect();
    try {
      await c.query("BEGIN");
      const s = await c.query(
        `INSERT INTO sources (user_id, kind, external_ref, masked_text, masked)
         VALUES ($1,$2,$3,$4,true)
         ON CONFLICT (user_id, kind, external_ref) DO UPDATE SET external_ref = EXCLUDED.external_ref
         RETURNING id`, [userId, source.kind, source.externalRef, source.maskedText]);
      const sourceId = String(s.rows[0].id);
      const created: Commitment[] = [];
      let duplicates = 0;
      for (const it of items) {
        let contactId: string | null = null;
        if (it.counterpartAlias) {
          const ex = await c.query(`SELECT id FROM contacts WHERE user_id=$1 AND alias_masked=$2 LIMIT 1`, [userId, it.counterpartAlias]);
          contactId = ex.rows[0] ? String(ex.rows[0].id)
            : String((await c.query(`INSERT INTO contacts (user_id, alias_masked) VALUES ($1,$2) RETURNING id`, [userId, it.counterpartAlias])).rows[0].id);
        }
        const r = await c.query(
          `INSERT INTO commitments (user_id, source_id, contact_id, direction, title, due_at, est_minutes, status, confidence, context)
           VALUES ($1,$2,$3,$4,$5,$6,$7,'PROPOSED',$8,$9)
           ON CONFLICT (user_id, source_id, title) DO NOTHING
           RETURNING *`, [userId, sourceId, contactId, it.direction, it.title, it.dueAt ?? null, it.estMinutes ?? null, it.confidence, it.context ?? null]);
        if (r.rows[0]) created.push({ ...toCommitment(r.rows[0]), ...(it.counterpartAlias ? { counterpartAlias: it.counterpartAlias } : {}) });
        else duplicates++;
      }
      await c.query("COMMIT");
      return { sourceId, created, duplicates };
    } catch (e) {
      await c.query("ROLLBACK");
      throw e;
    } finally {
      c.release();
    }
  }

  async hasSource(userId: string, kind: string, externalRef: string) {
    const r = await this.pool.query(`SELECT 1 FROM sources WHERE user_id::text=$1 AND kind=$2 AND external_ref=$3`, [userId, kind, externalRef]);
    return r.rows.length > 0;
  }
  async list(userId: string, opts: { direction?: Direction; status?: CommitmentStatus } = {}) {
    const r = await this.pool.query(
      `SELECT c.*, k.alias_masked FROM commitments c LEFT JOIN contacts k ON k.id = c.contact_id
       WHERE c.user_id=$1 AND ($2::text IS NULL OR c.direction=$2) AND ($3::text IS NULL OR c.status=$3)
       ORDER BY c.due_at NULLS LAST, c.created_at`, [userId, opts.direction ?? null, opts.status ?? null]);
    return r.rows.map(toCommitment);
  }

  async decide(userId: string, commitmentId: string, decision: "approve" | "reject") {
    const c = await this.pool.connect();
    try {
      await c.query("BEGIN");
      const cur = await c.query(
        `UPDATE commitments SET status=$3 WHERE id::text=$1 AND user_id=$2 AND status='PROPOSED' RETURNING *`,
        [commitmentId, userId, decision === "approve" ? "ACTIVE" : "REJECTED"]);
      if (!cur.rows[0]) { await c.query("ROLLBACK"); return null; }
      const commitment = toCommitment(cur.rows[0]);
      let task: TaskRow | undefined;
      if (decision === "approve") {
        const t = await c.query(
          `INSERT INTO tasks (user_id, commitment_id, title, due_at, est_minutes, status, context)
           VALUES ($1,$2,$3,$4,$5,'OPEN',$6) RETURNING *`,
          [userId, commitmentId, commitment.title, commitment.dueAt ?? null, commitment.estMinutes ?? null, commitment.context ?? null]);
        const row = t.rows[0];
        task = { id: String(row.id), commitmentId, title: String(row.title), status: String(row.status),
          ...(row.due_at ? { dueAt: new Date(String(row.due_at)) } : {}), ...(row.est_minutes != null ? { estMinutes: Number(row.est_minutes) } : {}) };
      }
      await c.query("COMMIT");
      return { commitment, ...(task ? { task } : {}) };
    } catch (e) {
      await c.query("ROLLBACK");
      throw e;
    } finally {
      c.release();
    }
  }

  private toTask = (r: Row): OpenTask => ({
    id: String(r.id), title: String(r.title), priority: r.priority == null ? 2 : Number(r.priority),
    ...(r.due_at ? { dueAt: new Date(String(r.due_at)) } : {}), ...(r.est_minutes != null ? { estMinutes: Number(r.est_minutes) } : {}),
    ...(r.context ? { context: String(r.context) } : {}),
  });
  async listOpenTasks(userId: string) {
    const r = await this.pool.query(
      `SELECT t.* FROM tasks t LEFT JOIN commitments c ON c.id = t.commitment_id
       WHERE t.user_id=$1 AND t.status='OPEN' AND COALESCE(c.direction,'saya')='saya' ORDER BY t.due_at NULLS LAST`, [userId]);
    return r.rows.map(this.toTask);
  }
  async createTask(userId: string, t: NewTask) {
    const r = await this.pool.query(
      `INSERT INTO tasks (user_id, title, priority, due_at, est_minutes, status, context) VALUES ($1,$2,$3,$4,$5,'OPEN',$6) RETURNING *`,
      [userId, t.title, t.priority ?? 2, t.dueAt ?? null, t.estMinutes ?? null, t.context ?? null]);
    return this.toTask(r.rows[0]);
  }
  async completeTask(userId: string, taskId: string) {
    const r = await this.pool.query(`UPDATE tasks SET status='DONE' WHERE id::text=$1 AND user_id=$2 AND status='OPEN'`, [taskId, userId]);
    return (r.rowCount ?? 0) > 0;
  }
  async deleteUser(userId: string) {
    await this.pool.query("DELETE FROM users WHERE id::text=$1", [userId]);
  }
}
