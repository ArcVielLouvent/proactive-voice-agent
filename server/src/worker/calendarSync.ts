import { ReminderService, type NotificationSink } from "./reminderService.js";
import type { ReminderStore } from "./reminderStore.js";
import type { CalEvent, CalendarGateway } from "../core/calendar.js";
import type { UserSettings } from "../core/settings.js";
import { TZ_OFFSET } from "../core/time.js";

/** Menghubungkan kalender nyata ke pengingat: jadwalkan, pindahkan, dan siapkan teks (FR-PRO-11, 12). */
export class CalendarSync {
  readonly service: ReminderService;
  private events = new Map<string, Map<string, CalEvent>>();
  private settings = new Map<string, UserSettings>();
  private usage = new Map<string, number[]>();

  constructor(private d: { store: ReminderStore; calendar: CalendarGateway; settings: (u: string) => Promise<UserSettings>; sink: NotificationSink; now?: () => Date }) {
    const quiet = (u: string) => {
      const s = this.settings.get(u);
      return { startMin: 22 * 60, endMin: 6 * 60, tzOffsetMin: s ? TZ_OFFSET[s.timezone] : 420 };
    };
    this.service = new ReminderService({
      store: d.store,
      sink: {
        send: async (u, n) => {
          await d.sink.send(u, n);
          this.usage.set(u, [...(this.usage.get(u) ?? []), +this.now()]);
        },
      },
      meta: {
        // selalu baca ulang kalender saat jatuh tempo: acara yang dibatalkan tidak boleh diingatkan
        get: async (u, id) => {
          await this.load(u, this.now());
          const e = this.events.get(u)?.get(id);
          return e ? { title: e.title, start: e.start, isHost: e.isHost, hasDescription: e.hasDescription, hasDocs: e.hasDocs, attendeeCount: e.attendeeCount, hasPrepTask: false } : null;
        },
      },
      users: (u) => ({
        quiet: quiet(u),
        gate: () => {
          const q = quiet(u);
          const t = +this.now();
          const sent = (this.usage.get(u) ?? []).filter((x) => t - x < 86_400_000);
          return {
            minutesIntoDay: (((Math.floor(t / 60_000) + q.tzOffsetMin) % 1440) + 1440) % 1440, quiet: q,
            mode: { focus: false, call: false, dnd: false }, // diketahui HP; diterapkan di aplikasi
            usedThisHour: sent.filter((x) => t - x < 3_600_000).length, usedToday: sent.length, voiceAllowed: false,
          };
        },
      }),
    });
  }

  private now() { return this.d.now ? this.d.now() : new Date(); }

  private async load(userId: string, now: Date) {
    this.settings.set(userId, await this.d.settings(userId));
    const list = await this.d.calendar.listEvents(userId, now, new Date(+now + 48 * 3_600_000));
    this.events.set(userId, new Map(list.map((e) => [e.id, e])));
  }

  async syncUser(userId: string, now: Date) {
    const before = new Set(this.events.get(userId)?.keys() ?? []);
    await this.load(userId, now);
    const current = this.events.get(userId)!;
    for (const e of current.values()) await this.service.syncEvent(userId, { id: e.id, start: e.start, isHost: e.isHost }, now);
    for (const id of before) if (!current.has(id)) await this.service.syncEvent(userId, { id, start: now, isHost: false, cancelled: true }, now);
  }
}
