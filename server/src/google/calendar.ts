import type { CalEvent, CalendarGateway, NewEvent } from "../core/calendar.js";
import type { GoogleAuth } from "./oauth.js";

const BASE = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
export interface GEvent {
  id: string; status?: string; summary?: string; description?: string; transparency?: string; hangoutLink?: string;
  conferenceData?: unknown; attachments?: unknown[];
  start?: { dateTime?: string; date?: string }; end?: { dateTime?: string; date?: string };
  organizer?: { self?: boolean };
  attendees?: { self?: boolean; responseStatus?: string }[];
}

export function toCalEvent(e: GEvent): CalEvent | null {
  if (e.status === "cancelled" || e.attendees?.some((a) => a.self && a.responseStatus === "declined")) return null;
  const allDay = !e.start?.dateTime;
  const start = new Date(e.start?.dateTime ?? `${e.start?.date}T00:00:00+07:00`);
  const end = new Date(e.end?.dateTime ?? `${e.end?.date}T00:00:00+07:00`);
  if (Number.isNaN(+start) || Number.isNaN(+end)) return null;
  return {
    id: e.id, title: e.summary ?? "(tanpa judul)", start, end,
    isHost: !!e.organizer?.self, attendeeCount: e.attendees?.length ?? 0,
    hasConference: !!(e.hangoutLink || e.conferenceData), hasDescription: !!e.description?.trim(), hasDocs: !!e.attachments?.length,
    busy: !allDay && e.transparency !== "transparent",
  };
}

export class GoogleCalendarGateway implements CalendarGateway {
  constructor(private auth: GoogleAuth) {}
  async listEvents(userId: string, from: Date, to: Date) {
    const q = new URLSearchParams({ singleEvents: "true", orderBy: "startTime", maxResults: "250", timeMin: from.toISOString(), timeMax: to.toISOString() });
    const r = (await this.auth.call(userId, `${BASE}?${q}`)) as { items?: GEvent[] } | null;
    return (r?.items ?? []).map(toCalEvent).filter((e): e is CalEvent => !!e);
  }
  async createEvent(userId: string, e: NewEvent) {
    const body = {
      summary: e.title, start: { dateTime: e.start.toISOString() }, end: { dateTime: e.end.toISOString() },
      ...(e.attendees?.length ? { attendees: e.attendees.map((email) => ({ email })) } : {}),
    };
    const r = (await this.auth.call(userId, `${BASE}?sendUpdates=${e.attendees?.length ? "all" : "none"}`, { method: "POST", body: JSON.stringify(body) })) as { id?: string } | null;
    if (!r?.id) throw new Error("Calendar tidak mengonfirmasi acara");
    return { id: r.id };
  }
  async updateEvent(userId: string, id: string, when: { start: Date; end: Date }) {
    const r = await this.auth.call(userId, `${BASE}/${encodeURIComponent(id)}?sendUpdates=all`, {
      method: "PATCH", body: JSON.stringify({ start: { dateTime: when.start.toISOString() }, end: { dateTime: when.end.toISOString() } }),
    });
    if (!r) throw new Error("acara tidak ditemukan");
  }
  async deleteEvent(userId: string, id: string) {
    const r = await this.auth.call(userId, `${BASE}/${encodeURIComponent(id)}?sendUpdates=all`, { method: "DELETE" });
    if (!r) throw new Error("acara tidak ditemukan");
  }
}
