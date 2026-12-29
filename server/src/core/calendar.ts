/** Kalender di balik antarmuka: Google Calendar untuk akun nyata, tiruan untuk demo dan uji (FR-CAL-01, 05). */
export interface CalEvent {
  id: string;
  title: string;
  start: Date;
  end: Date;
  isHost: boolean;
  attendeeCount: number;
  hasConference: boolean;
  hasDescription: boolean;
  hasDocs: boolean;
  /** false untuk acara "free/transparent" atau sepanjang hari */
  busy: boolean;
}
export interface NewEvent { title: string; start: Date; end: Date; attendees?: string[] }
export interface CalendarGateway {
  listEvents(userId: string, from: Date, to: Date): Promise<CalEvent[]>;
  createEvent(userId: string, e: NewEvent): Promise<{ id: string }>;
  updateEvent(userId: string, id: string, when: { start: Date; end: Date }): Promise<void>;
  deleteEvent(userId: string, id: string): Promise<void>;
}

export class FakeCalendarGateway implements CalendarGateway {
  private events = new Map<string, CalEvent[]>();
  private n = 0;
  add(userId: string, e: CalEvent) {
    this.events.set(userId, [...(this.events.get(userId) ?? []), e]);
  }
  async listEvents(userId: string, from: Date, to: Date) {
    return (this.events.get(userId) ?? []).filter((e) => e.end > from && e.start < to).sort((a, b) => +a.start - +b.start);
  }
  async createEvent(userId: string, e: NewEvent) {
    const id = `evt-new-${++this.n}`;
    this.add(userId, { id, title: e.title, start: e.start, end: e.end, isHost: true, attendeeCount: e.attendees?.length ?? 0, hasConference: false, hasDescription: false, hasDocs: false, busy: true });
    return { id };
  }
  async updateEvent(userId: string, id: string, when: { start: Date; end: Date }) {
    const e = this.events.get(userId)?.find((x) => x.id === id);
    if (!e) throw new Error("acara tidak ditemukan");
    Object.assign(e, when);
  }
  async deleteEvent(userId: string, id: string) {
    const list = this.events.get(userId) ?? [];
    if (!list.some((x) => x.id === id)) throw new Error("acara tidak ditemukan");
    this.events.set(userId, list.filter((x) => x.id !== id));
  }
}
