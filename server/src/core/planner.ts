import { advise, dayCapacityMinutes, ringStatus, type Advice, type Ring } from "./capacity.js";
import type { CalEvent } from "./calendar.js";
import { holidayOn, holidaysKnown } from "./holidays.js";
import { PARAMS } from "./params.js";
import type { UserSettings } from "./settings.js";
import { TZ_OFFSET, addDays, atLocal, localDate } from "./time.js";

/** Perencanaan deterministik (FR-CAL-02/03, FR-PLAN-01/02, FR-BAL-01..03, UC-27, UC-33). */
export interface PlanTask { id: string; title: string; dueAt?: Date; estMinutes?: number; priority: number }
export interface Slot { start: Date; end: Date }

const MIN = 60_000;
const minutes = (s: Slot) => Math.max(0, Math.round((+s.end - +s.start) / MIN));

export function findConflicts(events: CalEvent[]): [CalEvent, CalEvent][] {
  const busy = events.filter((e) => e.busy).sort((a, b) => +a.start - +b.start);
  const out: [CalEvent, CalEvent][] = [];
  for (let i = 0; i < busy.length; i++) {
    for (let j = i + 1; j < busy.length && busy[j]!.start < busy[i]!.end; j++) out.push([busy[i]!, busy[j]!]);
  }
  return out;
}

function subtract(free: Slot[], cut: Slot): Slot[] {
  return free.flatMap((f) => {
    if (cut.end <= f.start || cut.start >= f.end) return [f];
    const out: Slot[] = [];
    if (cut.start > f.start) out.push({ start: f.start, end: cut.start });
    if (cut.end < f.end) out.push({ start: cut.end, end: f.end });
    return out;
  });
}

/** Slot kosong pada satu tanggal lokal: waktu aktif dikurangi istirahat dan acara (dengan penyangga). */
export function freeSlots(date: string, events: CalEvent[], s: UserSettings, now: Date, bufferMin: number = PARAMS.slotBufferMin): Slot[] {
  const off = TZ_OFFSET[s.timezone];
  const start = new Date(Math.max(+atLocal(date, s.dayStartMin, off), +now));
  const end = atLocal(date, s.dayEndMin, off);
  if (start >= end) return [];
  let free: Slot[] = [{ start, end }];
  free = subtract(free, { start: atLocal(date, PARAMS.day.breakStartMin, off), end: atLocal(date, PARAMS.day.breakEndMin, off) });
  for (const e of events.filter((x) => x.busy)) {
    free = subtract(free, { start: new Date(+e.start - bufferMin * MIN), end: new Date(+e.end + bufferMin * MIN) });
  }
  return free.filter((x) => minutes(x) > 0);
}

export function capacityForDate(date: string, events: CalEvent[], s: UserSettings, now: Date): number {
  const free = freeSlots(date, events, s, now, 0).reduce((a, x) => a + minutes(x), 0);
  return dayCapacityMinutes({ activeMinutes: free, eventMinutes: 0, protectedMinutes: 0, breakMinutes: 0, holiday: !!holidayOn(date) });
}

export interface PeriodAssessment {
  from: string;
  until: string;
  capacity: number;
  load: number;
  flexibleMinutes: number;
  ring: Ring;
  holidays: string[];
  /** tugas tanpa estimasi tidak dihitung; wajib disebut agar saldo tidak menyesatkan */
  unestimated: string[];
  /** false bila periode melewati data libur yang tersedia */
  holidayDataComplete: boolean;
}

const isFlexible = (t: PlanTask, now: Date) => t.priority >= 3 && (!t.dueAt || +t.dueAt - +now > 72 * 3_600_000);

export function assessPeriod(now: Date, until: Date, events: CalEvent[], tasks: PlanTask[], s: UserSettings): PeriodAssessment {
  const off = TZ_OFFSET[s.timezone];
  const first = localDate(now, off);
  const last = localDate(until, off);
  let capacity = 0;
  const holidays: string[] = [];
  for (let d = first; d <= last; d = addDays(d, 1)) {
    const h = holidayOn(d);
    if (h) holidays.push(`${d} ${h.name}`);
    let cap = capacityForDate(d, events, s, now);
    // hari tenggat hanya dihitung sampai jam tenggat
    if (d === last && cap > 0) cap = capacityForDate(d, events, { ...s, dayEndMin: Math.min(s.dayEndMin, Math.max(s.dayStartMin, Math.floor((+until - +atLocal(d, 0, off)) / MIN))) }, now);
    capacity += cap;
  }
  const due = tasks.filter((t) => !t.dueAt || t.dueAt <= until);
  const load = due.reduce((a, t) => a + (t.estMinutes ?? 0), 0);
  const flexibleMinutes = due.filter((t) => isFlexible(t, now)).reduce((a, t) => a + (t.estMinutes ?? 0), 0);
  return {
    from: first, until: last, capacity, load, flexibleMinutes,
    ring: ringStatus(load, capacity), holidays,
    unestimated: due.filter((t) => !t.estMinutes).map((t) => t.title),
    holidayDataComplete: holidaysKnown(first) && holidaysKnown(last),
  };
}

/** "Terima atau Tolak?": angka dari kode, termasuk tanggal tawaran terdekat bila ditolak. */
export function adviseRequest(now: Date, dueAt: Date, newEstimate: number, events: CalEvent[], tasks: PlanTask[], s: UserSettings): Advice & { period: PeriodAssessment } {
  const period = assessPeriod(now, dueAt, events, tasks, s);
  let alternativeDate: string | undefined;
  const off = TZ_OFFSET[s.timezone];
  for (let k = 1; k <= 30; k++) {
    const date = addDays(period.until, k);
    const p = assessPeriod(now, atLocal(date, s.dayEndMin, off), events, tasks, s);
    if (p.capacity - p.load - newEstimate >= Math.round(p.capacity * PARAMS.safeBalanceRatio)) { alternativeDate = date; break; }
  }
  return {
    ...advise({ capacity: period.capacity, load: period.load, newEstimate, flexibleMinutes: period.flexibleMinutes, ...(alternativeDate ? { alternativeDate } : {}) }),
    period,
  };
}

export interface Block { taskId: string; title: string; start: Date; end: Date }
export interface DayPlan { date: string; holiday?: string; blocks: Block[]; unfit: { title: string; minutes: number }[]; unestimated: string[] }

/** Plan My Day: hanya usulan; penerapan ke kalender butuh persetujuan (FR-PLAN-03). */
export function planDay(date: string, now: Date, events: CalEvent[], tasks: PlanTask[], s: UserSettings, opts: { workOnHoliday?: boolean } = {}): DayPlan {
  const holiday = holidayOn(date)?.name;
  const plan: DayPlan = { date, blocks: [], unfit: [], unestimated: tasks.filter((t) => !t.estMinutes).map((t) => t.title), ...(holiday ? { holiday } : {}) };
  if (holiday && !opts.workOnHoliday) return plan;
  const slots = freeSlots(date, events, s, now);
  // anggaran harian mengikuti faktor produktivitas agar hari tidak diisi penuh
  let budget = Math.round(slots.reduce((a, x) => a + minutes(x), 0) * PARAMS.productivityFactor);
  const order = tasks
    .filter((t) => t.estMinutes)
    .sort((a, b) => a.priority - b.priority || (a.dueAt ? +a.dueAt : Infinity) - (b.dueAt ? +b.dueAt : Infinity));
  for (const t of order) {
    let left = t.estMinutes!;
    for (const slot of slots) {
      if (left <= 0 || budget <= 0) break;
      const size = Math.min(left, minutes(slot), budget);
      if (size < Math.min(PARAMS.minBlockMin, left)) continue;
      const end = new Date(+slot.start + size * MIN);
      plan.blocks.push({ taskId: t.id, title: t.title, start: slot.start, end });
      slot.start = new Date(+end + PARAMS.slotBufferMin * MIN);
      left -= size;
      budget -= size;
    }
    if (left > 0) plan.unfit.push({ title: t.title, minutes: left });
  }
  plan.blocks.sort((a, b) => +a.start - +b.start);
  return plan;
}
