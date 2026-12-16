import { PARAMS } from "./params.js";

/** Digest email: jumlah dan pengirim, bukan membacakan satu per satu (FR-MAIL-05 sampai 07, UC-40). */
export interface EmailMeta {
  id: string;
  sender: string;
  important: boolean;
}

export interface DigestGroup {
  sender: string;
  count: number;
  importantCount: number;
}

export interface Digest {
  total: number;
  importantTotal: number;
  groups: DigestGroup[];
  spoken: string;
  omittedSenders: number;
  estimatedSeconds: number;
}

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
export const estimateSeconds = (s: string, wps: number = PARAMS.digest.wordsPerSecond) => words(s) / wps;

export function groupBySender(emails: EmailMeta[]): DigestGroup[] {
  const m = new Map<string, DigestGroup>();
  for (const e of emails) {
    const g = m.get(e.sender) ?? { sender: e.sender, count: 0, importantCount: 0 };
    g.count++;
    if (e.important) g.importantCount++;
    m.set(e.sender, g);
  }
  return [...m.values()].sort(
    (a, b) => b.importantCount - a.importantCount || b.count - a.count || a.sender.localeCompare(b.sender),
  );
}

function render(total: number, important: number, shown: DigestGroup[], omitted: number): string {
  if (total === 0) return "Tidak ada email baru.";
  const head = important > 0 ? `Ada ${total} email baru, ${important} di antaranya penting.` : `Ada ${total} email baru.`;
  const parts = shown.map((g) =>
    g.importantCount > 0 ? `${g.sender}, ${g.importantCount} penting` : `${g.sender}, ${g.count}`,
  );
  let body = parts.length ? ` Dari ${parts.join("; ")}` : "";
  if (omitted > 0) body += `${parts.length ? ", dan " : " Dari "}${omitted} pengirim lainnya`;
  const offer = " Mau saya bacakan yang penting dulu, atau lihat daftarnya di layar?";
  return head + body + (body ? "." : "") + offer;
}

export function buildDigest(
  emails: EmailMeta[],
  maxSeconds: number = PARAMS.digest.maxSeconds,
  maxGroups: number = PARAMS.digest.maxGroups,
): Digest {
  const groups = groupBySender(emails);
  const total = emails.length;
  const importantTotal = emails.filter((e) => e.important).length;
  let take = Math.min(maxGroups, groups.length);
  let spoken = render(total, importantTotal, groups.slice(0, take), groups.length - take);
  while (take > 0 && estimateSeconds(spoken) > maxSeconds) {
    take--;
    spoken = render(total, importantTotal, groups.slice(0, take), groups.length - take);
  }
  return {
    total,
    importantTotal,
    groups,
    spoken,
    omittedSenders: groups.length - take,
    estimatedSeconds: estimateSeconds(spoken),
  };
}
