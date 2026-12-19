import { describe, it, expect, vi } from "vitest";
import { GeminiClient, OpenAiCompatClient, buildRouterFromEnv } from "../src/llm/clients.js";
import { LlmHttpError } from "../src/core/router.js";

const ok = (json: unknown) => new Response(JSON.stringify(json), { status: 200, headers: { "content-type": "application/json" } });

describe("klien model", () => {
  it("OpenAI-compatible: kirim format yang benar dan baca isi", async () => {
    const f = vi.fn(async () => ok({ choices: [{ message: { content: '{"a":1}' } }] }));
    const c = new OpenAiCompatClient("groq-small", "https://api.groq.com/openai/v1", "KEY", "m", f as unknown as typeof fetch);
    const out = await c.complete({ system: "s", prompt: "p", expectJson: true }, 1000);
    expect(out).toBe('{"a":1}');
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.groq.com/openai/v1/chat/completions");
    const body = JSON.parse(String(init.body));
    expect(body.model).toBe("m");
    expect(body.response_format).toEqual({ type: "json_object" });
    expect(body.messages[0]).toEqual({ role: "system", content: "s" });
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer KEY");
  });
  it("HTTP 429 menjadi LlmHttpError(429)", async () => {
    const f = vi.fn(async () => new Response("", { status: 429 }));
    const c = new OpenAiCompatClient("x", "https://h", "K", "m", f as unknown as typeof fetch);
    await expect(c.complete({ prompt: "p" }, 1000)).rejects.toMatchObject({ status: 429 });
    await expect(c.complete({ prompt: "p" }, 1000)).rejects.toBeInstanceOf(LlmHttpError);
  });
  it("Gemini: format permintaan dan pembacaan kandidat", async () => {
    const f = vi.fn(async () => ok({ candidates: [{ content: { parts: [{ text: "{}" }] } }] }));
    const c = new GeminiClient("gemini", "GK", "gm", f as unknown as typeof fetch);
    expect(await c.complete({ system: "s", prompt: "p", expectJson: true }, 1000)).toBe("{}");
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("/models/gm:generateContent");
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("GK");
    const body = JSON.parse(String(init.body));
    expect(body.generationConfig.responseMimeType).toBe("application/json");
    expect(body.systemInstruction.parts[0].text).toBe("s");
  });
  it("router dari env hanya memakai penyedia yang kuncinya ada dan tanpa kunci gagal jelas", async () => {
    const f = vi.fn(async () => ok({ choices: [{ message: { content: "{}" } }] }));
    const r = buildRouterFromEnv({ GROQ_API_KEY: "g" }, f as unknown as typeof fetch);
    expect((await r.route("U", { prompt: "x" })).modelId).toBe("groq-small");
    const none = buildRouterFromEnv({}, f as unknown as typeof fetch);
    await expect(none.route("U", { prompt: "x" })).rejects.toThrow();
  });
});
