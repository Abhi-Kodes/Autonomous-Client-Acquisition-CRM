import { NextRequest, NextResponse } from "next/server";
import { getSessionFromRequest } from "@/lib/auth";
import { getDb } from "@/lib/db";

export async function GET(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const db = await getDb();
  const rows = await db.queryAll(
    "SELECT * FROM notifications ORDER BY created_at DESC LIMIT 50"
  );
  const notifications = rows.map((r) => ({
    id: String(r.id),
    lead_id: r.lead_id ? String(r.lead_id) : null,
    type: String(r.type),
    title: String(r.title),
    message: String(r.message),
    channels_sent: JSON.parse(String(r.channels_sent_json || "[]")),
    is_read: Boolean(Number(r.is_read ?? 0)),
    created_at: String(r.created_at),
  }));
  return NextResponse.json({ notifications });
}

export async function PATCH(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const db = await getDb();
  const body = (await req.json().catch(() => ({}))) as { id?: string };
  if (body.id) {
    await db.execute("UPDATE notifications SET is_read = 1 WHERE id = ?", [body.id]);
  } else {
    await db.execute("UPDATE notifications SET is_read = 1");
  }
  return NextResponse.json({ updated: true });
}
