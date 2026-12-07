import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionFromRequest } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { sendQueuedOutreachEmail } from "@/lib/email/sender";

export async function GET(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const db = await getDb();
  const rows = await db.queryAll(
    `SELECT o.*, l.business_name, l.city, l.country, l.lead_score, l.website_status
     FROM outreach_emails o
     LEFT JOIN leads l ON o.lead_id = l.id
     ORDER BY o.created_at DESC
     LIMIT 200`
  );
  return NextResponse.json({ emails: rows });
}

const OutreachActionSchema = z.object({
  action: z.enum(["approve_and_send", "edit_draft", "cancel", "batch_approve_send"]),
  id: z.string().optional(),
  ids: z.array(z.string()).optional(),
  subject: z.string().min(3).max(160).optional(),
  body_text: z.string().min(20).max(4000).optional(),
});

export async function POST(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const body = OutreachActionSchema.parse(await req.json());
    const db = await getDb();

    if (body.action === "edit_draft" && body.id) {
      if (body.subject) {
        await db.execute("UPDATE outreach_emails SET subject = ? WHERE id = ?", [
          body.subject,
          body.id,
        ]);
      }
      if (body.body_text) {
        const html = `<div style="font-family:sans-serif;line-height:1.6;">${body.body_text
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/\n/g, "<br/>")}</div>`;
        await db.execute(
          "UPDATE outreach_emails SET body_text = ?, body_html = ? WHERE id = ?",
          [body.body_text, html, body.id]
        );
      }
      return NextResponse.json({ updated: true });
    }

    if (body.action === "cancel" && body.id) {
      await db.execute(
        "UPDATE outreach_emails SET status = 'cancelled' WHERE id = ?",
        [body.id]
      );
      return NextResponse.json({ cancelled: true });
    }

    if (body.action === "approve_and_send" && body.id) {
      const now = new Date().toISOString();
      await db.execute(
        "UPDATE outreach_emails SET status = 'approved', approved_at = ? WHERE id = ? AND status = 'pending_approval'",
        [now, body.id]
      );
      const result = await sendQueuedOutreachEmail(body.id);
      if (!result.sent) {
        return NextResponse.json({ error: result.error, sent: false }, { status: 400 });
      }
      return NextResponse.json({ sent: true });
    }

    if (body.action === "batch_approve_send") {
      const targetIds = body.ids ?? [];
      let sentCount = 0;
      const errors: string[] = [];
      const now = new Date().toISOString();

      for (const id of targetIds) {
        await db.execute(
          "UPDATE outreach_emails SET status = 'approved', approved_at = ? WHERE id = ? AND status = 'pending_approval'",
          [now, id]
        );
        const r = await sendQueuedOutreachEmail(id);
        if (r.sent) sentCount++;
        else if (r.error) errors.push(r.error);
      }

      return NextResponse.json({ sentCount, errors: Array.from(new Set(errors)) });
    }

    return NextResponse.json({ error: "Invalid action or missing id" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Invalid outreach action" },
      { status: 400 }
    );
  }
}
