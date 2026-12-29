import type { CalEvent } from "./calendar.js";
import { holidayOn } from "./holidays.js";
import { assessPeriod, findConflicts, type PeriodAssessment, type PlanTask } from "./planner.js";
import type { UserSettings } from "./settings.js";
import { TZ_OFFSET, addDays, atLocal, clock, humanDate, localDate, tzLabel } from "./time.js";

/** Daily Briefing teks dan suara (UC-03, FR-BRIEF-01). Seluruh isi dari kode, tanpa model. */
export interface Briefing {
  date: string;
  spoken: string;
  events: { title: string; time: string; isHost: boolean }[];
  conflicts: string[];
  dueTasks: string[];
  capacity: PeriodAssessment;
}

const RING = { green: "masih longgar", yellow: "mulai padat", red: "sudah penuh" } as const;

export function buildBriefing(now: Date, events: CalEvent[], tasks: PlanTask[], s: UserSettings, extra: { emailSpoken?: string; held?: string[] } = {}): Briefing {
  const off = TZ_OFFSET[s.timezone];
  const date = localDate(now, off);
  const dayEnd = atLocal(addDays(date, 1), 0, off);
  const today = events.filter((e) => e.end > now && e.start < dayEnd);
  const conflicts = findConflicts(today).map(([a, b]) => `${a.title} dan ${b.title} pukul ${clock(b.start, off)}`);
  const dueTasks = tasks.filter((t) => t.dueAt && t.dueAt < dayEnd).map((t) => t.title);
  const capacity = assessPeriod(now, atLocal(date, s.dayEndMin, off), events, tasks.filter((t) => t.dueAt && t.dueAt < dayEnd), s);

  const parts = [`${humanDate(date)}.`];
  const h = holidayOn(date);
  if (h) parts.push(`Hari ini ${h.name}.`);
  parts.push(today.length === 0 ? "Tidak ada acara tersisa hari ini." : `Ada ${today.length} acara: ${today.slice(0, 3).map((e) => `${e.title} pukul ${clock(e.start, off)} ${tzLabel(s.timezone)}`).join(", ")}${today.length > 3 ? `, dan ${today.length - 3} lainnya` : ""}.`);
  if (conflicts.length) parts.push(`Perhatian, ada jadwal bentrok: ${conflicts[0]}.`);
  if (dueTasks.length) parts.push(`${dueTasks.length} tugas jatuh tempo: ${dueTasks.slice(0, 3).join(", ")}${dueTasks.length > 3 ? ", dan lainnya" : ""}.`);
  if (dueTasks.length && !h) parts.push(capacity.capacity === 0 ? "Jam aktif hari ini sudah lewat." : `Waktu hari ini ${RING[capacity.ring]}.`);
  if (extra.held?.length) parts.push(`Pengingat yang saya tahan: ${extra.held.slice(0, 3).join(", ")}.`);
  if (extra.emailSpoken) parts.push(extra.emailSpoken);

  return {
    date, spoken: parts.join(" "),
    events: today.map((e) => ({ title: e.title, time: clock(e.start, off), isHost: e.isHost })),
    conflicts, dueTasks, capacity,
  };
}

/** Judul acara yang pengingatnya ditahan dalam 24 jam terakhir. */
export function heldTitles(held: { eventId: string }[], events: CalEvent[]): string[] {
  return [...new Set(held.map((h) => events.find((e) => e.id === h.eventId)?.title).filter((t): t is string => !!t))];
}
