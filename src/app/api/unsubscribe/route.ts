import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { addToSuppressionList } from "@/lib/email/sender";

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { token?: string };
  const token = body.token || req.nextUrl.searchParams.get("token");
  if (!token) {
    return NextResponse.json({ error: "Missing unsubscribe token" }, { status: 400 });
  }

  const db = await getDb();
  const row = await db.queryOne<{ id: string; lead_id: string; to_email: string }>(
    "SELECT id, lead_id, to_email FROM outreach_emails WHERE unsubscribe_token = ?",
    [token]
  );

  if (!row) {
    return NextResponse.json({ error: "Invalid unsubscribe token" }, { status: 404 });
  }

  const now = new Date().toISOString();
  await addToSuppressionList({
    email: row.to_email,
    reason: "unsubscribed",
    sourceLeadId: row.lead_id,
  });

  await db.execute(
    "UPDATE leads SET outreach_status = 'unsubscribed', is_hot = 0, updated_at = ? WHERE id = ?",
    [now, row.lead_id]
  );
  await db.execute(
    "UPDATE outreach_emails SET status = 'cancelled' WHERE lead_id = ? AND status IN ('pending_approval', 'approved')",
    [row.lead_id]
  );

  return NextResponse.json({ unsubscribed: true, email: row.to_email });
}
