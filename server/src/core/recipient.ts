/**
 * Verifikasi penerima balasan terhadap pesan asal (FR-APPR-09, FR-APPR-10, UC-37).
 * Penerima DITURUNKAN dari pesan asal, bukan ditanyakan bebas. Bila tidak jelas: BLOK.
 */
export interface SourceMessage {
  id: string;
  channel: "gmail" | "chat";
  senderName: string;
  senderAddress: string;
  snippet: string;
  subject?: string;
  /** penerima lain pada pesan asal (untuk reply-all) */
  otherRecipients?: string[];
}

export interface ReplyDraft {
  to: string[];
  cc?: string[];
  bcc?: string[];
  replyAll?: boolean;
}

export type RecipientFlag =
  | "RECIPIENT_UNRESOLVED"
  | "DIFFERS_FROM_SENDER"
  | "EXTRA_CC_BCC"
  | "REPLY_ALL";

export interface RecipientCheck {
  blocked: boolean;
  flags: RecipientFlag[];
  /** true bila perlu konfirmasi tersendiri selain persetujuan biasa */
  needsSeparateConfirmation: boolean;
  /** teks dibacakan dan ditampilkan sebelum persetujuan */
  confirmationText: string;
}

const norm = (s: string) => s.trim().toLowerCase();

function clip(s: string, n = 60): string {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length <= n ? t : t.slice(0, n - 1).trimEnd() + "…";
}

export function verifyReply(source: SourceMessage, draft: ReplyDraft): RecipientCheck {
  const flags: RecipientFlag[] = [];
  const to = draft.to.map(norm).filter(Boolean);
  const sender = norm(source.senderAddress);

  if (to.length === 0 || !sender) {
    return {
      blocked: true,
      flags: ["RECIPIENT_UNRESOLVED"],
      needsSeparateConfirmation: false,
      confirmationText:
        "Saya tidak dapat memastikan penerima balasan ini dari pesan asalnya, jadi tidak ada yang dikirim.",
    };
  }
  const onlySender = to.length === 1 && to[0] === sender;
  if (!onlySender && !draft.replyAll) flags.push("DIFFERS_FROM_SENDER");
  if ((draft.cc?.length ?? 0) > 0 || (draft.bcc?.length ?? 0) > 0) flags.push("EXTRA_CC_BCC");
  if (draft.replyAll) flags.push("REPLY_ALL");

  const recipients = [...to, ...(draft.cc ?? []).map(norm)];
  let text =
    `Balasan ini akan dikirim ke ${source.senderName} (${source.senderAddress}) ` +
    `untuk pesan "${clip(source.snippet)}". Kirim?`;
  if (!onlySender || flags.length > 0) {
    text =
      `Perhatian: penerima tidak sama dengan pengirim asal (${source.senderName}, ${source.senderAddress}). ` +
      `Balasan akan dikirim ke ${recipients.join(", ")}` +
      ((draft.bcc?.length ?? 0) > 0 ? ` dan ${draft.bcc!.length} penerima tersembunyi (Bcc)` : "") +
      ` untuk pesan "${clip(source.snippet)}". Kirim ke semua penerima ini?`;
  }
  return { blocked: false, flags, needsSeparateConfirmation: flags.length > 0, confirmationText: text };
}
