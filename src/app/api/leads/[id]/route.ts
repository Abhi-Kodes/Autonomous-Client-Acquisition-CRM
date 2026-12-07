import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionFromRequest } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { addToSuppressionList } from "@/lib/email/sender";
import { mapLeadRow } from "@/lib/leads-repo";
import { scoreLeadRecord } from "@/lib/scoring/scorer";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = getSessionFromRequest(req);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await context.params;
  const db = await getDb();
  const row = await db.queryOne("SELECT * FROM leads WHERE id = ?", [id]);
  if (!row) return NextResponse.json({ error: "Lead not found" }, { status: 404 });

  const emails = await db.queryAll(
    "SELECT * FROM outreach_emails WHERE lead_id = ? ORDER BY created_at DESC",
    [id]
  );
  const conversations = await db.queryAll(
    "SELECT * FROM email_conversations WHERE lead_id = ? ORDER BY received_at ASC",
    [id]
  );

  return NextResponse.json({
    lead: mapLeadRow(row),
    outreachEmails: emails,
    conversations,
  });
}

const PatchLeadSchema = z.object({
  outreach_status: z
    .enum([
      "discovered",
      "researched",
      "draft_pending_approval",
      "queued",
      "sent",
      "delivered",
      "interested",
      "follow_up_required",
      "not_interested",
      "unsubscribed",
      "converted",
      "failed",
    ])
    .optional(),
  website_status: z
    .enum(["no_website", "social_only", "outdated", "active_modern", "needs_verification"])
    .optional(),
  public_email: z.string().email().nullable().optional(),
  public_phone: z.string().max(40).nullable().optional(),
  owner_name: z.string().max(120).nullable().optional(),
  is_hot: z.boolean().optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = getSessionFromRequest(req);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await context.params;
  const db = await getDb();
  const existing = await db.queryOne("SELECT * FROM leads WHERE id = ?", [id]);
  if (!existing) return NextResponse.json({ error: "Lead not found" }, { status: 404 });

  try {
    const body = PatchLeadSchema.parse(await req.json());
    const now = new Date().toISOString();
    const current = mapLeadRow(existing);

    const updatedCandidate = {
      ...current,
      website_status: body.website_status ?? current.website_status,
      public_email: body.public_email !== undefined ? body.public_email : current.public_email,
      public_phone: body.public_phone !== undefined ? body.public_phone : current.public_phone,
    };

    const reScored = scoreLeadRecord(updatedCandidate);

    await db.execute(
      `UPDATE leads
       SET outreach_status = ?, website_status = ?, public_email = ?, public_phone = ?,
           owner_name = ?, is_hot = ?, lead_score = ?, priority_tier = ?,
           score_breakdown_json = ?, updated_at = ?
       WHERE id = ?`,
      [
        body.outreach_status ?? current.outreach_status,
        updatedCandidate.website_status,
        updatedCandidate.public_email ? updatedCandidate.public_email.toLowerCase() : null,
        updatedCandidate.public_phone,
        body.owner_name !== undefined ? body.owner_name : current.owner_name,
        body.is_hot !== undefined ? (body.is_hot ? 1 : 0) : current.is_hot ? 1 : 0,
        reScored.score,
        reScored.tier,
        JSON.stringify(reScored.breakdown),
        now,
        id,
      ]
    );

    if (
      (body.outreach_status === "unsubscribed" || body.outreach_status === "not_interested") &&
      updatedCandidate.public_email
    ) {
      await addToSuppressionList({
        email: updatedCandidate.public_email,
        reason: body.outreach_status === "unsubscribed" ? "unsubscribed" : "declined",
        sourceLeadId: id,
      });
    }

    const updated = await db.queryOne("SELECT * FROM leads WHERE id = ?", [id]);
    return NextResponse.json({ lead: mapLeadRow(updated!) });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Invalid update" },
      { status: 400 }
    );
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = getSessionFromRequest(req);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await context.params;
  const db = await getDb();
  await db.execute("DELETE FROM outreach_emails WHERE lead_id = ?", [id]);
  await db.execute("DELETE FROM email_conversations WHERE lead_id = ?", [id]);
  await db.execute("DELETE FROM leads WHERE id = ?", [id]);
  return NextResponse.json({ deleted: true });
}
