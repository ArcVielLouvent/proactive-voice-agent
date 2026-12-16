import { describe, it, expect } from "vitest";
import { applyDecision, assertExecutable, createPending, ExecutionLedger, requiresApproval } from "../src/core/policy.js";

const mk = (tier: "R0" | "R1" | "R2" | "R3", now = 1000) =>
  createPending({ id: "a1", tier, kind: "send", readback: "Kirim email", idempotencyKey: "k1", now });

describe("persetujuan lisan", () => {
  it("R0 tidak butuh persetujuan; R3 butuh suara dan pop-up", () => {
    expect(requiresApproval("R0")).toEqual([]);
    expect(requiresApproval("R2")).toEqual(["voice"]);
    expect(requiresApproval("R3")).toEqual(["voice", "popup"]);
  });
  it("R2: setuju lisan langsung APPROVED", () => {
    const a = applyDecision(mk("R2"), "voice", "approve", 2000);
    expect(a.status).toBe("APPROVED");
  });
  it("R3: setuju lisan belum cukup, perlu pop-up", () => {
    let a = applyDecision(mk("R3"), "voice", "approve", 2000);
    expect(a.status).toBe("AWAITING_POPUP");
    expect(() => assertExecutable(a, 2100)).toThrow();
    a = applyDecision(a, "popup", "approve", 3000);
    expect(a.status).toBe("APPROVED");
  });
  it("jawaban ambigu tidak pernah menyetujui", () => {
    const a = applyDecision(mk("R2"), "voice", "ambiguous", 2000);
    expect(a.status).toBe("AWAITING_VOICE");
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
  it("pop-up sebelum persetujuan lisan diabaikan", () => {
    expect(applyDecision(mk("R3"), "popup", "approve", 2000).status).toBe("AWAITING_VOICE");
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
