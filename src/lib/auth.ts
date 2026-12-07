import { createHmac, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { NextRequest } from "next/server";
import { getAppConfig } from "./config";
import { getDb } from "./db";

const SESSION_COOKIE_NAME = "acq_session";

function getSigningSecret(): string {
  const cfg = getAppConfig();
  if (cfg.sessionSecret && cfg.sessionSecret.length >= 16) {
    return cfg.sessionSecret;
  }
  // Deterministic fallback per process if user forgot SESSION_SECRET in local dev
  if (!(globalThis as Record<string, unknown>).__acqEphemeralSecret) {
    (globalThis as Record<string, unknown>).__acqEphemeralSecret = randomBytes(32).toString("hex");
  }
  return (globalThis as Record<string, unknown>).__acqEphemeralSecret as string;
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(":");
  if (!salt || !keyHex) return false;
  const derived = scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, "hex");
  if (derived.length !== keyBuf.length) return false;
  return timingSafeEqual(derived, keyBuf);
}

export interface SessionPayload {
  userId: string;
  email: string;
  exp: number;
}

export function signSessionToken(payload: SessionPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = createHmac("sha256", getSigningSecret()).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string | undefined | null): SessionPayload | null {
  if (!token || !token.includes(".")) return null;
  const [encoded, sig] = token.split(".");
  if (!encoded || !sig) return null;
  const expectedSig = createHmac("sha256", getSigningSecret())
    .update(encoded)
    .digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as SessionPayload;
    if (!parsed.userId || !parsed.email || !parsed.exp || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function ensureAdminSeeded(): Promise<{ hasUsers: boolean }> {
  const db = await getDb();
  const row = await db.queryOne<{ cnt: number | string }>("SELECT COUNT(*) AS cnt FROM users");
  const count = Number(row?.cnt ?? 0);
  if (count > 0) return { hasUsers: true };

  const cfg = getAppConfig();
  if (cfg.adminEmail && cfg.adminPassword && cfg.adminPassword !== "change-this-strong-password") {
    await db.execute(
      "INSERT INTO users (id, email, password_hash, role, created_at) VALUES (?, ?, ?, 'owner', ?)",
      [randomUUID(), cfg.adminEmail.toLowerCase(), hashPassword(cfg.adminPassword), new Date().toISOString()]
    );
    return { hasUsers: true };
  }
  return { hasUsers: false };
}

export async function getSessionFromCookies(): Promise<SessionPayload | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  return verifySessionToken(token);
}

export function getSessionFromRequest(req: NextRequest): SessionPayload | null {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  return verifySessionToken(token);
}

export function isAuthorizedCronRequest(req: NextRequest): boolean {
  const cfg = getAppConfig();
  if (!cfg.cronSecret) return false;
  const auth = req.headers.get("authorization") || "";
  const expected = `Bearer ${cfg.cronSecret}`;
  const a = Buffer.from(auth);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export const SESSION_COOKIE = SESSION_COOKIE_NAME;

// In-memory sliding window rate limiter
const rateBuckets = new Map<string, number[]>();

export function checkRateLimit(key: string, maxRequests = 60, windowMs = 60_000): boolean {
  const now = Date.now();
  const cutoff = now - windowMs;
  const arr = (rateBuckets.get(key) ?? []).filter((t) => t > cutoff);
  if (arr.length >= maxRequests) {
    rateBuckets.set(key, arr);
    return false;
  }
  arr.push(now);
  rateBuckets.set(key, arr);
  return true;
}
