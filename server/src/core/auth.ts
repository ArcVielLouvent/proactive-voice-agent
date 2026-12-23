import { createHmac, createPublicKey, createVerify, timingSafeEqual, type JsonWebKey } from "node:crypto";

/** Autentikasi API (NFR-SEC-02): token akses berumur pendek (JWT HS256) dan pembatasan laju. */
export interface Claims { sub: string; kind: "google" | "demo"; iat: number; exp: number }

export const TOKEN_TTL_SEC = { google: 60 * 60, demo: 12 * 60 * 60 } as const;

const b64 = (v: string | Buffer) => Buffer.from(v).toString("base64url");
const HEADER = b64(JSON.stringify({ alg: "HS256", typ: "JWT" }));
const sign = (data: string, secret: string) => createHmac("sha256", secret).update(data).digest("base64url");

export function issueToken(secret: string, sub: string, kind: Claims["kind"], nowMs = Date.now()): { token: string; expiresIn: number } {
  const iat = Math.floor(nowMs / 1000);
  const expiresIn = TOKEN_TTL_SEC[kind];
  const data = `${HEADER}.${b64(JSON.stringify({ sub, kind, iat, exp: iat + expiresIn }))}`;
  return { token: `${data}.${sign(data, secret)}`, expiresIn };
}

/** Mengembalikan null bila tanda tangan, format, atau masa berlaku salah. Header alg tidak pernah dipercaya. */
export function verifyToken(secret: string, token: string, nowMs = Date.now()): Claims | null {
  const [h, p, s, extra] = token.split(".");
  if (!h || !p || !s || extra !== undefined || h !== HEADER) return null;
  const want = Buffer.from(sign(`${h}.${p}`, secret));
  const got = Buffer.from(s);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const c = JSON.parse(Buffer.from(p, "base64url").toString("utf8")) as Claims;
    if (typeof c.sub !== "string" || (c.kind !== "google" && c.kind !== "demo")) return null;
    return c.exp > Math.floor(nowMs / 1000) ? c : null;
  } catch {
    return null;
  }
}

export const bearer = (authorization: unknown): string | null =>
  typeof authorization === "string" && authorization.startsWith("Bearer ") ? authorization.slice(7).trim() || null : null;

/** Jendela tetap per kunci, di memori (cukup untuk satu proses). */
export class RateLimiter {
  private hits = new Map<string, { start: number; n: number }>();
  constructor(private now: () => number = Date.now) {}
  allow(key: string, limit: number, windowMs = 60_000): boolean {
    const t = this.now();
    const h = this.hits.get(key);
    if (!h || t - h.start >= windowMs) {
      if (this.hits.size > 10_000) this.hits.clear();
      this.hits.set(key, { start: t, n: 1 });
      return true;
    }
    return ++h.n <= limit;
  }
}

// ------------------------------------------------------------- Google ID token (RS256)
export interface GoogleIdentity { sub: string; email?: string; name?: string }
export type Jwk = JsonWebKey & { kid?: string };

export function verifyGoogleIdToken(idToken: string, keys: Jwk[], clientId: string, nowMs = Date.now()): GoogleIdentity | null {
  try {
    const [h, p, s] = idToken.split(".");
    if (!h || !p || !s) return null;
    const header = JSON.parse(Buffer.from(h, "base64url").toString("utf8")) as { alg?: string; kid?: string };
    if (header.alg !== "RS256") return null;
    const jwk = keys.find((k) => k.kid === header.kid);
    if (!jwk) return null;
    const ok = createVerify("RSA-SHA256").update(`${h}.${p}`).verify(createPublicKey({ key: jwk, format: "jwk" }), Buffer.from(s, "base64url"));
    if (!ok) return null;
    const c = JSON.parse(Buffer.from(p, "base64url").toString("utf8")) as Record<string, unknown>;
    if (c.iss !== "https://accounts.google.com" && c.iss !== "accounts.google.com") return null;
    if (c.aud !== clientId || typeof c.exp !== "number" || c.exp * 1000 <= nowMs || typeof c.sub !== "string") return null;
    return { sub: c.sub, ...(typeof c.email === "string" ? { email: c.email } : {}), ...(typeof c.name === "string" ? { name: c.name } : {}) };
  } catch {
    return null;
  }
}
