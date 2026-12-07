import { NextRequest, NextResponse } from "next/server";
import { getSessionFromRequest } from "@/lib/auth";
import { getDb } from "@/lib/db";

export async function GET(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const db = await getDb();
  const reports = await db.queryAll(
    "SELECT * FROM daily_reports ORDER BY report_date DESC LIMIT 60"
  );
  return NextResponse.json({ reports });
}
