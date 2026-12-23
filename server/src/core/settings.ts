import type { ApprovalSettings } from "./policy.js";
import { PARAMS } from "./params.js";
import type { TimeZone } from "./time.js";

/** Saklar pengguna (SRS FR-VOICE-12, FR-REPLY-01). Disimpan pada tabel preferences. */
export interface UserSettings extends ApprovalSettings {
  voiceEnabled: boolean;
  replyDraftingEnabled: boolean;
  timezone: TimeZone;
  /** waktu aktif harian, menit sejak tengah malam waktu lokal */
  dayStartMin: number;
  dayEndMin: number;
}

export const DEFAULT_SETTINGS: UserSettings = {
  voiceEnabled: true, replyDraftingEnabled: true,
  timezone: "Asia/Jakarta", dayStartMin: PARAMS.day.startMin, dayEndMin: PARAMS.day.endMin,
};

export class FeatureDisabledError extends Error {
  constructor(public feature: "voice" | "replyDrafting") {
    super(`Fitur ${feature} dimatikan pengguna`);
  }
}

/** Draf dan kirim balasan hanya boleh dijalankan bila pengguna menyalakannya. */
export function assertReplyDraftingEnabled(s: UserSettings): void {
  if (!s.replyDraftingEnabled) throw new FeatureDisabledError("replyDrafting");
}
