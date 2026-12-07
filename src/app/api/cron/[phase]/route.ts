import { NextRequest, NextResponse } from "next/server";
import { isAuthorizedCronRequest } from "@/lib/auth";
import {
  runAfternoonPipeline,
  runEveningPipeline,
  runMorningPipeline,
} from "@/lib/pipeline/jobs";

async function handleCron(
  req: NextRequest,
  context: { params: Promise<{ phase: string }> }
) {
  if (!isAuthorizedCronRequest(req)) {
    return NextResponse.json({ error: "Unauthorized cron trigger" }, { status: 401 });
  }

  const { phase } = await context.params;
  if (phase === "morning") {
    return NextResponse.json({ phase, result: await runMorningPipeline() });
  }
  if (phase === "afternoon") {
    return NextResponse.json({ phase, result: await runAfternoonPipeline() });
  }
  if (phase === "evening") {
    return NextResponse.json({ phase, result: await runEveningPipeline() });
  }
  return NextResponse.json({ error: "Unknown phase" }, { status: 404 });
}

export const GET = handleCron;
export const POST = handleCron;
