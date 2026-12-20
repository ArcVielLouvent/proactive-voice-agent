import { createHash } from "node:crypto";
import { applyDecision, createPending, isTerminal, ExecutionLedger, type Channel, type Decision, type PendingAction } from "./policy.js";
import { assertReplyDraftingEnabled, type UserSettings } from "./settings.js";
import { verifyReply, type SourceMessage } from "./recipient.js";
import type { MailGateway } from "./mail.js";
import type { AuditChain } from "./audit.js";
import type { ModelRouter } from "./router.js";
import type { ServerMessage } from "../api/messages.js";

/**
 * Alur balasan end-to-end (UC-37): usulkan, verifikasi penerima, read-back dari backend, dua konfirmasi,
 * eksekusi oleh agen, audit. Tidak ada pengiriman tanpa status APPROVED (FR-APPR-02).
 */
export class RecipientBlockedError extends Error {
  constructor(message: string) { super(message); }
}

interface Payload { userId: string; src: SourceMessage; to: string[]; cc: string[]; bcc: string[]; body: string; subject: string }

export interface ReplyDeps {
  mail: MailGateway;
  audit: AuditChain;
  settings: () => UserSettings;
  now: () => number;
}

const clip = (s: string, n = 140) => (s.length <= n ? s : s.slice(0, n - 1).trimEnd() + "…");

export class ReplyService {
  private pending = new Map<string, { action: PendingAction; payload: Payload }>();
  private ledger = new ExecutionLedger();
  private seq = 0;
  constructor(private d: ReplyDeps) {}

  async propose(input: { userId: string; sourceMessageId: string; body: string; to?: string[]; cc?: string[]; bcc?: string[]; replyAll?: boolean }): Promise<ServerMessage> {
    assertReplyDraftingEnabled(this.d.settings());
    const src = await this.d.mail.getMessage(input.userId, input.sourceMessageId);
    if (!src) throw new RecipientBlockedError("Pesan asal tidak ditemukan, tidak ada yang dikirim.");
    const to = input.to ?? [src.senderAddress];
    const check = verifyReply(src, { to, cc: input.cc ?? [], bcc: input.bcc ?? [], replyAll: input.replyAll ?? false });
    if (check.blocked) throw new RecipientBlockedError(check.confirmationText);
    const now = this.d.now();
    // read-back dibentuk backend dari data aksi, bukan oleh model (FR-APPR-03)
    const readback = `${check.confirmationText} Isi balasan: "${clip(input.body)}"`;
    const idem = createHash("sha256").update([input.userId, src.id, to.join(","), (input.cc ?? []).join(","), (input.bcc ?? []).join(","), input.body].join("|")).digest("hex").slice(0, 32);
    const action = createPending({ id: `act-${++this.seq}`, tier: "R3", kind: "send_reply", readback, idempotencyKey: idem, now });
    this.pending.set(action.id, { action, payload: { userId: input.userId, src, to, cc: input.cc ?? [], bcc: input.bcc ?? [], body: input.body, subject: `Re: ${src.subject ?? "(tanpa subjek)"}` } });
    this.d.audit.append("action.proposed", `${action.id} R3 send_reply flags=${check.flags.join(",") || "-"}`, now);
    return { type: "approval.request", actionId: action.id, readback, tier: "R3", expiresAt: action.expiresAt };
  }

  async decide(actionId: string, channel: Channel, decision: Decision): Promise<ServerMessage[]> {
    const entry = this.pending.get(actionId);
    if (!entry) return [{ type: "error", code: "UNKNOWN_ACTION", message: "Aksi tidak ditemukan." }];
    const now = this.d.now();
    const prevStatus = entry.action.status;
    const next = applyDecision(entry.action, channel, decision, now, this.d.settings());
    entry.action = next;
    this.d.audit.append("approval.decision", `${next.id} channel=${channel} decision=${decision} status=${next.status}`, now);

    if (prevStatus === "AWAITING_FINAL" && next.status === "AWAITING_FINAL" && channel === "voice") {
      return [{ type: "assistant.sentence", text: "Untuk mengirim, ketuk tombol Setujui di layar. Ucapan saja tidak cukup." }];
    }
    if (next.needsReask) return [{ type: "assistant.sentence", text: "Maaf, saya belum yakin jawabannya. Setujui atau tolak?" }];
    if (next.status === "AWAITING_FINAL") {
      return [{ type: "approval.request", actionId: next.id, readback: `Konfirmasi akhir: ${next.readback}`, tier: "R3", expiresAt: next.expiresAt }];
    }
    if (next.status === "APPROVED") return this.execute(entry, now);
    if (isTerminal(next.status)) return [{ type: "action.result", actionId: next.id, status: next.status }];
    return [];
  }

  private async execute(entry: { action: PendingAction; payload: Payload }, now: number): Promise<ServerMessage[]> {
    const { action, payload } = entry;
    try {
      const res = await this.ledger.runAsync(action, now, () =>
        this.d.mail.send(payload.userId, { to: payload.to, cc: payload.cc, bcc: payload.bcc, subject: payload.subject, body: payload.body, inReplyToId: payload.src.id }));
      if (res === "ALREADY_EXECUTED") return [{ type: "action.result", actionId: action.id, status: "EXECUTED" }];
      entry.action = { ...action, status: "EXECUTED" };
      this.d.audit.append("action.executed", `${action.id} send_reply ok`, this.d.now());
      return [{ type: "action.result", actionId: action.id, status: "EXECUTED" }];
    } catch (e) {
      // kegagalan dilaporkan jujur; tidak pernah mengklaim terkirim (NFR-REL-03, FR-SEND-04)
      entry.action = { ...action, status: "FAILED" };
      this.d.audit.append("action.failed", `${action.id} ${e instanceof Error ? e.message : "gagal"}`, this.d.now());
      return [
        { type: "action.result", actionId: action.id, status: "FAILED" },
        { type: "error", code: "SEND_FAILED", message: "Balasan tidak terkirim. Tidak ada yang dikirim; coba lagi nanti." },
      ];
    }
  }

  statusOf(actionId: string) { return this.pending.get(actionId)?.action.status; }
}

/** Draf balasan oleh model; hanya teks, tidak mengubah apa pun. Teks masukan sudah tersamar. */
export async function draftReply(router: ModelRouter, maskedOriginal: string, userIntent: string, styleHint?: string): Promise<string> {
  const system = "Kamu menulis draf balasan singkat dalam bahasa Indonesia yang sopan dan natural. Balas HANYA JSON {\"body\":\"...\"}. Jangan mengarang fakta. Biarkan token seperti [EMAIL_1] apa adanya." + (styleHint ? ` Gaya pengguna: ${styleHint}.` : "");
  const r = await router.route("P", { system, prompt: `Pesan asal (tersamar):\n"""\n${maskedOriginal}\n"""\nMaksud pengguna: ${userIntent}`, expectJson: true });
  const body = (JSON.parse(r.text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "")) as { body?: unknown }).body;
  if (typeof body !== "string" || !body.trim()) throw new Error("Draf kosong");
  return body.trim();
}
