import { describe, it, expect } from "vitest";
import { verifyReply } from "../src/core/recipient.js";

const src = { id: "m1", channel: "gmail" as const, senderName: "Budi", senderAddress: "budi@maju.co.id", snippet: "Bisa kirim revisi desain besok pagi?" };

describe("verifikasi penerima", () => {
  it("balasan biasa ke pengirim asal: konfirmasi sebut nama, alamat, dan kutipan pesan", () => {
    const r = verifyReply(src, { to: ["budi@maju.co.id"] });
    expect(r.blocked).toBe(false);
    expect(r.needsSeparateConfirmation).toBe(false);
    expect(r.confirmationText).toContain("Budi");
    expect(r.confirmationText).toContain("budi@maju.co.id");
    expect(r.confirmationText).toContain("Bisa kirim revisi");
  });
  it("penerima berbeda dari pengirim ditandai dan butuh konfirmasi tersendiri", () => {
    const r = verifyReply(src, { to: ["lain@x.com"] });
    expect(r.flags).toContain("DIFFERS_FROM_SENDER");
    expect(r.needsSeparateConfirmation).toBe(true);
    expect(r.confirmationText).toContain("Perhatian");
  });
  it("Cc, Bcc, dan reply-all ditandai", () => {
    const r = verifyReply(src, { to: ["budi@maju.co.id"], cc: ["c@x.com"], bcc: ["d@x.com"], replyAll: true });
    expect(r.flags).toEqual(expect.arrayContaining(["EXTRA_CC_BCC", "REPLY_ALL"]));
    expect(r.confirmationText).toContain("Bcc");
  });
  it("penerima tidak dapat ditentukan: diblokir, tidak mengirim", () => {
    const r = verifyReply(src, { to: [] });
    expect(r.blocked).toBe(true);
    expect(r.flags).toContain("RECIPIENT_UNRESOLVED");
  });
  it("tidak peka huruf besar kecil", () => {
    expect(verifyReply(src, { to: ["BUDI@Maju.co.id"] }).needsSeparateConfirmation).toBe(false);
  });
});
