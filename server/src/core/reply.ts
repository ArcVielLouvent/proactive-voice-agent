import { assertReplyDraftingEnabled, type UserSettings } from "./settings.js";
import { verifyReply, type SourceMessage } from "./recipient.js";
import type { MailGateway } from "./mail.js";
import type { ActionService } from "./actions.js";
import type { ModelRouter } from "./router.js";
import type { ServerMessage } from "../api/messages.js";

/**
 * Alur balasan end-to-end (UC-37): usulkan, verifikasi penerima, read-back dari backend, dua konfirmasi,
 * eksekusi oleh agen, audit. Tidak ada pengiriman tanpa status APPROVED (FR-APPR-02).
 */
export class RecipientBlockedError extends Error {
  constructor(message: string) { super(message); }
}

interface Payload { src: SourceMessage; to: string[]; cc: string[]; bcc: string[]; body: string; subject: string }

export interface ReplyDeps {
  mail: MailGateway;
  actions: ActionService;
  settings: (userId: string) => UserSettings | Promise<UserSettings>;
}

const clip = (s: string, n = 140) => (s.length <= n ? s : s.slice(0, n - 1).trimEnd() + "…");

export class ReplyService {
  constructor(private d: ReplyDeps) {
    d.actions.register("send_reply", async (userId, raw) => {
      const p = raw as Payload;
      await d.mail.send(userId, { to: p.to, cc: p.cc, bcc: p.bcc, subject: p.subject, body: p.body, inReplyToId: p.src.id });
    });
  }

  async propose(input: { userId: string; sourceMessageId: string; body: string; to?: string[]; cc?: string[]; bcc?: string[]; replyAll?: boolean }): Promise<ServerMessage> {
    assertReplyDraftingEnabled(await this.d.settings(input.userId));
    const src = await this.d.mail.getMessage(input.userId, input.sourceMessageId);
    if (!src) throw new RecipientBlockedError("Pesan asal tidak ditemukan, tidak ada yang dikirim.");
    const to = input.to ?? [src.senderAddress];
    const cc = input.cc ?? [];
    const bcc = input.bcc ?? [];
    const check = verifyReply(src, { to, cc, bcc, replyAll: input.replyAll ?? false });
    if (check.blocked) throw new RecipientBlockedError(check.confirmationText);
    // read-back dibentuk backend dari data aksi, bukan oleh model (FR-APPR-03)
    const readback = `${check.confirmationText} Isi balasan: "${clip(input.body)}"`;
    const payload: Payload = { src, to, cc, bcc, body: input.body, subject: `Re: ${src.subject ?? "(tanpa subjek)"}` };
    return this.d.actions.propose({
      userId: input.userId, tool: "send_reply", tier: "R3", readback, payload,
      dedupe: [src.id, to.join(","), cc.join(","), bcc.join(","), input.body].join("|"), note: `flags=${check.flags.join(",") || "-"}`,
    });
  }
}

/** Draf balasan oleh model; hanya teks, tidak mengubah apa pun. Teks masukan sudah tersamar. */
export async function draftReply(router: ModelRouter, maskedOriginal: string, userIntent: string, styleHint?: string): Promise<string> {
  const system = "Kamu menulis draf balasan singkat dalam bahasa Indonesia yang sopan dan natural. Balas HANYA JSON {\"body\":\"...\"}. Jangan mengarang fakta. Biarkan token seperti [EMAIL_1] apa adanya." + (styleHint ? ` Gaya pengguna: ${styleHint}.` : "");
  const r = await router.route("P", { system, prompt: `Pesan asal (tersamar):\n"""\n${maskedOriginal}\n"""\nMaksud pengguna: ${userIntent}`, expectJson: true });
  const body = (JSON.parse(r.text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "")) as { body?: unknown }).body;
  if (typeof body !== "string" || !body.trim()) throw new Error("Draf kosong");
  return body.trim();
}
