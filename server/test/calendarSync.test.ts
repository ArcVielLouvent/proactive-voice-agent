import { describe, it, expect } from "vitest";
import { CalendarSync } from "../src/worker/calendarSync.js";
import { InMemoryReminderStore } from "../src/worker/reminderStore.js";
import { FakeSink } from "../src/worker/reminderService.js";
import { FakeCalendarGateway, type CalEvent } from "../src/core/calendar.js";
import { DEFAULT_SETTINGS } from "../src/core/settings.js";

const at = (hm: string) => new Date(`2027-01-11T${hm}:00+07:00`);
const event: CalEvent = { id: "e1", title: "Rapat", start: at("14:00"), end: at("15:00"), isHost: false, attendeeCount: 3, hasConference: false, hasDescription: true, hasDocs: true, busy: true };

function setup() {
  let now = at("08:00");
  const calendar = new FakeCalendarGateway();
  calendar.add("u1", event);
  const sink = new FakeSink();
  const sync = new CalendarSync({ store: new InMemoryReminderStore(), calendar, settings: async () => DEFAULT_SETTINGS, sink, now: () => now });
  return { sync, sink, calendar, go: (hm: string) => (now = at(hm)) };
}

describe("sinkron kalender ke pengingat", () => {
  it("peserta diingatkan 2 jam sebelum, sekali saja", async () => {
    const { sync, sink, go } = setup();
    await sync.syncUser("u1", at("08:00"));
    await sync.syncUser("u1", at("08:00"));
    await sync.service.tick(go("11:59"));
    expect(sink.sent).toHaveLength(0);
    await sync.service.tick(go("12:00"));
    await sync.service.tick(go("12:01"));
    expect(sink.sent).toHaveLength(1);
    expect(sink.sent[0]!.n.body).toContain("pukul 14.00");
  });
  it("acara yang hilang dari kalender tidak diingatkan", async () => {
    const { sync, sink, calendar, go } = setup();
    await sync.syncUser("u1", at("08:00"));
    (calendar as unknown as { events: Map<string, CalEvent[]> }).events.set("u1", []);
    await sync.service.tick(go("12:00"));
    expect(sink.sent).toHaveLength(0);
  });
  it("gagal kirim tidak menandai terkirim; dicoba lagi", async () => {
    const { sync, sink, go } = setup();
    await sync.syncUser("u1", at("08:00"));
    const real = sink.send.bind(sink);
    sink.send = async () => { throw new Error("FCM mati"); };
    expect((await sync.service.tick(go("12:00"))).delivered).toBe(0);
    sink.send = real;
    expect((await sync.service.tick(go("12:01"))).delivered).toBe(1);
  });
});
