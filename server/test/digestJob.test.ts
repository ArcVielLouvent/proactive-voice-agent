import { describe, it, expect } from "vitest";
import { DigestJob, InMemoryBriefingQueue } from "../src/worker/digestJob.js";
import { FakeSink } from "../src/worker/reminderService.js";
import type { EmailMeta } from "../src/core/digest.js";

const gate = { minutesIntoDay: 10 * 60, quiet: { startMin: 22 * 60, endMin: 6 * 60 }, mode: { focus: false, call: false, dnd: false }, usedThisHour: 0, usedToday: 0, voiceAllowed: false };
const ctx = (over = {}) => ({ userId: "u1", now: new Date("2026-12-21T03:00:00Z"), sinceIso: null, syncToken: null, quiet: { startMin: 1320, endMin: 360, tzOffsetMin: 420 }, gate, ...over });
const mails = (e: EmailMeta[]) => ({ newEmails: async () => e });

describe("digest email terjadwal", () => {
  it("ada email penting: pengiriman berisi jumlah dan pengirim, tanpa isi email", async () => {
    const sink = new FakeSink(); const briefing = new InMemoryBriefingQueue();
    const job = new DigestJob({ mail: mails([{ id: "1", sender: "Bu Rina", important: true }, { id: "2", sender: "Promo", important: false }]), sink, briefing });
    expect(await job.run(ctx())).toBe("DELIVERED");
    expect(sink.sent[0]!.n.body).toContain("2 email baru");
    expect(sink.sent[0]!.n.body).toContain("Bu Rina");
    expect(sink.sent[0]!.n.title).toBe("2 email baru");
  });
  it("tidak ada yang penting: tidak berbicara, masuk Daily Briefing", async () => {
    const sink = new FakeSink(); const briefing = new InMemoryBriefingQueue();
    const job = new DigestJob({ mail: mails([{ id: "1", sender: "Promo", important: false }]), sink, briefing });
    expect(await job.run(ctx())).toBe("HELD");
    expect(sink.sent).toHaveLength(0);
    const queued = await briefing.drain("u1");
    expect(queued).toHaveLength(1);
    expect(queued[0]!.total).toBe(1);
    expect(await briefing.drain("u1")).toHaveLength(0);
  });
  it("mode fokus menunda; tanpa email tidak melakukan apa pun", async () => {
    const sink = new FakeSink(); const briefing = new InMemoryBriefingQueue();
    const important = mails([{ id: "1", sender: "Bu Rina", important: true }]);
    const focusCtx = ctx({ gate: { ...gate, mode: { ...gate.mode, focus: true } } });
    expect(await new DigestJob({ mail: important, sink, briefing }).run(focusCtx)).toBe("DEFERRED");
    expect(sink.sent).toHaveLength(0);
    expect(await new DigestJob({ mail: mails([]), sink, briefing }).run(ctx())).toBe("NONE");
  });
  it("banyak email: laporan tetap dalam anggaran durasi", async () => {
    const sink = new FakeSink();
    const many: EmailMeta[] = Array.from({ length: 60 }, (_, i) => ({ id: String(i), sender: `Pengirim ${i % 15}`, important: i % 7 === 0 }));
    await new DigestJob({ mail: mails(many), sink, briefing: new InMemoryBriefingQueue() }).run(ctx());
    expect(sink.sent[0]!.n.body.split(/\s+/).length / 2.5).toBeLessThanOrEqual(30);
  });
});
