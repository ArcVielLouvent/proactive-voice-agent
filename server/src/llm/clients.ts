import { httpFetch } from "../core/http.js";
import { LlmHttpError, ModelRouter, type LlmClient, type LlmRequest, type TaskClass } from "../core/router.js";

/**
 * Klien model (hanya tier gratis). Nama model dapat diatur lewat env karena katalog model gratis berubah.
 * Bawaan dicek 25 Des 2026 terhadap halaman deprecation Groq dan Gemini serta router gratis OpenRouter.
 */
type FetchFn = typeof fetch;

function throwIfBad(res: Response): void {
  if (!res.ok) throw new LlmHttpError(res.status);
}

/** Groq dan OpenRouter memakai antarmuka yang kompatibel dengan OpenAI Chat Completions. */
export class OpenAiCompatClient implements LlmClient {
  constructor(
    public readonly id: string,
    private readonly baseUrl: string,
    private readonly apiKey: string,
    private readonly model: string,
    private readonly fetchFn: FetchFn = httpFetch,
    private readonly extraHeaders: Record<string, string> = {},
    private readonly extraBody: Record<string, unknown> = {},
  ) {}

  async complete(req: LlmRequest, timeoutMs: number): Promise<string> {
    const messages = [
      ...(req.system ? [{ role: "system", content: req.system }] : []),
      { role: "user", content: req.prompt },
    ];
    const body: Record<string, unknown> = { model: this.model, messages, temperature: 0.1, ...this.extraBody };
    if (req.expectJson) body.response_format = { type: "json_object" };
    const res = await this.fetchFn(`${this.baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${this.apiKey}`, ...this.extraHeaders },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    throwIfBad(res);
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const text = data.choices?.[0]?.message?.content;
    if (typeof text !== "string") throw new LlmHttpError(502, "respons model kosong");
    return text;
  }
}

export class GeminiClient implements LlmClient {
  constructor(
    public readonly id: string,
    private readonly apiKey: string,
    private readonly model: string,
    private readonly fetchFn: FetchFn = httpFetch,
  ) {}

  async complete(req: LlmRequest, timeoutMs: number): Promise<string> {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${this.model}:generateContent`;
    const body: Record<string, unknown> = {
      contents: [{ role: "user", parts: [{ text: req.prompt }] }],
      generationConfig: req.expectJson ? { responseMimeType: "application/json" } : {},
    };
    if (req.system) body.systemInstruction = { parts: [{ text: req.system }] };
    const res = await this.fetchFn(url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": this.apiKey },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    throwIfBad(res);
    const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("");
    if (!text) throw new LlmHttpError(502, "respons model kosong");
    return text;
  }
}

export interface Env { [k: string]: string | undefined }

/** Rantai model per kelas tugas (SRS 4.1.1). Hanya penyedia yang kuncinya ada yang ikut. */
export function buildRouterFromEnv(env: Env, fetchFn: FetchFn = httpFetch, now?: () => number, demoFallback?: LlmClient): ModelRouter {
  const key = (name: string) => env[name]?.trim() || undefined;
  const groqKey = key("GROQ_API_KEY");
  const geminiKey = key("GEMINI_API_KEY");
  const openrouterKey = key("OPENROUTER_API_KEY");
  const groqClient = (id: string, model: string) =>
    new OpenAiCompatClient(id, "https://api.groq.com/openai/v1", groqKey!, model, fetchFn, {}, { reasoning_effort: "low" });
  const groq = groqKey
    ? { small: groqClient("groq-small", env.GROQ_MODEL_SMALL || "openai/gpt-oss-20b"), large: groqClient("groq-large", env.GROQ_MODEL_LARGE || "openai/gpt-oss-120b") }
    : null;
  const gemini = geminiKey ? new GeminiClient("gemini", geminiKey, env.GEMINI_MODEL || "gemini-3.5-flash-lite", fetchFn) : null;
  const openrouter = openrouterKey
    ? new OpenAiCompatClient("openrouter-free", "https://openrouter.ai/api/v1", openrouterKey, env.OPENROUTER_MODEL || "openrouter/free", fetchFn)
    : null;
  const list = (...c: (LlmClient | null | undefined)[]) => c.filter((x): x is LlmClient => !!x);
  const chains: Record<TaskClass, LlmClient[]> = {
    // model besar didahulukan: pada uji arah janji model kecil tidak konsisten; yang kecil menjadi cadangan kuota
    U: list(groq?.large, groq?.small, gemini, openrouter, demoFallback),
    P: list(groq?.large, gemini, openrouter, demoFallback),
    B: list(gemini, groq?.large, openrouter, demoFallback),
    BG: list(openrouter, groq?.small, gemini, demoFallback),
  };
  return new ModelRouter(chains, now);
}
