import { createHash } from "node:crypto";

/**
 * Log audit hanya-tambah dengan rantai hash (NFR-SEC-03, FR-APPR-07).
 * Isi `detail` WAJIB sudah tersamar; rantai hanya mendeteksi perubahan, bukan mencegahnya.
 */
export interface AuditEntry { seq: number; event: string; detail: string; at: number; prevHash: string; hash: string }

const GENESIS = "0".repeat(64);
const digest = (prev: string, seq: number, event: string, detail: string, at: number) =>
  createHash("sha256").update(`${prev}|${seq}|${event}|${detail}|${at}`).digest("hex");

export class AuditChain {
  readonly entries: AuditEntry[] = [];
  static hashOf = digest;

  append(event: string, detail: string, at: number): AuditEntry {
    const prev = this.entries.length ? this.entries[this.entries.length - 1]!.hash : GENESIS;
    const seq = this.entries.length + 1;
    const e: AuditEntry = { seq, event, detail, at, prevHash: prev, hash: digest(prev, seq, event, detail, at) };
    this.entries.push(e);
    return e;
  }

  verify(entries: AuditEntry[] = this.entries): { ok: boolean; brokenAt?: number } {
    let prev = GENESIS;
    for (const e of entries) {
      if (e.prevHash !== prev || e.hash !== digest(prev, e.seq, e.event, e.detail, e.at)) return { ok: false, brokenAt: e.seq };
      prev = e.hash;
    }
    return { ok: true };
  }
}
