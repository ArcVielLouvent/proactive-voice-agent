import { describe, it, expect } from "vitest";
import { generateKeyPairSync } from "node:crypto";
import { GoogleAuth } from "../src/google/oauth.js";
import { GmailGateway, buildMime, parseAddress } from "../src/google/gmail.js";
import { GoogleCalendarGateway, toCalEvent } from "../src/google/calendar.js";
import { FcmSink } from "../src/google/fcm.js";
import { SecretBox } from "../src/core/crypto.js";
import { MemoryAccountStore } from "../src/db/stores.js";

/** Google ditiru di tingkat HTTP: bentuk permintaan diuji, layanan asli BELUM. */
async function setup(route: (url: string, init?: RequestInit) => unknown) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fetchFn = (async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: String(url), ...(init ? { init } : {}) });
    const body = String(url).startsWith("https://oauth2.googleapis.com/token") ? { access_token: "akses", expires_in: 3600 } : route(String(url), init);
    return new Response(JSON.stringify(body), { status: 200 });
  }) as typeof fetch;
  const accounts = new MemoryAccountStore();
  const box = new SecretBox("k".repeat(32));
  await accounts.saveTokens({ userId: "u1", googleSub: "s", refreshTokenEnc: box.seal("refresh", "u1"), scopes: "" });
  return { auth: new GoogleAuth({ clientId: "c", clientSecret: "s" }, accounts, box, fetchFn), calls, fetchFn };
}

describe("Gmail", () => {
  const message = {
    id: "g1", threadId: "t1", snippet: "Kirim revisi ya &amp; laporan", labelIds: ["IMPORTANT"], internalDate: "1000",
    payload: { headers: [{ name: "From", value: '"Bu Rina" <rina@a.example>' }, { name: "Subject", value: "Revisi" }, { name: "Message-ID", value: "<abc@a.example>" }] },
  };
  it("membaca pengirim, subjek, dan tanda penting", async () => {
    const { auth } = await setup(() => message);
    expect(await new GmailGateway(auth).getMessage("u1", "g1")).toMatchObject({ senderName: "Bu Rina", senderAddress: "rina@a.example", important: true, snippet: "Kirim revisi ya & laporan" });
  });
  it("mengirim balasan pada utas yang sama", async () => {
    const { auth, calls } = await setup((url) => (url.endsWith("/messages/send") ? { id: "s1" } : message));
    await new GmailGateway(auth).send("u1", { to: ["rina@a.example"], cc: [], bcc: [], subject: "Re: Revisi", body: "Baik Bu", inReplyToId: "g1" });
    const sent = JSON.parse(String(calls.at(-1)!.init!.body)) as { raw: string; threadId: string };
    const mime = Buffer.from(sent.raw, "base64url").toString();
    expect(sent.threadId).toBe("t1");
    expect(mime).toContain("In-Reply-To: <abc@a.example>");
    expect(mime).toContain(Buffer.from("Baik Bu").toString("base64"));
  });
  it("CR/LF di subjek atau alamat tidak bisa menyisipkan header", () => {
    const mime = buildMime({ to: ["a@b.example\r\nBcc: jahat@x.example"], cc: [], bcc: [], subject: "x\r\nBcc: jahat@x.example", body: "y", inReplyToId: "1" });
    expect(mime.split("\r\n").some((l) => l.startsWith("Bcc:"))).toBe(false);
  });
  it("alamat tidak jelas menjadi kosong sehingga balasan diblokir", () => {
    expect(parseAddress("Seseorang").address).toBe("");
  });
});

describe("Calendar", () => {
  it("memetakan peran, konferensi, dan mengabaikan acara yang ditolak", () => {
    const base = { id: "e", start: { dateTime: "2027-01-11T10:00:00+07:00" }, end: { dateTime: "2027-01-11T11:00:00+07:00" } };
    expect(toCalEvent({ ...base, organizer: { self: true }, hangoutLink: "https://meet.example" })).toMatchObject({ isHost: true, hasConference: true, busy: true });
    expect(toCalEvent({ ...base, attendees: [{ self: true, responseStatus: "declined" }] })).toBeNull();
    expect(toCalEvent({ id: "h", start: { date: "2027-01-11" }, end: { date: "2027-01-12" } })).toMatchObject({ busy: false });
  });
  it("membuat acara; undangan dikirim hanya bila ada peserta", async () => {
    const { auth, calls } = await setup(() => ({ id: "new" }));
    const g = new GoogleCalendarGateway(auth);
    const e = { title: "x", start: new Date("2027-01-11T10:00:00Z"), end: new Date("2027-01-11T11:00:00Z") };
    await g.createEvent("u1", e);
    expect(calls.at(-1)!.url).toContain("sendUpdates=none");
    await g.createEvent("u1", { ...e, attendees: ["a@b.example"] });
    expect(calls.at(-1)!.url).toContain("sendUpdates=all");
  });
});

describe("FCM", () => {
  it("mengirim pesan data ke tiap perangkat; tanpa perangkat dianggap gagal", async () => {
    const { calls, fetchFn } = await setup(() => ({}));
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
    const sa = { client_email: "a@p.iam.example", private_key: privateKey, project_id: "p" };
    await new FcmSink(sa, async () => ["t1", "t2"], fetchFn).send("u1", { channel: "normal" as never, title: "Rapat", body: "1 jam lagi" });
    expect(calls.filter((c) => c.url.includes("messages:send"))).toHaveLength(2);
    await expect(new FcmSink(sa, async () => [], fetchFn).send("u1", { channel: "normal" as never, title: "a", body: "b" })).rejects.toThrow();
  });
});
