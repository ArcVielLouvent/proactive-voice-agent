import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/** AES-256-GCM untuk data yang tidak boleh tersimpan polos (token Google, isi aksi tertunda). NFR-SEC-01. */
export class SecretBox {
  private key: Buffer;
  constructor(secret: string | Buffer) {
    this.key = createHash("sha256").update(secret).digest();
  }
  /** `aad` mengikat sandi ke pemiliknya: sandi milik pengguna lain tidak bisa dibuka. */
  seal(plain: string, aad: string): string {
    const iv = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", this.key, iv);
    c.setAAD(Buffer.from(aad));
    const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64");
  }
  open(sealed: string, aad: string): string {
    const b = Buffer.from(sealed, "base64");
    const d = createDecipheriv("aes-256-gcm", this.key, b.subarray(0, 12));
    d.setAAD(Buffer.from(aad));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
  }
}
