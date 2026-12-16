import type { ClientMessage, ServerMessage, SessionState } from "./messages.js";
import { ContextStack } from "../core/contextStack.js";
import { applyDecision, type PendingAction } from "../core/policy.js";

/** Mesin status sesi (SRS 4.5). Murni dan dapat diuji tanpa jaringan. */
export class Session {
  state: SessionState = "idle";
  readonly stack = new ContextStack();
  readonly pending = new Map<string, PendingAction>();
  private currentItem: { id: string; title: string; sentences: string[] } | null = null;

  constructor(private readonly now: () => number = Date.now) {}

  startSpeaking(item: { id: string; title: string; sentences: string[] }): ServerMessage[] {
    this.currentItem = item;
    this.state = "speaking";
    return [{ type: "state.change", state: "speaking" }];
  }

  handle(msg: ClientMessage): ServerMessage[] {
    switch (msg.type) {
      case "session.start":
        this.state = "listening";
        return [{ type: "state.change", state: "listening" }];
      case "session.end":
        this.state = "idle";
        return [{ type: "state.change", state: "idle" }];
      case "transcript.final":
        this.state = "thinking";
        return [{ type: "state.change", state: "thinking" }];
      case "barge_in": {
        // FR-VOICE-02 dan FR-VOICE-10: berhenti segera, simpan item terpotong
        if (this.state === "speaking" && this.currentItem) {
          this.stack.interrupt(this.currentItem, msg.sentencesSpoken, this.now());
          this.currentItem = null;
        }
        this.state = "listening";
        return [{ type: "state.change", state: "listening" }];
      }
      case "approval.voice":
      case "approval.popup": {
        const a = this.pending.get(msg.actionId);
        if (!a) return [{ type: "error", code: "UNKNOWN_ACTION", message: "Aksi tidak ditemukan." }];
        const channel = msg.type === "approval.voice" ? "voice" : "popup";
        const next = applyDecision(a, channel, msg.decision, this.now());
        this.pending.set(a.id, next);
        if (next.needsReask) {
          return [{ type: "assistant.sentence", text: "Maaf, saya belum yakin jawabannya. Setujui atau tolak?" }];
        }
        return [{ type: "action.result", actionId: a.id, status: next.status }];
      }
      default:
        return [];
    }
  }
}
