import { DEMO_BANNER, DEMO_PROFILES, type DemoProfileId } from "./profiles.js";
import type { CommitmentRepo } from "../db/repo.js";
import { FakeMailGateway } from "../core/mail.js";
import type { LlmClient, LlmRequest } from "../core/router.js";

/** Mode demo (UC-17, FR-DEMO-01 sampai 03): akun demo, data sintetis, dan fallback model berlabel. */
export const isDemoProfile = (x: string): x is DemoProfileId => x in DEMO_PROFILES;

export function listProfiles() {
  return (Object.entries(DEMO_PROFILES) as [DemoProfileId, (typeof DEMO_PROFILES)[DemoProfileId]][]).map(([id, p]) => ({
    id, label: p.label, description: p.description, messageCount: p.messages.length, eventCount: p.events.length,
  }));
}

export async function seedDemo(profile: DemoProfileId, deps: { repo: CommitmentRepo; mail: FakeMailGateway; now: Date; suffix: string }) {
  const p = DEMO_PROFILES[profile];
  const userId = `demo-${profile}-${deps.suffix}`;
  for (const m of p.messages) {
    deps.mail.add({ id: m.id, channel: m.channel, senderName: m.senderName, senderAddress: m.senderAddress, snippet: m.snippet, ...(m.subject ? { subject: m.subject } : {}) });
  }
  return {
    userId,
    profile,
    label: p.label,
    banner: DEMO_BANNER,
    // maskedText ikut dikirim agar klien dapat menjalankan alur tangkap dengan pesan demo (data sintetis)
    messages: p.messages.map((m) => ({ id: m.id, channel: m.channel, senderName: m.senderName, snippet: m.snippet, maskedText: m.maskedText })),
    events: p.events.map((e) => ({ id: e.id, title: e.title, start: new Date(deps.now.getTime() + e.startOffsetMinutes * 60_000).toISOString(), isHost: e.isHost })),
  };
}

/**
 * Model cadangan untuk demo (FR-DEMO-02): menjawab ekstraksi untuk pesan demo yang dikenal.
 * Dipakai hanya bila model sungguhan gagal atau kuota habis; hasilnya SELALU diberi label (modelId "demo-fallback").
 */
export class DemoLlmClient implements LlmClient {
  readonly id = "demo-fallback";
  async complete(req: LlmRequest): Promise<string> {
    for (const p of Object.values(DEMO_PROFILES)) {
      for (const m of p.messages) {
        if (req.prompt.includes(m.maskedText)) {
          const now = Date.now();
          return JSON.stringify({ commitments: m.expected.map((e) => ({
            title: e.title, direction: e.direction, ...(e.counterpart ? { counterpart: e.counterpart } : {}),
            ...(e.dueOffsetHours ? { dueIso: new Date(now + e.dueOffsetHours * 3_600_000).toISOString() } : {}),
            ...(e.estimateMinutes ? { estimateMinutes: e.estimateMinutes } : {}), confidence: e.confidence, ...(e.context ? { context: e.context } : {}),
          })) });
        }
      }
    }
    return JSON.stringify({ commitments: [] });
  }
}
