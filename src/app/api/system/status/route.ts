import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionFromRequest } from "@/lib/auth";
import { getAppConfig, getIntegrationStatuses } from "@/lib/config";
import { getDb, getSetting, setSetting } from "@/lib/db";
import { getEmailsSentTodayCount } from "@/lib/email/sender";

export async function GET(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const db = await getDb();
  const cfg = getAppConfig();
  const outreachMode = (await getSetting("outreach_mode", cfg.outreachMode)) as
    | "approval"
    | "autonomous";
  const dailyEmailLimit = Number(
    await getSetting("daily_email_limit", String(cfg.dailyEmailLimit))
  );
  const cronMorning = await getSetting("cron_morning", cfg.cronMorning);
  const cronAfternoon = await getSetting("cron_afternoon", cfg.cronAfternoon);
  const cronEvening = await getSetting("cron_evening", cfg.cronEvening);
  const cronTz = await getSetting("cron_tz", cfg.cronTz);
  const emailsSentToday = await getEmailsSentTodayCount();

  const logs = await db.queryAll(
    "SELECT * FROM system_logs ORDER BY created_at DESC LIMIT 30"
  );

  return NextResponse.json({
    database: { type: db.dialect, connected: true },
    outreachMode,
    dailyEmailLimit,
    emailsSentToday,
    schedules: { cronMorning, cronAfternoon, cronEvening, cronTz },
    integrations: getIntegrationStatuses(),
    logs,
  });
}

const UpdateSettingsSchema = z.object({
  outreachMode: z.enum(["approval", "autonomous"]).optional(),
  dailyEmailLimit: z.number().int().min(1).max(200).optional(),
  cronMorning: z.string().min(5).max(50).optional(),
  cronAfternoon: z.string().min(5).max(50).optional(),
  cronEvening: z.string().min(5).max(50).optional(),
  cronTz: z.string().min(2).max(60).optional(),
});

export async function PATCH(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = UpdateSettingsSchema.parse(await req.json());
    if (body.outreachMode) await setSetting("outreach_mode", body.outreachMode);
    if (body.dailyEmailLimit !== undefined) {
      await setSetting("daily_email_limit", String(body.dailyEmailLimit));
    }
    if (body.cronMorning) await setSetting("cron_morning", body.cronMorning);
    if (body.cronAfternoon) await setSetting("cron_afternoon", body.cronAfternoon);
    if (body.cronEvening) await setSetting("cron_evening", body.cronEvening);
    if (body.cronTz) await setSetting("cron_tz", body.cronTz);

    return NextResponse.json({ updated: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Invalid settings" },
      { status: 400 }
    );
  }
}
