import { describe, it, expect, afterEach, vi } from "vitest";
import { createServices } from "../src/services.js";

/** Meniru aturan Workers: `fetch` tidak boleh dipanggil dengan `this` milik objek lain. */
afterEach(() => vi.unstubAllGlobals());

describe("fetch di Workers", () => {
  it("klien model memanggil fetch tanpa this milik objek", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", function (this: unknown, url: string) {
      if (this !== undefined && this !== globalThis) throw new TypeError("Illegal invocation");
      urls.push(String(url));
      return Promise.resolve(new Response(JSON.stringify({ choices: [{ message: { content: '{"ok":true}' } }] })));
    });
    const { router } = createServices({ GROQ_API_KEY: "kunci-uji" });
    expect(await router.route("U", { prompt: "x", expectJson: true })).toMatchObject({ modelId: "groq-small" });
    expect(urls[0]).toContain("api.groq.com");
  });
});
