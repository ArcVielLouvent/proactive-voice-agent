import { PARAMS } from "./params.js";

/** Router model sadar kuota dengan rantai cadangan dan pemutus sirkuit (NFR-REL-04). */
export type TaskClass = "U" | "P" | "B" | "BG";

export interface LlmRequest { system?: string; prompt: string; expectJson?: boolean }
export interface LlmClient {
  id: string;
  complete(req: LlmRequest, timeoutMs: number): Promise<string>;
}
export class LlmHttpError extends Error {
  constructor(public status: number, msg = "") { super(msg || `HTTP ${status}`); }
}
export class RouterExhausted extends Error {
  constructor(public attempts: string[]) { super("Semua model gagal atau terbuka sirkuitnya"); }
}

interface Circuit { failures: number; openUntil: number }

export class ModelRouter {
  private circuits = new Map<string, Circuit>();
  constructor(
    private readonly chains: Record<TaskClass, LlmClient[]>,
    private readonly now: () => number = Date.now,
  ) {}

  isOpen(id: string): boolean {
    const c = this.circuits.get(id);
    return !!c && c.openUntil > this.now();
  }

  private fail(id: string) {
    const c = this.circuits.get(id) ?? { failures: 0, openUntil: 0 };
    c.failures++;
    if (c.failures >= PARAMS.circuit.failures) {
      c.openUntil = this.now() + PARAMS.circuit.openMs;
      c.failures = 0;
    }
    this.circuits.set(id, c);
  }
  private ok(id: string) { this.circuits.delete(id); }

  async route(cls: TaskClass, req: LlmRequest): Promise<{ text: string; modelId: string }> {
    const attempts: string[] = [];
    for (const client of this.chains[cls]) {
      if (this.isOpen(client.id)) { attempts.push(`${client.id}:circuit-open`); continue; }
      try {
        const text = await client.complete(req, PARAMS.modelTimeoutMs[cls]);
        if (req.expectJson) {
          try { JSON.parse(text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "")); } catch {
            this.fail(client.id);
            attempts.push(`${client.id}:invalid-json`);
            console.warn(`model ${client.id} gagal: keluaran bukan JSON`);
            continue; // coba model berikutnya (lebih kuat)
          }
        }
        this.ok(client.id);
        return { text, modelId: client.id };
      } catch (e) {
        this.fail(client.id);
        attempts.push(`${client.id}:${e instanceof LlmHttpError ? e.status : "error"}`);
        // hanya id dan status; isi pesan tidak pernah dicatat
        console.warn(`model ${client.id} gagal: ${e instanceof LlmHttpError ? e.status : e instanceof Error ? e.name : "error"}`);
      }
    }
    throw new RouterExhausted(attempts);
  }
}

/** Eskalasi mandiri ke kelas P (SRS 4.1.1). */
export const shouldEscalate = (confidence: number, multiStep: boolean) =>
  multiStep || confidence < PARAMS.escalationConfidence;
