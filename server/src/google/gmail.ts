import type { MailGateway, MailSummary, OutgoingMail } from "../core/mail.js";
import type { GoogleAuth } from "./oauth.js";

const BASE = "https://gmail.googleapis.com/gmail/v1/users/me";
interface GmailMessage {
  id: string; threadId: string; snippet?: string; labelIds?: string[]; internalDate?: string;
  payload?: { headers?: { name: string; value: string }[] };
}
const header = (m: GmailMessage, name: string) => m.payload?.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value;

/** "Nama <a@b.c>" atau "a@b.c" */
export function parseAddress(v: string): { name: string; address: string } {
  const m = /^\s*"?([^"<]*)"?\s*<([^<>\s]+)>\s*$/.exec(v);
  if (m) return { name: m[1]!.trim() || m[2]!, address: m[2]! };
  return { name: v.trim(), address: /^[^\s,<>]+@[^\s,<>]+$/.test(v.trim()) ? v.trim() : "" };
}
const decodeEntities = (s: string) => s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

/** Nilai header tidak boleh memuat CR/LF (mencegah penyisipan header). */
const safe = (s: string) => s.replace(/[\r\n]+/g, " ").trim();
const word = (s: string) => (/^[\x20-\x7e]*$/.test(safe(s)) ? safe(s) : `=?UTF-8?B?${Buffer.from(safe(s)).toString("base64")}?=`);

export function buildMime(mail: OutgoingMail, messageId?: string): string {
  const lines = [
    `To: ${mail.to.map(safe).join(", ")}`,
    ...(mail.cc.length ? [`Cc: ${mail.cc.map(safe).join(", ")}`] : []),
    ...(mail.bcc.length ? [`Bcc: ${mail.bcc.map(safe).join(", ")}`] : []),
    `Subject: ${word(mail.subject)}`,
    ...(messageId ? [`In-Reply-To: ${safe(messageId)}`, `References: ${safe(messageId)}`] : []),
    "MIME-Version: 1.0", 'Content-Type: text/plain; charset="UTF-8"', "Content-Transfer-Encoding: base64", "",
    (Buffer.from(mail.body).toString("base64").match(/.{1,76}/g) ?? []).join("\r\n"),
  ];
  return lines.join("\r\n");
}

export interface MimePart { mimeType?: string; body?: { data?: string }; parts?: MimePart[] }

/** Teks biasa bila ada; bila hanya HTML, tag dibuang. Lampiran tidak dibaca. */
export function textFromPayload(payload: MimePart | undefined): string {
  const find = (p: MimePart | undefined, type: string): string | null => {
    if (!p) return null;
    if (p.mimeType === type && p.body?.data) return Buffer.from(p.body.data, "base64url").toString("utf8");
    for (const child of p.parts ?? []) {
      const hit = find(child, type);
      if (hit) return hit;
    }
    return null;
  };
  const plain = find(payload, "text/plain");
  if (plain) return plain.trim();
  const html = find(payload, "text/html") ?? "";
  return decodeEntities(html.replace(/<(style|script)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

export class GmailGateway implements MailGateway {
  constructor(private auth: GoogleAuth) {}

  private async raw(userId: string, id: string): Promise<GmailMessage | null> {
    const h = ["From", "Subject", "To", "Cc", "Reply-To", "Message-ID"].map((n) => `metadataHeaders=${n}`).join("&");
    return (await this.auth.call(userId, `${BASE}/messages/${encodeURIComponent(id)}?format=metadata&${h}`)) as GmailMessage | null;
  }

  private toSummary(m: GmailMessage): MailSummary {
    // balasan mengikuti Reply-To bila ada; read-back tetap menyebut alamat itu kepada pengguna
    const from = parseAddress(header(m, "From") ?? "");
    const replyTo = header(m, "Reply-To");
    const address = replyTo ? parseAddress(replyTo).address : from.address;
    const others = [header(m, "To"), header(m, "Cc")].flatMap((v) => (v ? v.split(",").map((x) => parseAddress(x).address) : [])).filter(Boolean);
    const subject = header(m, "Subject");
    return {
      id: m.id, channel: "gmail", senderName: from.name, senderAddress: address, snippet: decodeEntities(m.snippet ?? ""),
      ...(subject ? { subject } : {}), ...(others.length ? { otherRecipients: others } : {}),
      important: !!m.labelIds?.some((l) => l === "IMPORTANT" || l === "STARRED"),
      receivedAt: new Date(Number(m.internalDate ?? 0)),
    };
  }

  async getMessage(userId: string, messageId: string) {
    const m = await this.raw(userId, messageId);
    return m ? this.toSummary(m) : null;
  }

  async getBody(userId: string, messageId: string) {
    const m = (await this.auth.call(userId, `${BASE}/messages/${encodeURIComponent(messageId)}?format=full`)) as (GmailMessage & { payload?: MimePart }) | null;
    return m ? textFromPayload(m.payload) || decodeEntities(m.snippet ?? "") : null;
  }

  async listRecent(userId: string): Promise<MailSummary[]> {
    const list = (await this.auth.call(userId, `${BASE}/messages?maxResults=15&q=${encodeURIComponent("in:inbox newer_than:2d")}`)) as { messages?: { id: string }[] } | null;
    const all = await Promise.all((list?.messages ?? []).map((x) => this.raw(userId, x.id)));
    return all.filter((m): m is GmailMessage => !!m).map((m) => this.toSummary(m));
  }

  async send(userId: string, mail: OutgoingMail) {
    const original = await this.raw(userId, mail.inReplyToId);
    const mime = buildMime(mail, original ? header(original, "Message-ID") : undefined);
    const res = (await this.auth.call(userId, `${BASE}/messages/send`, {
      method: "POST",
      body: JSON.stringify({ raw: Buffer.from(mime).toString("base64url"), ...(original ? { threadId: original.threadId } : {}) }),
    })) as { id?: string } | null;
    if (!res?.id) throw new Error("Gmail tidak mengonfirmasi pengiriman");
    return { id: res.id };
  }
}
