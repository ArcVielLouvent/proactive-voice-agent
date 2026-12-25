import { httpFetch } from "../core/http.js";
import { createSign } from "node:crypto";
import type { Notification, NotificationSink } from "../worker/reminderService.js";

/** Kirim notifikasi ke HP lewat FCM HTTP v1 (pesan data; aplikasi yang memutuskan cara menampilkan). */
export interface ServiceAccount { client_email: string; private_key: string; project_id: string }
type FetchFn = typeof fetch;

export class FcmSink implements NotificationSink {
  private cached: { token: string; exp: number } | null = null;
  constructor(private sa: ServiceAccount, private devices: (userId: string) => Promise<string[]>, private fetchFn: FetchFn = httpFetch, private now: () => number = Date.now) {}

  private async accessToken() {
    if (this.cached && this.cached.exp - 60_000 > this.now()) return this.cached.token;
    const iat = Math.floor(this.now() / 1000);
    const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const data = `${enc({ alg: "RS256", typ: "JWT" })}.${enc({ iss: this.sa.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging", aud: "https://oauth2.googleapis.com/token", iat, exp: iat + 3600 })}`;
    const sig = createSign("RSA-SHA256").update(data).sign(this.sa.private_key).toString("base64url");
    const res = await this.fetchFn("https://oauth2.googleapis.com/token", {
      method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${data}.${sig}` }).toString(),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`FCM token ditolak: HTTP ${res.status}`);
    const j = (await res.json()) as { access_token: string; expires_in: number };
    this.cached = { token: j.access_token, exp: this.now() + j.expires_in * 1000 };
    return j.access_token;
  }

  /** Gagal (melempar) bila tidak satu pun perangkat menerima, agar pengingat tidak ditandai terkirim. */
  async send(userId: string, n: Notification) {
    const tokens = await this.devices(userId);
    if (!tokens.length) throw new Error("belum ada perangkat terdaftar");
    const auth = await this.accessToken();
    let ok = 0;
    for (const token of tokens) {
      const res = await this.fetchFn(`https://fcm.googleapis.com/v1/projects/${this.sa.project_id}/messages:send`, {
        method: "POST", headers: { authorization: `Bearer ${auth}`, "content-type": "application/json" },
        body: JSON.stringify({ message: { token, android: { priority: "HIGH" }, data: { channel: n.channel, title: n.title, body: n.body } } }),
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) ok++;
    }
    if (!ok) throw new Error("FCM menolak semua perangkat");
  }
}
