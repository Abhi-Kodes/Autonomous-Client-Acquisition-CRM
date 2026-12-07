import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionFromRequest } from "@/lib/auth";
import { getDb } from "@/lib/db";

const CampaignSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(2).max(120),
  categories: z.array(z.string().min(2)).min(1),
  locations: z
    .array(
      z.object({
        city: z.string().min(1),
        state: z.string().optional(),
        country: z.string().min(1),
      })
    )
    .min(1),
  is_active: z.boolean().default(true),
  max_leads_per_run: z.number().int().min(1).max(60).default(15),
});

export async function GET(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const db = await getDb();
  const rows = await db.queryAll("SELECT * FROM campaigns ORDER BY created_at DESC");
  const campaigns = rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    categories: JSON.parse(String(r.categories_json || "[]")),
    locations: JSON.parse(String(r.locations_json || "[]")),
    is_active: Boolean(Number(r.is_active ?? 1)),
    max_leads_per_run: Number(r.max_leads_per_run ?? 15),
    created_at: String(r.created_at),
    updated_at: String(r.updated_at),
  }));

  return NextResponse.json({ campaigns });
}

export async function POST(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const body = CampaignSchema.parse(await req.json());
    const db = await getDb();
    const id = randomUUID();
    const now = new Date().toISOString();

    await db.execute(
      `INSERT INTO campaigns (id, name, categories_json, locations_json, is_active, max_leads_per_run, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        body.name,
        JSON.stringify(body.categories),
        JSON.stringify(body.locations),
        body.is_active ? 1 : 0,
        body.max_leads_per_run,
        now,
        now,
      ]
    );
    return NextResponse.json({ id, created: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Invalid campaign" },
      { status: 400 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const body = CampaignSchema.extend({ id: z.string().min(1) }).parse(await req.json());
    const db = await getDb();
    const now = new Date().toISOString();
    await db.execute(
      `UPDATE campaigns
       SET name = ?, categories_json = ?, locations_json = ?, is_active = ?, max_leads_per_run = ?, updated_at = ?
       WHERE id = ?`,
      [
        body.name,
        JSON.stringify(body.categories),
        JSON.stringify(body.locations),
        body.is_active ? 1 : 0,
        body.max_leads_per_run,
        now,
        body.id,
      ]
    );
    return NextResponse.json({ updated: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Invalid campaign" },
      { status: 400 }
    );
  }
}
