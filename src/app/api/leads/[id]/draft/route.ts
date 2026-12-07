import { NextRequest, NextResponse } from "next/server";
import { getSessionFromRequest } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { mapLeadRow } from "@/lib/leads-repo";
import { queueOutreachDraftForLead } from "@/lib/outreach/generator";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = getSessionFromRequest(req);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await context.params;
  const db = await getDb();
  const row = await db.queryOne("SELECT * FROM leads WHERE id = ?", [id]);
  if (!row) return NextResponse.json({ error: "Lead not found" }, { status: 404 });

  const result = await queueOutreachDraftForLead(mapLeadRow(row));
  if (!result.created) {
    return NextResponse.json({ error: result.reason }, { status: 400 });
  }
  return NextResponse.json(result, { status: 201 });
}
