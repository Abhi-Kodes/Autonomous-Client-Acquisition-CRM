import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionFromRequest } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { addToSuppressionList } from "@/lib/email/sender";

export async function GET(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const db = await getDb();
  const entries = await db.queryAll(
    "SELECT * FROM suppression_list ORDER BY created_at DESC"
  );
  return NextResponse.json({ entries });
}

const SuppressSchema = z.object({
  email: z.string().email(),
  reason: z.enum(["unsubscribed", "declined", "bounced", "manual"]).default("manual"),
});

export async function POST(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const body = SuppressSchema.parse(await req.json());
    await addToSuppressionList({ email: body.email, reason: body.reason });
    return NextResponse.json({ added: true }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Invalid email" },
      { status: 400 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const id = req.nextUrl.searchParams.get("id");
  if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 });

  const db = await getDb();
  await db.execute("DELETE FROM suppression_list WHERE id = ?", [id]);
  return NextResponse.json({ deleted: true });
}
