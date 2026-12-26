import { z } from "zod";

/** Pesan WebSocket (SRS 3.1.4). Kontrak rinci disusun setelah baseline dibekukan. */
export const ClientMessage = z.discriminatedUnion("type", [
  z.object({ type: z.literal("session.start") }),
  z.object({ type: z.literal("transcript.partial"), text: z.string() }),
  z.object({ type: z.literal("transcript.final"), text: z.string().min(1) }),
  z.object({ type: z.literal("barge_in"), sentencesSpoken: z.number().int().min(0).default(0) }),
  z.object({ type: z.literal("capture.share"), maskedText: z.string() }),
  z.object({
    type: z.literal("approval.voice"),
    actionId: z.string(),
    decision: z.enum(["approve", "reject", "modify", "ambiguous"]),
    transcript: z.string().optional(),
  }),
  z.object({
    type: z.literal("approval.popup"),
    actionId: z.string(),
    decision: z.enum(["approve", "reject"]),
  }),
  z.object({ type: z.literal("session.end") }),
]);
export type ClientMessage = z.infer<typeof ClientMessage>;

export type ServerMessage =
  | { type: "state.change"; state: SessionState }
  | { type: "assistant.sentence"; text: string }
  /** jejak pemanggilan alat, agar pengguna melihat apa yang dikerjakan agen */
  | { type: "agent.trace"; text: string }
  | { type: "approval.request"; actionId: string; readback: string; tier: string; expiresAt: number }
  | { type: "action.result"; actionId: string; status: string }
  | { type: "capacity.update"; ring: "green" | "yellow" | "red" }
  | { type: "error"; code: string; message: string };

export type SessionState = "idle" | "listening" | "thinking" | "speaking";
