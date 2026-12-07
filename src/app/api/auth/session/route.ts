import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  checkRateLimit,
  ensureAdminSeeded,
  getSessionFromRequest,
  hashPassword,
  SESSION_COOKIE,
  signSessionToken,
  verifyPassword,
} from "@/lib/auth";
import { getDb } from "@/lib/db";

const AuthBodySchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(128),
  mode: z.enum(["login", "setup"]).optional(),
});

export async function GET(req: NextRequest) {
  const { hasUsers } = await ensureAdminSeeded();
  const session = getSessionFromRequest(req);
  return NextResponse.json({
    authenticated: Boolean(session),
    hasUsers,
    user: session ? { id: session.userId, email: session.email } : null,
  });
}

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for") || "local";
  if (!checkRateLimit(`auth:${ip}`, 15, 60_000)) {
    return NextResponse.json({ error: "Too many authentication attempts" }, { status: 429 });
  }

  try {
    const body = AuthBodySchema.parse(await req.json());
    const db = await getDb();
    const { hasUsers } = await ensureAdminSeeded();
    const email = body.email.trim().toLowerCase();

    let user = await db.queryOne<{ id: string; email: string; password_hash: string }>(
      "SELECT id, email, password_hash FROM users WHERE LOWER(email) = ?",
      [email]
    );

    if (!hasUsers || body.mode === "setup") {
      if (hasUsers) {
        return NextResponse.json(
          { error: "Owner account is already initialized. Please sign in." },
          { status: 400 }
        );
      }
      const userId = randomUUID();
      await db.execute(
        "INSERT INTO users (id, email, password_hash, role, created_at) VALUES (?, ?, ?, 'owner', ?)",
        [userId, email, hashPassword(body.password), new Date().toISOString()]
      );
      user = { id: userId, email, password_hash: "" };
    } else {
      if (!user || !verifyPassword(body.password, user.password_hash)) {
        return NextResponse.json({ error: "Invalid email or password" }, { status: 401 });
      }
    }

    const token = signSessionToken({
      userId: user.id,
      email: user.email,
      exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
    });

    const res = NextResponse.json({
      authenticated: true,
      user: { id: user.id, email: user.email },
    });
    res.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      secure:
        process.env.NODE_ENV === "production" &&
        (process.env.APP_URL || "").startsWith("https://"),
      path: "/",
      maxAge: 7 * 24 * 60 * 60,
    });
    return res;
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Invalid request" },
      { status: 400 }
    );
  }
}

export async function DELETE() {
  const res = NextResponse.json({ authenticated: false });
  res.cookies.delete(SESSION_COOKIE);
  return res;
}
