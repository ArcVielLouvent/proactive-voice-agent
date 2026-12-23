import { describe, it, expect } from "vitest";
import { ReplyService, RecipientBlockedError, draftReply } from "../src/core/reply.js";
import { FakeMailGateway } from "../src/core/mail.js";
import { AuditChain } from "../src/core/audit.js";
import { ActionService } from "../src/core/actions.js";
import { chainSink } from "../src/db/stores.js";
import { DEFAULT_SETTINGS, FeatureDisabledError, type UserSettings } from "../src/core/settings.js";
import { ModelRouter } from "../src/core/router.js";

const SRC = { id: "m1", channel: "gmail" as const, senderName: "Bu Rina", senderAddress: "rina@kampus.ac.id", snippet: "Mohon kirim revisi laporan sebelum Minggu", subject: "Revisi laporan" };
function setup(settings: UserSettings = DEFAULT_SETTINGS) {
  const mail = new FakeMailGateway({ m1: SRC });
  const audit = new AuditChain();
  let t = 1_000;
  const actions = new ActionService({ audit: chainSink(audit), settings: () => settings, now: () => (t += 10) });
  const svc = new ReplyService({ mail, actions, settings: () => settings });
  const decide = (id: string, ch: "voice" | "popup", d: "approve" | "ambiguous") => actions.decide("u1", id, ch, d);
  const statusOf = (id: string) => actions.statusOf("u1", id);
  return { mail, audit, svc, actions, decide, statusOf, advance: (ms: number) => (t += ms) };
}
const BODY = "Baik Bu, revisi saya kirim Sabtu malam.";

describe("alur balasan end-to-end", () => {
  it("usul: read-back memuat pengirim, kutipan pesan asal, penerima, dan isi balasan", async () => {
    const { svc, decide } = setup();
    const m = await svc.propose({ userId: "u1", sourceMessageId: "m1", body: BODY });
    expect(m.type).toBe("approval.request");
    if (m.type !== "approval.request") return;
    expect(m.tier).toBe("R3");
    expect(m.readback).toContain("Bu Rina");
    expect(m.readback).toContain("rina@kampus.ac.id");
    expect(m.readback).toContain("Mohon kirim revisi");
    expect(m.readback).toContain(BODY);
  });
  it("dua konfirmasi: suara lalu ketukan; baru terkirim, sekali saja", async () => {
    const { svc, mail, decide } = setup();
    const req = await svc.propose({ userId: "u1", sourceMessageId: "m1", body: BODY });
    const id = (req as { actionId: string }).actionId;
    const a = await decide(id, "voice", "approve");
    expect(a[0]).toMatchObject({ type: "approval.request" }); // konfirmasi akhir diminta
    expect(mail.sent).toHaveLength(0); // belum ada yang terkirim
    const b = await decide(id, "popup", "approve");
    expect(b[0]).toMatchObject({ type: "action.result", status: "EXECUTED" });
    expect(mail.sent).toHaveLength(1);
    expect(mail.sent[0]).toMatchObject({ to: ["rina@kampus.ac.id"], subject: "Re: Revisi laporan", inReplyToId: "m1" });
    await decide(id, "popup", "approve"); // ketukan ganda tidak mengirim ulang
    expect(mail.sent).toHaveLength(1);
  });
  it("ucapan tidak dapat menjadi konfirmasi akhir", async () => {
    const { svc, mail, decide, statusOf } = setup();
    const id = ((await svc.propose({ userId: "u1", sourceMessageId: "m1", body: BODY })) as { actionId: string }).actionId;
    await decide(id, "voice", "approve");
    await decide(id, "voice", "approve");
    expect(mail.sent).toHaveLength(0);
    expect(await statusOf(id)).toBe("AWAITING_FINAL");
  });
  it("jawaban ambigu bertanya ulang dan tidak mengirim", async () => {
    const { svc, mail, decide } = setup();
    const id = ((await svc.propose({ userId: "u1", sourceMessageId: "m1", body: BODY })) as { actionId: string }).actionId;
    const r = await decide(id, "voice", "ambiguous");
    expect(r[0]).toMatchObject({ type: "assistant.sentence" });
    expect(mail.sent).toHaveLength(0);
  });
  it("saklar suara mati: dua ketukan cukup", async () => {
    const { svc, mail, decide } = setup({ ...DEFAULT_SETTINGS, voiceEnabled: false });
    const id = ((await svc.propose({ userId: "u1", sourceMessageId: "m1", body: BODY })) as { actionId: string }).actionId;
    await decide(id, "popup", "approve");
    const r = await decide(id, "popup", "approve");
    expect(r[0]).toMatchObject({ status: "EXECUTED" });
    expect(mail.sent).toHaveLength(1);
  });
  it("draf dan kirim dimatikan: ditolak sebelum apa pun dibuat", async () => {
    const { svc, mail, decide } = setup({ ...DEFAULT_SETTINGS, replyDraftingEnabled: false });
    await expect(svc.propose({ userId: "u1", sourceMessageId: "m1", body: BODY })).rejects.toBeInstanceOf(FeatureDisabledError);
    expect(mail.sent).toHaveLength(0);
  });
  it("penerima berbeda dari pengirim asal ditandai dalam read-back; penerima kosong diblokir", async () => {
    const { svc, decide } = setup();
    const m = await svc.propose({ userId: "u1", sourceMessageId: "m1", body: BODY, to: ["lain@x.com"], bcc: ["rahasia@x.com"] });
    expect((m as { readback: string }).readback).toContain("Perhatian");
    expect((m as { readback: string }).readback).toContain("Bcc");
    await expect(svc.propose({ userId: "u1", sourceMessageId: "m1", body: BODY, to: [] })).rejects.toBeInstanceOf(RecipientBlockedError);
    await expect(svc.propose({ userId: "u1", sourceMessageId: "tidak-ada", body: BODY })).rejects.toBeInstanceOf(RecipientBlockedError);
  });
  it("kedaluwarsa tidak mengirim", async () => {
    const { svc, mail, advance, decide } = setup();
    const id = ((await svc.propose({ userId: "u1", sourceMessageId: "m1", body: BODY })) as { actionId: string }).actionId;
    advance(61_000);
    const r = await decide(id, "voice", "approve");
    expect(r[0]).toMatchObject({ status: "EXPIRED" });
    expect(mail.sent).toHaveLength(0);
  });
  it("kegagalan kirim dilaporkan jujur sebagai FAILED", async () => {
    const { svc, mail, decide } = setup();
    mail.failNext = true;
    const id = ((await svc.propose({ userId: "u1", sourceMessageId: "m1", body: BODY })) as { actionId: string }).actionId;
    await decide(id, "voice", "approve");
    const r = await decide(id, "popup", "approve");
    expect(r[0]).toMatchObject({ status: "FAILED" });
    expect(r[1]).toMatchObject({ type: "error", code: "SEND_FAILED" });
    expect(mail.sent).toHaveLength(0);
  });
  it("audit mencatat tiap langkah dan rantai hash dapat diverifikasi", async () => {
    const { svc, audit, decide } = setup();
    const id = ((await svc.propose({ userId: "u1", sourceMessageId: "m1", body: BODY })) as { actionId: string }).actionId;
    await decide(id, "voice", "approve");
    await decide(id, "popup", "approve");
    expect(audit.entries.map((e) => e.event)).toEqual(["action.proposed", "approval.decision", "approval.decision", "action.executed"]);
    expect(audit.verify().ok).toBe(true);
    const tampered = audit.entries.map((e) => ({ ...e }));
    tampered[1]!.detail = "diubah";
    expect(audit.verify(tampered)).toEqual({ ok: false, brokenAt: 2 });
  });
});

describe("draf balasan oleh model", () => {
  const r = (text: string) => new ModelRouter({ U: [], P: [{ id: "p", complete: async () => text }], B: [], BG: [] });
  it("mengambil body dari JSON", async () => {
    expect(await draftReply(r('{"body":" Baik, Bu. "}'), "pesan tersamar", "setuju")).toBe("Baik, Bu.");
  });
  it("menolak draf kosong atau JSON salah", async () => {
    await expect(draftReply(r('{"body":""}'), "x", "y")).rejects.toThrow();
    await expect(draftReply(r("bukan json"), "x", "y")).rejects.toThrow();
  });
});
