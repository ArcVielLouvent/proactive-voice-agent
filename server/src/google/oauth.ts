import { httpFetch } from "../core/http.js";
import { verifyGoogleIdToken, type GoogleIdentity, type Jwk } from "../core/auth.js";
import { SecretBox } from "../core/crypto.js";
import type { AccountStore } from "../db/stores.js";

/** OAuth Google: kode otorisasi server dari Android ditukar di backend; refresh token disimpan terenkripsi. */
export interface GoogleConfig { clientId: string; clientSecret: string }
type FetchFn = typeof fetch;

export const GOOGLE_SCOPES = [
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.send",
  "https://www.googleapis.com/auth/calendar.events",
];

export class GoogleError extends Error {
  constructor(public status: number, what: string) { super(`${what}: HTTP ${status}`); }
}

export class GoogleAuth {
  private cache = new Map<string, { token: string; exp: number }>();
  private keys: { at: number; list: Jwk[] } | null = null;
  constructor(private cfg: GoogleConfig, private accounts: AccountStore, private box: SecretBox, private fetchFn: FetchFn = httpFetch, private now: () => number = Date.now) {}

  private async token(params: Record<string, string>) {
    const res = await this.fetchFn("https://oauth2.googleapis.com/token", {
      method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: this.cfg.clientId, client_secret: this.cfg.clientSecret, ...params }).toString(),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new GoogleError(res.status, "token Google ditolak");
    return (await res.json()) as { access_token: string; refresh_token?: string; id_token?: string; expires_in: number; scope?: string };
  }

  private async identity(idToken: string): Promise<GoogleIdentity | null> {
    if (!this.keys || this.now() - this.keys.at > 3_600_000) {
      const res = await this.fetchFn("https://www.googleapis.com/oauth2/v3/certs", { signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw new GoogleError(res.status, "kunci publik Google");
      this.keys = { at: this.now(), list: ((await res.json()) as { keys: Jwk[] }).keys };
    }
    return verifyGoogleIdToken(idToken, this.keys.list, this.cfg.clientId, this.now());
  }

  get clientId() { return this.cfg.clientId; }

  /**
   * Masuk dan sambungkan. Android mengirim serverAuthCode; ID token diambil dari hasil penukarannya.
   * `missing` berisi izin yang tidak dicentang pengguna.
   */
  async signIn(input: { serverAuthCode?: string; idToken?: string }): Promise<{ userId: string; linked: boolean; missing: string[]; email?: string } | null> {
    const t = input.serverAuthCode ? await this.token({ grant_type: "authorization_code", code: input.serverAuthCode, redirect_uri: "" }) : null;
    const idToken = t?.id_token ?? input.idToken;
    const who = idToken ? await this.identity(idToken) : null;
    if (!who) return null;
    const userId = await this.accounts.upsertUser(who);
    if (t?.refresh_token) {
      await this.accounts.saveTokens({ userId, googleSub: who.sub, refreshTokenEnc: this.box.seal(t.refresh_token, userId), scopes: t.scope ?? "" });
      this.cache.set(userId, { token: t.access_token, exp: this.now() + t.expires_in * 1000 });
    }
    const account = await this.accounts.get(userId);
    const granted = (t?.scope ?? account?.scopes ?? "").split(" ");
    return { userId, linked: !!account, missing: account ? GOOGLE_SCOPES.filter((x) => !granted.includes(x)) : [], ...(who.email ? { email: who.email } : {}) };
  }

  /** Putuskan: cabut izin di Google dan hapus token tersimpan. Penghapusan lokal tetap jalan bila Google gagal. */
  async disconnect(userId: string): Promise<{ revoked: boolean }> {
    const acc = await this.accounts.get(userId);
    let revoked = false;
    if (acc) {
      try {
        const res = await this.fetchFn("https://oauth2.googleapis.com/revoke", {
          method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ token: this.box.open(acc.refreshTokenEnc, userId) }).toString(),
          signal: AbortSignal.timeout(10_000),
        });
        revoked = res.ok;
      } catch { /* token lokal tetap dihapus */ }
    }
    await this.accounts.unlink(userId);
    this.cache.delete(userId);
    return { revoked };
  }

  async accessToken(userId: string): Promise<string> {
    const hit = this.cache.get(userId);
    if (hit && hit.exp - 60_000 > this.now()) return hit.token;
    const acc = await this.accounts.get(userId);
    if (!acc) throw new GoogleError(401, "akun Google belum tersambung");
    const t = await this.token({ grant_type: "refresh_token", refresh_token: this.box.open(acc.refreshTokenEnc, userId) });
    this.cache.set(userId, { token: t.access_token, exp: this.now() + t.expires_in * 1000 });
    return t.access_token;
  }

  async call(userId: string, url: string, init: RequestInit = {}): Promise<unknown> {
    const res = await this.fetchFn(url, {
      ...init,
      headers: { authorization: `Bearer ${await this.accessToken(userId)}`, "content-type": "application/json" },
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status === 404) return null;
    if (res.status === 204) return {}; // hapus berhasil tanpa isi
    if (!res.ok) throw new GoogleError(res.status, "Google API");
    return res.json();
  }
}
