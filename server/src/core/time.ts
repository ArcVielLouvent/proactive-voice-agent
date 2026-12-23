/** Zona waktu Indonesia (FR-LOC-01). Indonesia tidak memakai DST sehingga selisih tetap aman. */
export const TZ_OFFSET = { "Asia/Jakarta": 420, "Asia/Makassar": 480, "Asia/Jayapura": 540 } as const;
export type TimeZone = keyof typeof TZ_OFFSET;
export const isTimeZone = (x: unknown): x is TimeZone => typeof x === "string" && x in TZ_OFFSET;
export const tzLabel = (tz: TimeZone) => ({ "Asia/Jakarta": "WIB", "Asia/Makassar": "WITA", "Asia/Jayapura": "WIT" })[tz];

const MIN = 60_000;
const DAY = 1440 * MIN;
/** tanggal lokal "YYYY-MM-DD" */
export const localDate = (d: Date, off: number) => new Date(d.getTime() + off * MIN).toISOString().slice(0, 10);
/** instant untuk menit ke-`minutes` pada tanggal lokal */
export const atLocal = (date: string, minutes: number, off: number) => new Date(Date.parse(`${date}T00:00:00Z`) + (minutes - off) * MIN);
export const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
export const clock = (d: Date, off: number) => new Date(d.getTime() + off * MIN).toISOString().slice(11, 16).replace(":", ".");
const DAYS = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
const MONTHS = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
export function humanDate(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  return `${DAYS[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}
