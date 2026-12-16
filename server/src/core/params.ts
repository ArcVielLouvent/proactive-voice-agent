/**
 * Konfigurasi dan nilai awal (SRS Lampiran A).
 * Semua angka adalah NILAI AWAL USULAN (asumsi rekayasa, bukan hasil ukur)
 * dan harus dapat dikonfigurasi serta dikalibrasi saat pengembangan.
 */
export const PARAMS = {
  productivityFactor: 0.7,
  /** saldo aman = 15% dari kapasitas periode */
  safeBalanceRatio: 0.15,
  /** rasio beban/kapasitas: hijau <= 0.70, kuning <= 0.90, merah di atasnya */
  ring: { green: 0.7, yellow: 0.9 },
  urgency: { min: 0.4, emergency: 0.8 },
  interruptionBudget: { perHour: 2, perDay: 6 },
  dedupWindowHours: 24,
  snoozeMinutes: 30,
  escalationConfidence: 0.6,
  modelTimeoutMs: { U: 4000, P: 20000, B: 60000, BG: 120000 },
  circuit: { failures: 3, openMs: 60_000 },
  pendingExpiryMs: { voice: 60_000, popup: 15 * 60_000 },
  scanIntervalMinutes: 60,
  /** lead time pengingat meeting dalam menit sebelum mulai */
  reminderLeadMinutes: { host: [180, 60], attendee: [120] },
  reminderToleranceMs: 60_000,
  digest: { maxSeconds: 30, maxGroups: 3, wordsPerSecond: 2.5 },
  contextStack: { depth: 3, staleMs: 10 * 60_000 },
  listenWindowMs: 8000,
} as const;
