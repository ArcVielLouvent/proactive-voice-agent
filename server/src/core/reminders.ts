import { PARAMS } from "./params.js";

/** Pengingat berbasis waktu per event (FR-PRO-11 sampai 14, UC-10, UC-11). */
export type Role = "host" | "attendee";
export type ReminderStatus = "SCHEDULED" | "SHIFTED" | "HELD" | "CANCELLED";

export interface EventInfo {
  id: string;
  start: Date;
  isHost: boolean;
  cancelled?: boolean;
}

export interface Reminder {
  eventId: string;
  role: Role;
  leadMinutes: number;
  fireAt: Date;
  status: ReminderStatus;
}

export interface QuietHours {
  /** menit sejak tengah malam, waktu lokal pengguna */
  startMin: number;
  endMin: number;
  /** selisih zona waktu pengguna terhadap UTC dalam menit (WIB = 420) */
  tzOffsetMin: number;
}

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const MARGIN_MIN = 15;

function localMinutes(d: Date, tz: number): number {
  const m = Math.floor(d.getTime() / MIN) + tz;
  return ((m % 1440) + 1440) % 1440;
}

function isQuiet(d: Date, q: QuietHours): boolean {
  const m = localMinutes(d, q.tzOffsetMin);
  return q.startMin <= q.endMin ? m >= q.startMin && m < q.endMin : m >= q.startMin || m < q.endMin;
}

/** Pindahkan ke akhir jam tenang bila masih sebelum event dengan margin; jika tidak, ke malam sebelumnya. */
function shiftOutOfQuiet(fire: Date, start: Date, q: QuietHours): { at: Date; status: ReminderStatus } {
  const fm = localMinutes(fire, q.tzOffsetMin);
  // akhir jam tenang berikutnya setelah fire
  const untilEnd = ((q.endMin - fm) + 1440) % 1440;
  const afterQuiet = new Date(fire.getTime() + untilEnd * MIN);
  if (afterQuiet.getTime() <= start.getTime() - MARGIN_MIN * MIN) return { at: afterQuiet, status: "SHIFTED" };
  // mundur ke awal jam tenang (malam sebelumnya), 1 menit sebelum mulai tenang
  const backMin = ((fm - q.startMin) + 1440) % 1440;
  const evening = new Date(fire.getTime() - (backMin + 1) * MIN);
  if (!isQuiet(evening, q)) return { at: evening, status: "SHIFTED" };
  return { at: fire, status: "HELD" };
}

export function planReminders(e: EventInfo, q: QuietHours, now: Date): Reminder[] {
  const role: Role = e.isHost ? "host" : "attendee";
  if (e.cancelled) return [];
  const leads = PARAMS.reminderLeadMinutes[role] as readonly number[];
  const out: Reminder[] = [];
  for (const lead of leads) {
    const fire = new Date(e.start.getTime() - lead * MIN);
    if (fire.getTime() <= now.getTime()) continue; // sudah lewat
    if (isQuiet(fire, q)) {
      const s = shiftOutOfQuiet(fire, e.start, q);
      out.push({ eventId: e.id, role, leadMinutes: lead, fireAt: s.at, status: s.status });
    } else {
      out.push({ eventId: e.id, role, leadMinutes: lead, fireAt: fire, status: "SCHEDULED" });
    }
  }
  // buang duplikat waktu (dua pengingat yang bergeser ke waktu sama)
  const seen = new Set<number>();
  return out.filter((r) => (seen.has(r.fireAt.getTime()) ? false : (seen.add(r.fireAt.getTime()), true)));
}

export interface Diff {
  create: Reminder[];
  cancel: Reminder[];
}

/** Jadwalkan ulang saat event berubah: bandingkan pengingat lama dan rencana baru. */
export function reconcile(existing: Reminder[], planned: Reminder[]): Diff {
  const key = (r: Reminder) => `${r.leadMinutes}@${r.fireAt.getTime()}`;
  const have = new Map(existing.map((r) => [key(r), r]));
  const want = new Map(planned.map((r) => [key(r), r]));
  return {
    create: planned.filter((r) => !have.has(key(r))),
    cancel: existing.filter((r) => !want.has(key(r))),
  };
}

export { DAY };
