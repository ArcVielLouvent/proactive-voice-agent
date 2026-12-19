import { describe, it, expect } from "vitest";
import { allowedChannels, applyDecision, assertExecutable, createPending, ExecutionLedger, requiredConfirmations } from "../src/core/policy.js";

const mk = (tier: "R0" | "R1" | "R2" | "R3", now = 1000) =>
  createPending({ id: "a1", tier, kind: "send", readback: "Kirim email", idempotencyKey: "k1", now });

describe("persetujuan lisan", () => {
  it("R0 tidak butuh persetujuan; R1 dan R2 satu; R3 dua konfirmasi", () => {
    expect(requiredConfirmations("R0")).toBe(0);
    expect(requiredConfirmations("R1")).toBe(1);
    expect(requiredConfirmations("R2")).toBe(1);
    expect(requiredConfirmations("R3")).toBe(2);
  });
  it("saluran: konfirmasi pertama suara atau layar; tahap akhir selalu layar", () => {
    expect(allowedChannels("first", { voiceEnabled: true })).toEqual(["voice", "popup"]);
    expect(allowedChannels("first", { voiceEnabled: false })).toEqual(["popup"]);
    expect(allowedChannels("final", { voiceEnabled: true })).toEqual(["popup"]);
  });
  it("R2: setuju lisan langsung APPROVED", () => {
    const a = applyDecision(mk("R2"), "voice", "approve", 2000);
    expect(a.status).toBe("APPROVED");
  });
  it("R3: setuju lisan belum cukup, perlu ketukan akhir di layar", () => {
    let a = applyDecision(mk("R3"), "voice", "approve", 2000);
    expect(a.status).toBe("AWAITING_FINAL");
    expect(() => assertExecutable(a, 2100)).toThrow();
    a = applyDecision(a, "popup", "approve", 3000);
    expect(a.status).toBe("APPROVED");
  });
  it("jawaban ambigu tidak pernah menyetujui", () => {
    const a = applyDecision(mk("R2"), "voice", "ambiguous", 2000);
    expect(a.status).toBe("AWAITING_FIRST");
    expect(a.needsReask).toBe(true);
    expect(() => assertExecutable(a, 2100)).toThrow();
  });
  it("kedaluwarsa tidak pernah dieksekusi", () => {
    const a = applyDecision(mk("R2", 0), "voice", "approve", 61_000);
    expect(a.status).toBe("EXPIRED");
    expect(() => assertExecutable(a, 61_001)).toThrow();
  });
  it("menolak mengakhiri aksi", () => {
    expect(applyDecision(mk("R3"), "voice", "reject", 2000).status).toBe("REJECTED");
  });
  it("R3 lewat dua ketukan layar tanpa suara sama sekali (saklar suara mati)", () => {
    const off = { voiceEnabled: false };
    let a = applyDecision(mk("R3"), "voice", "approve", 2000, off);
    expect(a.status).toBe("AWAITING_FIRST"); // suara diabaikan saat dimatikan
    a = applyDecision(a, "popup", "approve", 2100, off);
    expect(a.status).toBe("AWAITING_FINAL");
    a = applyDecision(a, "popup", "approve", 2200, off);
    expect(a.status).toBe("APPROVED");
  });
  it("tahap akhir R3 tidak dapat disetujui dengan ucapan", () => {
    let a = applyDecision(mk("R3"), "popup", "approve", 2000);
    expect(a.status).toBe("AWAITING_FINAL");
    a = applyDecision(a, "voice", "approve", 2100);
    expect(a.status).toBe("AWAITING_FINAL");
    expect(() => assertExecutable(a, 2200)).toThrow();
  });
  it("idempoten: kunci yang sama tidak dieksekusi dua kali", () => {
    const a = applyDecision(mk("R2"), "voice", "approve", 2000);
    const ledger = new ExecutionLedger();
    let n = 0;
    expect(ledger.run(a, 2100, () => ++n)).toBe(1);
    expect(ledger.run(a, 2200, () => ++n)).toBe("ALREADY_EXECUTED");
    expect(n).toBe(1);
  });
});
