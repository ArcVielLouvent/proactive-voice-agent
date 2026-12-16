import { describe, it, expect } from "vitest";
import { ContextStack } from "../src/core/contextStack.js";

const item = (id: string, n = 5) => ({ id, title: `laporan ${id}`, sentences: Array.from({ length: n }, (_, i) => `${id}-kalimat-${i + 1}`) });

describe("sela pengguna dan lanjutan konteks", () => {
  it("menyimpan posisi lalu menawarkan lanjut setelah menjawab", () => {
    const s = new ContextStack();
    s.interrupt(item("awal"), 2, 1000);
    const offer = s.resumeOffer("Itulah jadwal hari ini, Rabu 16 Desember.");
    expect(offer).toContain("jadwal hari ini");
    expect(offer).toContain("terpotong");
    const plan = s.accept(2000, false)!;
    expect(plan.mode).toBe("CONTINUE");
    expect(plan.remaining[0]).toBe("awal-kalimat-3");
  });
  it("meringkas ulang bila data berubah atau jeda lama", () => {
    const a = new ContextStack(); a.interrupt(item("x"), 1, 0);
    expect(a.accept(1000, true)!.mode).toBe("RESUMMARIZE");
    const b = new ContextStack(); b.interrupt(item("y"), 1, 0);
    expect(b.accept(11 * 60_000, false)!.mode).toBe("RESUMMARIZE");
  });
  it("menolak menahan item ke briefing, tidak hilang", () => {
    const s = new ContextStack(); s.interrupt(item("z"), 1, 0);
    expect(s.decline()!.id).toBe("z");
    expect(s.briefingQueue.map((i) => i.id)).toEqual(["z"]);
    expect(s.size).toBe(0);
  });
  it("sela bertingkat dibatasi kedalaman; yang terdorong keluar masuk briefing", () => {
    const s = new ContextStack(3);
    for (const id of ["a", "b", "c", "d"]) s.interrupt(item(id), 1, 0);
    expect(s.size).toBe(3);
    expect(s.briefingQueue.map((i) => i.id)).toEqual(["a"]);
    expect(s.accept(10, false)!.remaining[0]).toBe("d-kalimat-2");
  });
  it("tanpa item terpotong tidak ada tawaran", () => {
    expect(new ContextStack().resumeOffer("ok")).toBeNull();
  });
});
