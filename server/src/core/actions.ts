import { createHash, randomUUID } from "node:crypto";
import { applyDecision, createPending, isTerminal, type Channel, type Decision, type RiskTier, type Status } from "./policy.js";
import { SecretBox } from "./crypto.js";
import { mask } from "./privacy.js";
import type { UserSettings } from "./settings.js";
import { MemoryActionStore, type ActionStore, type AuditSink, type StoredAction } from "../db/stores.js";
import type { ServerMessage } from "../api/messages.js";

/**
 * Semua aksi tulis lewat sini (FR-APPR): usulan, read-back dari backend, konfirmasi, eksekusi oleh agen, audit.
 * Aksi hanya bisa diputuskan oleh pemiliknya dan tidak pernah dieksekusi dua kali, juga setelah restart.
 */
export type Executor = (userId: string, payload: unknown) => Promise<void>;

export interface ActionDeps {
  audit: AuditSink;
  settings: (userId: string) => UserSettings | Promise<UserSettings>;
  now: () => number;
  store?: ActionStore;
  box?: SecretBox;
}

export class ActionService {
  private store: ActionStore;
  private box: SecretBox;
  private executors = new Map<string, Executor>();
  constructor(private d: ActionDeps) {
    this.store = d.store ?? new MemoryActionStore();
    this.box = d.box ?? new SecretBox(randomUUID());
  }

  register(tool: string, exec: Executor) { this.executors.set(tool, exec); }

  async propose(p: { userId: string; tool: string; tier: RiskTier; readback: string; payload: unknown; dedupe?: string; note?: string }): Promise<ServerMessage> {
    const now = this.d.now();
    const id = randomUUID();
    const idempotencyKey = createHash("sha256").update(`${p.userId}|${p.tool}|${p.dedupe ?? id}`).digest("hex").slice(0, 32);
    const action = createPending({ id, tier: p.tier, kind: p.tool, readback: p.readback, idempotencyKey, now });
    const sealed = this.box.seal(JSON.stringify({ payload: p.payload, readback: p.readback }), p.userId);
    await this.store.insert({ ...action, userId: p.userId, tool: p.tool, sealed });
    await this.d.audit.append(p.userId, "action.proposed", `${id} ${p.tier} ${p.tool}${p.note ? ` ${p.note}` : ""}`, now, id);
    return { type: "approval.request", actionId: id, readback: p.readback, tier: p.tier, expiresAt: action.expiresAt };
  }

  private open(a: StoredAction): { payload: unknown; readback: string } {
    return JSON.parse(this.box.open(a.sealed, a.userId)) as { payload: unknown; readback: string };
  }

  async decide(userId: string, actionId: string, channel: Channel, decision: Decision, transcript?: string): Promise<ServerMessage[]> {
    const cur = await this.store.get(userId, actionId);
    if (!cur) return [{ type: "error", code: "UNKNOWN_ACTION", message: "Aksi tidak ditemukan." }];
    if (isTerminal(cur.status)) return [{ type: "action.result", actionId, status: cur.status }];
    const now = this.d.now();
    const next = applyDecision(cur, channel, decision, now, await this.d.settings(userId));
    if (!(await this.store.transition(userId, next, cur.status))) {
      return [{ type: "action.result", actionId, status: (await this.store.get(userId, actionId))?.status ?? "UNKNOWN" }];
    }
    await this.d.audit.append(userId, "approval.decision", `${actionId} channel=${channel} decision=${decision} status=${next.status}${transcript ? ` ucapan="${mask(transcript).masked}"` : ""}`, now, actionId);

    if (cur.status === "AWAITING_FINAL" && next.status === "AWAITING_FINAL" && channel === "voice") {
      return [{ type: "assistant.sentence", text: "Untuk menjalankan, ketuk tombol Setujui di layar. Ucapan saja tidak cukup." }];
    }
    if (next.needsReask) return [{ type: "assistant.sentence", text: "Maaf, saya belum yakin jawabannya. Setujui atau tolak?" }];
    if (next.status === "AWAITING_FINAL") {
      return [{ type: "approval.request", actionId, readback: `Konfirmasi akhir: ${this.open(cur).readback}`, tier: "R3", expiresAt: next.expiresAt }];
    }
    if (next.status === "APPROVED") return this.execute(cur, now);
    if (isTerminal(next.status)) return [{ type: "action.result", actionId, status: next.status }];
    return [];
  }

  private async execute(a: StoredAction, now: number): Promise<ServerMessage[]> {
    const claim = await this.store.claim(a.userId, a.id);
    if (claim === "duplicate") {
      await this.d.audit.append(a.userId, "action.duplicate", a.id, now, a.id);
      return [
        { type: "action.result", actionId: a.id, status: "EXECUTED" },
        { type: "assistant.sentence", text: "Hal yang sama sudah pernah dijalankan, jadi tidak saya ulangi." },
      ];
    }
    if (claim !== "ok") return [{ type: "action.result", actionId: a.id, status: (await this.statusOf(a.userId, a.id)) ?? "UNKNOWN" }];
    try {
      const exec = this.executors.get(a.tool);
      if (!exec) throw new Error(`tool tidak dikenal: ${a.tool}`);
      await exec(a.userId, this.open(a).payload);
      await this.store.finish(a.userId, a.id, "EXECUTED");
      await this.d.audit.append(a.userId, "action.executed", `${a.id} ${a.tool} ok`, this.d.now(), a.id);
      return [
        { type: "action.result", actionId: a.id, status: "EXECUTED" },
        { type: "agent.trace", text: `Alat ${a.tool} dijalankan dan dicatat di audit` },
      ];
    } catch (e) {
      // kegagalan dilaporkan jujur; tidak pernah mengklaim berhasil (NFR-REL-03, FR-SEND-04)
      await this.store.finish(a.userId, a.id, "FAILED");
      await this.d.audit.append(a.userId, "action.failed", `${a.id} ${e instanceof Error ? e.message : "gagal"}`, this.d.now(), a.id);
      const send = a.tool === "send_reply";
      return [
        { type: "action.result", actionId: a.id, status: "FAILED" },
        { type: "error", code: send ? "SEND_FAILED" : "ACTION_FAILED", message: send ? "Balasan tidak terkirim. Coba lagi nanti." : "Aksi gagal dijalankan. Periksa kalender atau daftar tugas sebelum mengulang." },
      ];
    }
  }

  async statusOf(userId: string, actionId: string): Promise<Status | undefined> {
    return (await this.store.get(userId, actionId))?.status;
  }
}
