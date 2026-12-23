import { describe, it, expect } from "vitest";
import { scanMail } from "../src/worker/mailScan.js";
import { FakeSink } from "../src/worker/reminderService.js";
import { FakeMailGateway } from "../src/core/mail.js";
import { InMemoryRepo } from "../src/db/repo.js";
import { ModelRouter, type LlmClient } from "../src/core/router.js";
import { DemoLlmClient } from "../src/demo/demoService.js";
import { DEFAULT_SETTINGS } from "../src/core/settings.js";

const NOW = new Date("2027-01-11T09:00:00+07:00");
function setup(client: LlmClient) {
  const mail = new FakeMailGateway();
  mail.add({ id: "g1", channel: "gmail", senderName: "Pak Heru", senderAddress: "heru@kantor.example", subject: "Laporan", snippet: "kirim ke heru@kantor.example Jumat ya" }, "u1");
  const router = new ModelRouter({ U: [client], P: [client], B: [], BG: [] });
  const repo = new InMemoryRepo();
  const sink = new FakeSink();
  return { repo, sink, run: (now = NOW) => scanMail("u1", now, { mail, router, repo, sink, settings: async () => DEFAULT_SETTINGS }) };
}

describe("pindai email", () => {
  it("menjadi usulan sekali saja, disamarkan sebelum ke model, lalu memberi tahu", async () => {
    const seen: string[] = [];
    const { repo, sink, run } = setup({ id: "uji", complete: async (r) => { seen.push(r.prompt); return '{"commitments":[{"title":"Kirim laporan","direction":"saya","confidence":0.9}]}'; } });
    expect(await run()).toEqual({ read: 1, proposed: 1, failed: 0 });
    expect(await run()).toEqual({ read: 0, proposed: 0, failed: 0 });
    expect(seen).toHaveLength(1);
    expect(seen[0]).not.toContain("heru@kantor.example");
    expect((await repo.list("u1"))[0]!.status).toBe("PROPOSED");
    expect(sink.sent).toHaveLength(1);
  });
  it("model gagal atau hanya cadangan demo: tidak ditandai selesai", async () => {
    const { repo, run } = setup(new DemoLlmClient());
    expect(await run()).toMatchObject({ failed: 1, proposed: 0 });
    expect(await repo.hasSource("u1", "email", "g1")).toBe(false);
  });
  it("jam tenang: usulan disimpan tanpa bunyi", async () => {
    const { sink, run } = setup({ id: "uji", complete: async () => '{"commitments":[{"title":"x","direction":"saya","confidence":0.9}]}' });
    await run(new Date("2027-01-11T23:00:00+07:00"));
    expect(sink.sent).toHaveLength(0);
  });
});
