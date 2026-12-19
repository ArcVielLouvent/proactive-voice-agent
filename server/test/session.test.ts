import { describe, it, expect } from "vitest";
import { Session } from "../src/api/session.js";
import { createPending } from "../src/core/policy.js";
import { ClientMessage } from "../src/api/messages.js";

describe("sesi", () => {
  it("barge-in menghentikan bicara dan menyimpan item terpotong", () => {
    const s = new Session(() => 0);
    s.handle({ type: "session.start" });
    s.startSpeaking({ id: "r1", title: "laporan awal", sentences: ["a", "b", "c"] });
    const out = s.handle({ type: "barge_in", sentencesSpoken: 1 });
    expect(out).toEqual([{ type: "state.change", state: "listening" }]);
    expect(s.stack.size).toBe(1);
  });
  it("jawaban lisan ambigu memicu pertanyaan ulang, bukan persetujuan", () => {
    const s = new Session(() => 1000);
    s.pending.set("a1", createPending({ id: "a1", tier: "R2", kind: "k", readback: "r", idempotencyKey: "i", now: 0 }));
    const out = s.handle({ type: "approval.voice", actionId: "a1", decision: "ambiguous" });
    expect(out[0]).toMatchObject({ type: "assistant.sentence" });
    expect(s.pending.get("a1")!.status).toBe("AWAITING_FIRST");
  });
  it("R3 melewati dua tahap", () => {
    const s = new Session(() => 1000);
    s.pending.set("a2", createPending({ id: "a2", tier: "R3", kind: "send", readback: "r", idempotencyKey: "i2", now: 0 }));
    expect(s.handle({ type: "approval.voice", actionId: "a2", decision: "approve" })[0]).toMatchObject({ status: "AWAITING_FINAL" });
    expect(s.handle({ type: "approval.popup", actionId: "a2", decision: "approve" })[0]).toMatchObject({ status: "APPROVED" });
  });
  it("skema pesan menolak tipe tak dikenal", () => {
    expect(ClientMessage.safeParse({ type: "hack" }).success).toBe(false);
    expect(ClientMessage.safeParse({ type: "session.start" }).success).toBe(true);
  });
});
