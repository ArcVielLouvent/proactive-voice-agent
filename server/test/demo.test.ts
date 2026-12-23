import { describe, it, expect } from "vitest";
import { DEMO_PROFILES } from "../src/demo/profiles.js";
import { DemoLlmClient, listProfiles } from "../src/demo/demoService.js";
import { captureFromMaskedText } from "../src/core/capture.js";
import { InMemoryRepo } from "../src/db/repo.js";
import { ModelRouter, LlmHttpError, type LlmClient } from "../src/core/router.js";
import { buildApp } from "../src/api/app.js";
import { createServices } from "../src/services.js";
import { mask } from "../src/core/privacy.js";

const NOW = new Date("2026-12-21T03:00:00Z");
const failing: LlmClient = { id: "groq", complete: async () => { throw new LlmHttpError(429); } };

describe("mode demo", () => {
  it("memuat keempat segmen dengan data fiktif saja", () => {
    expect(Object.keys(DEMO_PROFILES).sort()).toEqual(["founder", "freelancer", "karyawan", "mahasiswa"]);
    for (const p of Object.values(DEMO_PROFILES)) {
      expect(p.messages.length).toBeGreaterThanOrEqual(2);
      expect(p.events.length).toBeGreaterThanOrEqual(2);
      for (const m of p.messages) {
        expect(m.senderAddress).toMatch(/\.example$/); // domain khusus yang tidak dapat dipakai orang nyata
        expect(m.senderName).toContain("fiktif");
      }
    }
    expect(listProfiles()).toHaveLength(4);
  });
  it("teks demo tidak memuat data pribadi yang lolos penyamaran", () => {
    for (const p of Object.values(DEMO_PROFILES)) for (const m of p.messages) {
      const r = mask(m.maskedText);
      expect(r.masked).toBe(m.maskedText); // sudah tersamar atau memang tidak ada data pribadi
    }
  });
  it("model nyata gagal: fallback demo menjawab dan hasilnya berlabel (FR-DEMO-02)", async () => {
    const router = new ModelRouter({ U: [failing, new DemoLlmClient()], P: [failing, new DemoLlmClient()], B: [], BG: [] });
    for (const [id, p] of Object.entries(DEMO_PROFILES)) {
      const repo = new InMemoryRepo();
      for (const m of p.messages) {
        const out = await captureFromMaskedText(router, repo, { userId: `u-${id}`, maskedText: m.maskedText, kind: "notification", now: NOW });
        expect(out.modelId).toBe("demo-fallback");
        expect(out.created.length).toBe(m.expected.length);
        expect(out.created[0]!.direction).toBe(m.expected[0]!.direction);
      }
    }
  });
  it("pesan yang tidak dikenal menghasilkan daftar kosong, bukan karangan", async () => {
    const out = await new DemoLlmClient().complete({ prompt: "pesan acak" });
    expect(JSON.parse(out)).toEqual({ commitments: [] });
  });
  it("API: daftar profil dan sesi demo menyiapkan pesan; profil tidak dikenal ditolak", async () => {
    const svc = createServices({}, { now: () => NOW });
    const mail = svc.demoMail;
    const app = await buildApp(svc, { now: () => NOW });
    expect((await app.inject({ method: "GET", url: "/demo/profiles" })).json().profiles).toHaveLength(4);
    const r = await app.inject({ method: "POST", url: "/demo/session", payload: { profile: "founder" } });
    expect(r.statusCode).toBe(200);
    const body = r.json();
    expect(body.banner).toContain("sintetis");
    expect(body.userId).toMatch(/^demo-founder-/);
    // sesi demo memberi token yang langsung bisa dipakai
    const auth = { authorization: `Bearer ${body.token}` };
    const brief = await app.inject({ method: "GET", url: "/briefing", headers: auth });
    expect(brief.statusCode).toBe(200);
    expect(brief.json().events.length).toBeGreaterThan(0);
    expect(body.messages).toHaveLength(2);
    expect(body.messages[0].maskedText).toBeTruthy();
    expect(await mail.getMessage(body.userId, "dm-fdr-1")).not.toBeNull();
    expect((await app.inject({ method: "POST", url: "/demo/session", payload: { profile: "hacker" } })).statusCode).toBe(400);
    await app.close();
  });
});
