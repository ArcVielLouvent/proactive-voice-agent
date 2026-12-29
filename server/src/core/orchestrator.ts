import { z } from "zod";
import type { ModelRouter } from "./router.js";
import { parseModelJson } from "./extract.js";
import { mask } from "./privacy.js";
import type { ActionService } from "./actions.js";
import type { CalEvent, CalendarGateway } from "./calendar.js";
import type { MailGateway, MailSummary } from "./mail.js";
import { RecipientBlockedError, draftReply, type ReplyService } from "./reply.js";
import { FeatureDisabledError, type UserSettings } from "./settings.js";
import { adviseRequest, findConflicts, planDay } from "./planner.js";
import { buildBriefing, heldTitles } from "./briefing.js";
import type { ReminderStore } from "../worker/reminderStore.js";
import { buildDigest } from "./digest.js";
import { PARAMS } from "./params.js";
import { TZ_OFFSET, addDays, atLocal, clock, humanDate, localDate, tzLabel } from "./time.js";
import type { CommitmentRepo } from "../db/repo.js";
import type { ServerMessage } from "../api/messages.js";

/**
 * Perintah bebas berbahasa Indonesia (FR-LOC-05): model hanya MEMILIH alat dan mengisi argumen;
 * semua angka, penerima, dan eksekusi ditentukan kode. Tanpa daftar kata kunci.
 */
const iso = z.string().datetime({ offset: true });
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const ToolCall = z.discriminatedUnion("tool", [
  z.object({ tool: z.literal("briefing") }),
  z.object({ tool: z.literal("schedule"), date: date.optional() }),
  z.object({ tool: z.literal("email_digest") }),
  z.object({ tool: z.literal("email_detail"), sender: z.string().min(1).max(120) }),
  z.object({ tool: z.literal("list_commitments"), direction: z.enum(["saya", "mereka"]).optional() }),
  z.object({ tool: z.literal("advice"), estimateMinutes: z.number().int().min(1).max(10_000), dueIso: iso }),
  z.object({ tool: z.literal("plan_day"), date: date.optional() }),
  z.object({ tool: z.literal("add_task"), title: z.string().min(1).max(200), dueIso: iso.optional(), estimateMinutes: z.number().int().min(1).max(1440).optional(), priority: z.number().int().min(1).max(3).optional() }),
  z.object({ tool: z.literal("create_event"), title: z.string().min(1).max(200), startIso: iso, durationMinutes: z.number().int().min(5).max(1440), attendees: z.array(z.string().email()).max(20).optional() }),
  z.object({ tool: z.literal("move_event"), title: z.string().min(1).max(200), startIso: iso, durationMinutes: z.number().int().min(5).max(1440).optional() }),
  z.object({ tool: z.literal("cancel_event"), title: z.string().min(1).max(200), date: date.optional() }),
  z.object({ tool: z.literal("reply"), sender: z.string().min(1).max(120), intent: z.string().min(1).max(1000) }),
  z.object({ tool: z.literal("end_session") }),
  z.object({ tool: z.literal("ask"), question: z.string().min(1).max(300) }),
]);
export type ToolCall = z.infer<typeof ToolCall>;

const SYSTEM = [
  "Kamu pengarah alat untuk asisten pribadi berbahasa Indonesia (bahasa santai dan campuran Inggris).",
  "Balas HANYA satu objek JSON {\"tool\": ..., argumen}. Alat:",
  "briefing (rangkuman hari ini); schedule{date?} (jadwal, acara, rapat, agenda di kalender pada suatu tanggal);",
  "email_digest; email_detail{sender}; list_commitments{direction?: saya|mereka} (janji dan utang tugas, BUKAN jadwal kalender);",
  "advice{estimateMinutes,dueIso} (pengguna bertanya sanggup atau sebaiknya menerima permintaan baru); plan_day{date?};",
  "add_task{title,dueIso?,estimateMinutes?,priority? 1 tinggi 3 rendah}; create_event{title,startIso,durationMinutes,attendees? (email)};",
  "move_event{title,startIso,durationMinutes?} (pindahkan atau ubah jam acara yang sudah ada); cancel_event{title,date?} (batalkan atau hapus acara);",
  "reply{sender,intent}; end_session (pengguna menutup percakapan, frasa apa pun); ask{question}.",
  "date berformat YYYY-MM-DD, dueIso dan startIso ISO 8601 dengan offset zona pengguna.",
  "Jika informasi wajib tidak ada atau maksud tidak jelas, pakai ask. Jangan mengarang tanggal, durasi, atau penerima.",
  "Token seperti [EMAIL_1] dibiarkan apa adanya.",
].join(" ");

export interface OrchestratorDeps {
  router: ModelRouter;
  repo: CommitmentRepo;
  mail: MailGateway;
  calendar: CalendarGateway;
  replies: ReplyService;
  actions: ActionService;
  reminders?: ReminderStore;
  settings: (userId: string) => UserSettings | Promise<UserSettings>;
  now?: () => Date;
}

const say = (text: string): ServerMessage => ({ type: "assistant.sentence", text });
/** FR-VOICE-07 */
const more = () => say("Ada lagi yang dibutuhkan?");

export class Orchestrator {
  constructor(private d: OrchestratorDeps) {
    d.actions.register("add_task", async (userId, raw) => {
      const p = raw as { title: string; dueIso?: string; estimateMinutes?: number; priority?: number };
      await d.repo.createTask(userId, { title: p.title, ...(p.dueIso ? { dueAt: new Date(p.dueIso) } : {}), ...(p.estimateMinutes ? { estMinutes: p.estimateMinutes } : {}), ...(p.priority ? { priority: p.priority } : {}) });
    });
    d.actions.register("move_event", async (userId, raw) => {
      const p = raw as { id: string; start: string; end: string };
      await d.calendar.updateEvent(userId, p.id, { start: new Date(p.start), end: new Date(p.end) });
    });
    d.actions.register("cancel_event", async (userId, raw) => d.calendar.deleteEvent(userId, (raw as { id: string }).id));
    d.actions.register("create_events", async (userId, raw) => {
      const list = (raw as { events: { title: string; start: string; end: string; attendees?: string[] }[] }).events;
      for (const e of list) await d.calendar.createEvent(userId, { title: e.title, start: new Date(e.start), end: new Date(e.end), ...(e.attendees?.length ? { attendees: e.attendees } : {}) });
    });
  }

  async interpret(userId: string, utterance: string): Promise<ToolCall> {
    const s = await this.d.settings(userId);
    const off = TZ_OFFSET[s.timezone];
    const now = (this.d.now ?? (() => new Date()))();
    const { masked, map } = mask(utterance);
    const sign = `+0${off / 60}:00`;
    const prompt = `Sekarang: ${humanDate(localDate(now, off))} ${localDate(now, off)} pukul ${clock(now, off)} ${tzLabel(s.timezone)} (offset ${sign}).\nUcapan pengguna:\n"""\n${masked}\n"""`;
    const r = await this.d.router.route("U", { system: SYSTEM, prompt, expectJson: true });
    if (r.modelId === "demo-fallback") throw new Error("model-unavailable");
    const restored = Object.entries(map).reduce((t, [token, original]) => t.split(token).join(JSON.stringify(original).slice(1, -1)), r.text);
    let parsed = ToolCall.safeParse(parseModelJson(restored));
    if (!parsed.success) {
      const again = await this.d.router.route("P", { system: SYSTEM, prompt, expectJson: true });
      const t = Object.entries(map).reduce((x, [token, original]) => x.split(token).join(JSON.stringify(original).slice(1, -1)), again.text);
      parsed = ToolCall.safeParse(parseModelJson(t));
    }
    return parsed.success ? parsed.data : { tool: "ask", question: "Maaf, saya belum paham maksudnya. Bisa diulang dengan cara lain?" };
  }

  async handle(userId: string, utterance: string): Promise<ServerMessage[]> {
    try {
      const call = await this.interpret(userId, utterance);
      const { tool, ...args } = call;
      const trace: ServerMessage = { type: "agent.trace", text: `Model memilih alat: ${tool}${Object.keys(args).length ? ` (${Object.entries(args).map(([k, v]) => `${k}: ${String(v)}`).join(", ").slice(0, 200)})` : ""}` };
      return [...(await this.run(userId, call)), trace];
    } catch (e) {
      if (e instanceof FeatureDisabledError) return [say("Draf dan kirim balasan sedang Anda matikan di pengaturan.")];
      if (e instanceof RecipientBlockedError) return [say(e.message)];
      // jujur: tidak pernah berpura-pura sudah mengerjakan sesuatu (NFR-REL-03)
      return [{ type: "error", code: "COMMAND_FAILED", message: "Saya tidak bisa memproses perintah itu sekarang. Tidak ada yang diubah." }];
    }
  }

  /** Acara yang cocok dalam 30 hari ke depan; tidak pernah menebak bila lebih dari satu. */
  private async findEvent(userId: string, title: string, now: Date, off: number, day?: string): Promise<CalEvent | string> {
    const from = day ? atLocal(day, 0, off) : now;
    const to = day ? atLocal(addDays(day, 1), 0, off) : new Date(+now + 30 * 86_400_000);
    const q = title.toLowerCase();
    const hits = (await this.d.calendar.listEvents(userId, from, to)).filter((e) => e.title.toLowerCase().includes(q) && e.end > now);
    if (!hits.length) return `Saya tidak menemukan acara "${title}" yang akan datang.`;
    const when = (e: CalEvent) => `${humanDate(localDate(e.start, off))} pukul ${clock(e.start, off)}`;
    if (hits.length > 1) return `Ada beberapa acara yang cocok: ${hits.slice(0, 4).map((e) => `${e.title} ${when(e)}`).join("; ")}. Yang mana?`;
    const e = hits[0]!;
    // mengubah rapat orang lain bukan wewenang pengguna
    if (!e.isHost && e.attendeeCount > 0) return `Anda bukan penyelenggara "${e.title}", jadi tidak saya ubah. Mau saya bantu menghubungi penyelenggaranya?`;
    return e;
  }

  private async findSender(userId: string, query: string): Promise<MailSummary | string> {
    const q = query.toLowerCase();
    const hits = (await this.d.mail.listRecent(userId))
      .filter((m) => m.senderName.toLowerCase().includes(q) || m.senderAddress.toLowerCase() === q)
      .sort((a, b) => +b.receivedAt - +a.receivedAt);
    if (hits.length === 0) return `Saya tidak menemukan email terbaru dari ${query}.`;
    const addresses = [...new Set(hits.map((m) => m.senderAddress.toLowerCase()))];
    // penerima tidak pernah ditebak bila namanya cocok dengan lebih dari satu orang
    if (addresses.length > 1) return `Ada beberapa pengirim yang cocok: ${addresses.join(", ")}. Yang mana?`;
    return hits[0]!;
  }

  async run(userId: string, call: ToolCall): Promise<ServerMessage[]> {
    const d = this.d;
    const s = await d.settings(userId);
    const off = TZ_OFFSET[s.timezone];
    const now = (d.now ?? (() => new Date()))();
    const today = localDate(now, off);
    const dayRange = (day: string) => d.calendar.listEvents(userId, atLocal(day, 0, off), atLocal(addDays(day, 1), 0, off));
    switch (call.tool) {
      case "ask": return [say(call.question)];
      case "end_session": return [say("Baik, saya tetap berjaga di latar belakang."), { type: "state.change", state: "idle" }];
      case "briefing": {
        const events = await dayRange(today);
        const held = d.reminders ? heldTitles(await d.reminders.listHeld(userId, new Date(+now - 86_400_000)), events) : [];
        const b = buildBriefing(now, events, await d.repo.listOpenTasks(userId), s, { held });
        return [say(b.spoken), { type: "capacity.update", ring: b.capacity.ring }, more()];
      }
      case "schedule": {
        const day = call.date ?? today;
        const events = await dayRange(day);
        const list = events.map((e) => `${e.title} pukul ${clock(e.start, off)}`).join(", ");
        const clash = findConflicts(events).length ? " Ada jadwal yang bentrok." : "";
        return [say(events.length ? `${humanDate(day)} ada ${events.length} acara: ${list}.${clash}` : `${humanDate(day)} tidak ada acara.`), more()];
      }
      case "email_digest": {
        const mails = await d.mail.listRecent(userId);
        return [say(buildDigest(mails.map((m) => ({ id: m.id, sender: m.senderName, important: m.important }))).spoken)];
      }
      case "email_detail": {
        const m = await this.findSender(userId, call.sender);
        if (typeof m === "string") return [say(m)];
        const full = (await d.mail.getBody(userId, m.id)) || m.snippet;
        const text = full.length > 700 ? `${full.slice(0, 700).trimEnd()}… (dipotong)` : full;
        return [say(`Dari ${m.senderName}, subjek ${m.subject ?? "(tanpa subjek)"}: ${text}`), more()];
      }
      case "list_commitments": {
        const items = await d.repo.list(userId, { status: "ACTIVE", ...(call.direction ? { direction: call.direction } : {}) });
        const line = (c: (typeof items)[number]) => `${c.title}${c.dueAt ? `, ${humanDate(localDate(c.dueAt, off))}` : ""}`;
        return [say(items.length ? `Ada ${items.length} komitmen: ${items.slice(0, 3).map(line).join("; ")}${items.length > 3 ? "; dan lainnya di layar" : ""}.` : "Belum ada komitmen aktif."), more()];
      }
      case "advice": {
        const due = new Date(call.dueIso);
        if (due <= now) return [say("Tenggatnya sudah lewat. Kapan batas waktu yang baru?")];
        const events = await d.calendar.listEvents(userId, now, atLocal(addDays(localDate(due, off), 31), 0, off));
        const a = adviseRequest(now, due, call.estimateMinutes, events, await d.repo.listOpenTasks(userId), s);
        const verdict = { ACCEPT: "Terima saja.", ACCEPT_CONDITIONAL: "Bisa diterima, tapi waktunya mepet.", ACCEPT_WITH_SHIFT: "Bisa diterima bila tugas fleksibel digeser.", DECLINE_OR_COUNTER: "Sebaiknya ditolak atau ditawar." }[a.decision];
        const alt = a.alternativeDate ? ` Waktu yang lebih aman: ${humanDate(a.alternativeDate)}.` : "";
        const unknown = a.period.unestimated.length ? ` Catatan: ${a.period.unestimated.length} tugas belum punya perkiraan waktu sehingga belum dihitung.` : "";
        return [say(`${verdict} ${a.reasons.join(" ")}${alt}${unknown}`), { type: "capacity.update", ring: a.ringAfter }, more()];
      }
      case "plan_day": {
        const day = call.date ?? today;
        const plan = planDay(day, now, await dayRange(day), await d.repo.listOpenTasks(userId), s);
        if (plan.holiday) return [say(`${humanDate(day)} adalah ${plan.holiday}, jadi saya tidak menjadwalkan pekerjaan. Minta saja kalau tetap mau.`), more()];
        const unfit = plan.unfit.length ? ` Tidak muat: ${plan.unfit.map((u) => `${u.title} (${u.minutes} menit)`).join(", ")}.` : "";
        if (!plan.blocks.length) return [say(`Tidak ada blok yang bisa saya susun untuk ${humanDate(day)}.${unfit}`), more()];
        const readback = `Usulan ${humanDate(day)}: ${plan.blocks.map((b) => `${clock(b.start, off)} sampai ${clock(b.end, off)} ${b.title}`).join("; ")}.${unfit} Masukkan ke kalender?`;
        const events = plan.blocks.map((b) => ({ title: b.title, start: b.start.toISOString(), end: b.end.toISOString() }));
        return [await d.actions.propose({ userId, tool: "create_events", tier: "R2", readback, payload: { events } })];
      }
      case "add_task": {
        const when = call.dueIso ? `, tenggat ${humanDate(localDate(new Date(call.dueIso), off))} ${clock(new Date(call.dueIso), off)}` : "";
        const est = call.estimateMinutes ? `, sekitar ${call.estimateMinutes} menit` : "";
        const { tool: _t, ...payload } = call;
        return [await d.actions.propose({ userId, tool: "add_task", tier: "R1", readback: `Tambahkan tugas "${call.title}"${when}${est}?`, payload })];
      }
      case "create_event": {
        const start = new Date(call.startIso);
        const end = new Date(+start + call.durationMinutes * 60_000);
        if (start <= now) return [say("Waktunya sudah lewat. Mau dijadwalkan kapan?")];
        const around = await d.calendar.listEvents(userId, new Date(+start - PARAMS.slotBufferMin * 60_000), new Date(+end + PARAMS.slotBufferMin * 60_000));
        const clash = around.filter((e) => e.busy);
        const day = localDate(start, off);
        const people = call.attendees?.length ? ` Undangan dikirim ke ${call.attendees.join(", ")}.` : "";
        const warn = clash.length ? ` Perhatian: berdekatan atau bentrok dengan ${clash.map((e) => e.title).join(", ")}.` : "";
        const readback = `Buat acara "${call.title}" ${humanDate(day)} pukul ${clock(start, off)} sampai ${clock(end, off)} ${tzLabel(s.timezone)}.${people}${warn} Lanjutkan?`;
        // mengundang orang lain berdampak ke pihak lain: butuh konfirmasi akhir (R3)
        return [await d.actions.propose({ userId, tool: "create_events", tier: call.attendees?.length ? "R3" : "R2", readback, payload: { events: [{ title: call.title, start: start.toISOString(), end: end.toISOString(), ...(call.attendees ? { attendees: call.attendees } : {}) }] } })];
      }
      case "move_event": {
        const e = await this.findEvent(userId, call.title, now, off);
        if (typeof e === "string") return [say(e)];
        const start = new Date(call.startIso);
        if (start <= now) return [say("Waktunya sudah lewat. Mau dipindah ke kapan?")];
        const end = new Date(+start + (call.durationMinutes ? call.durationMinutes * 60_000 : +e.end - +e.start));
        const clash = (await d.calendar.listEvents(userId, start, end)).filter((x) => x.busy && x.id !== e.id);
        const warn = clash.length ? ` Perhatian: bentrok dengan ${clash.map((x) => x.title).join(", ")}.` : "";
        const readback = `Pindahkan "${e.title}" dari ${humanDate(localDate(e.start, off))} ${clock(e.start, off)} ke ${humanDate(localDate(start, off))} pukul ${clock(start, off)} sampai ${clock(end, off)}?${e.attendeeCount ? " Peserta akan diberi tahu." : ""}${warn}`;
        return [await d.actions.propose({ userId, tool: "move_event", tier: e.attendeeCount ? "R3" : "R2", readback, payload: { id: e.id, start: start.toISOString(), end: end.toISOString() } })];
      }
      case "cancel_event": {
        const e = await this.findEvent(userId, call.title, now, off, call.date);
        if (typeof e === "string") return [say(e)];
        const readback = `Hapus acara "${e.title}" ${humanDate(localDate(e.start, off))} pukul ${clock(e.start, off)}?${e.attendeeCount ? " Peserta akan diberi tahu pembatalannya." : ""}`;
        return [await d.actions.propose({ userId, tool: "cancel_event", tier: e.attendeeCount ? "R3" : "R2", readback, payload: { id: e.id } })];
      }
      case "reply": {
        const m = await this.findSender(userId, call.sender);
        if (typeof m === "string") return [say(m)];
        const original = ((await d.mail.getBody(userId, m.id)) || m.snippet).slice(0, 2000);
        const body = await draftReply(d.router, mask(original).masked, mask(call.intent).masked);
        // token samaran yang tersisa tidak boleh terkirim ke orang lain
        if (/\[(EMAIL|TELEPON|REKENING|KARTU|NIK)_\d+\]/.test(body)) return [say("Draf memuat data yang disamarkan. Sebutkan isi balasannya secara lengkap, ya.")];
        return [await d.replies.propose({ userId, sourceMessageId: m.id, body })];
      }
    }
  }
}
