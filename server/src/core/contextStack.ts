import { PARAMS } from "./params.js";

/** Sela pengguna dan lanjutan konteks (FR-VOICE-10, FR-VOICE-11, UC-41). */
export interface SpokenItem {
  id: string;
  title: string;
  sentences: string[];
}

interface Suspended {
  item: SpokenItem;
  /** indeks kalimat berikutnya yang belum dibacakan */
  position: number;
  suspendedAt: number;
}

export type ResumePlan =
  | { mode: "CONTINUE"; remaining: string[] }
  | { mode: "RESUMMARIZE"; remaining: string[]; reason: string };

export class ContextStack {
  private stack: Suspended[] = [];
  /** item yang ditolak dilanjutkan atau terdorong keluar: masuk Daily Briefing berikutnya */
  readonly briefingQueue: SpokenItem[] = [];

  constructor(
    private readonly depth: number = PARAMS.contextStack.depth,
    private readonly staleMs: number = PARAMS.contextStack.staleMs,
  ) {}

  get size(): number { return this.stack.length; }

  /** Pengguna menyela: agen berhenti, item terpotong disimpan beserta posisinya. */
  interrupt(item: SpokenItem, sentencesSpoken: number, now: number): void {
    this.stack.push({ item, position: Math.min(sentencesSpoken, item.sentences.length), suspendedAt: now });
    while (this.stack.length > this.depth) {
      const dropped = this.stack.shift()!;
      this.briefingQueue.push(dropped.item); // tidak hilang
    }
  }

  /** Kalimat tawaran setelah menjawab sela. Mengembalikan null bila tidak ada yang terpotong. */
  resumeOffer(summaryOfAnswer: string): string | null {
    const top = this.stack[this.stack.length - 1];
    if (!top) return null;
    return `${summaryOfAnswer} Untuk ${top.item.title} yang sebelumnya terpotong, apakah ingin saya lanjutkan?`;
  }

  /** Pengguna setuju: lanjut dari titik terpotong, atau ringkas ulang bila data berubah atau jeda lama. */
  accept(now: number, dataChanged: boolean): ResumePlan | null {
    const top = this.stack.pop();
    if (!top) return null;
    const remaining = top.item.sentences.slice(top.position);
    if (dataChanged) return { mode: "RESUMMARIZE", remaining, reason: "Data berubah selama jeda." };
    if (now - top.suspendedAt > this.staleMs) return { mode: "RESUMMARIZE", remaining, reason: "Jeda lebih dari batas." };
    return { mode: "CONTINUE", remaining };
  }

  /** Pengguna menolak: item ditahan ke Daily Briefing berikutnya. */
  decline(): SpokenItem | null {
    const top = this.stack.pop();
    if (!top) return null;
    this.briefingQueue.push(top.item);
    return top.item;
  }
}
