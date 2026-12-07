import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionFromRequest } from "@/lib/auth";
import {
  getMaskedIntegrationSettings,
  saveIntegrationValues,
} from "@/lib/integrations-store";
import { logEvent } from "@/lib/logger";

export async function GET(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const fields = await getMaskedIntegrationSettings();
  return NextResponse.json({ fields });
}

const SaveIntegrationsSchema = z.object({
  values: z.record(z.string(), z.string()).default({}),
  clearKeys: z.array(z.string()).optional().default([]),
});

export async function POST(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = SaveIntegrationsSchema.parse(await req.json());
    const result = await saveIntegrationValues(body.values, body.clearKeys);
    await logEvent("info", "system.integrations", "Updated API integration settings", {
      updatedKeys: result.updatedKeys,
      syncedEnvFile: result.syncedEnvFile,
    });
    const fields = await getMaskedIntegrationSettings();
    return NextResponse.json({
      updatedKeys: result.updatedKeys,
      syncedEnvFile: result.syncedEnvFile,
      fields,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save integration keys" },
      { status: 400 }
    );
  }
}
