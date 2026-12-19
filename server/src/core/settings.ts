import type { ApprovalSettings } from "./policy.js";

/** Saklar pengguna (SRS FR-VOICE-12, FR-REPLY-01). Disimpan pada tabel preferences. */
export interface UserSettings extends ApprovalSettings {
  voiceEnabled: boolean;
  replyDraftingEnabled: boolean;
}

export const DEFAULT_SETTINGS: UserSettings = { voiceEnabled: true, replyDraftingEnabled: true };

export class FeatureDisabledError extends Error {
  constructor(public feature: "voice" | "replyDrafting") {
    super(`Fitur ${feature} dimatikan pengguna`);
  }
}

/** Draf dan kirim balasan hanya boleh dijalankan bila pengguna menyalakannya. */
export function assertReplyDraftingEnabled(s: UserSettings): void {
  if (!s.replyDraftingEnabled) throw new FeatureDisabledError("replyDrafting");
}
