import { describe, it, expect } from "vitest";
import { assertReplyDraftingEnabled, DEFAULT_SETTINGS, FeatureDisabledError } from "../src/core/settings.js";

describe("saklar pengguna", () => {
  it("bawaan: suara dan draf balasan menyala", () => {
    expect(DEFAULT_SETTINGS).toMatchObject({ voiceEnabled: true, replyDraftingEnabled: true });
    expect(() => assertReplyDraftingEnabled(DEFAULT_SETTINGS)).not.toThrow();
  });
  it("draf dan kirim balasan ditolak saat dimatikan", () => {
    expect(() => assertReplyDraftingEnabled({ ...DEFAULT_SETTINGS, replyDraftingEnabled: false })).toThrow(FeatureDisabledError);
  });
});
