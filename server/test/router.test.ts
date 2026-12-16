import { describe, it, expect } from "vitest";
import { LlmHttpError, ModelRouter, RouterExhausted, shouldEscalate, type LlmClient } from "../src/core/router.js";

const ok = (id: string, text = "{}"): LlmClient => ({ id, complete: async () => text });
const bad = (id: string, status = 429): LlmClient => ({ id, complete: async () => { throw new LlmHttpError(status); } });
const chains = (u: LlmClient[]) => ({ U: u, P: u, B: u, BG: u });

describe("router model", () => {
  it("memakai model utama bila sehat", async () => {
    const r = new ModelRouter(chains([ok("groq-8b"), ok("gemini")]));
    expect((await r.route("U", { prompt: "x" })).modelId).toBe("groq-8b");
  });
  it("jatuh ke cadangan saat 429", async () => {
    const r = new ModelRouter(chains([bad("groq-8b"), ok("gemini")]));
    expect((await r.route("U", { prompt: "x" })).modelId).toBe("gemini");
  });
  it("JSON tidak valid naik ke model berikutnya", async () => {
    const r = new ModelRouter(chains([ok("kecil", "bukan json"), ok("kuat", '{"a":1}')]));
    const res = await r.route("U", { prompt: "x", expectJson: true });
    expect(res.modelId).toBe("kuat");
  });
  it("sirkuit terbuka setelah 3 kegagalan lalu menutup setelah jeda", async () => {
    let t = 0;
    const r = new ModelRouter(chains([bad("a"), ok("b")]), () => t);
    for (let i = 0; i < 3; i++) await r.route("U", { prompt: "x" });
    expect(r.isOpen("a")).toBe(true);
    t = 61_000;
    expect(r.isOpen("a")).toBe(false);
  });
  it("semua gagal melempar RouterExhausted (untuk Mode Demo berlabel)", async () => {
    const r = new ModelRouter(chains([bad("a"), bad("b", 500)]));
    await expect(r.route("U", { prompt: "x" })).rejects.toBeInstanceOf(RouterExhausted);
  });
  it("eskalasi mandiri", () => {
    expect(shouldEscalate(0.5, false)).toBe(true);
    expect(shouldEscalate(0.9, true)).toBe(true);
    expect(shouldEscalate(0.9, false)).toBe(false);
  });
});
