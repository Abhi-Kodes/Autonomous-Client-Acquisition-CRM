import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit, getSessionFromRequest } from "@/lib/auth";
import {
  runAfternoonPipeline,
  runEveningPipeline,
  runMorningPipeline,
} from "@/lib/pipeline/jobs";

const RunJobSchema = z.object({
  phase: z.enum(["morning", "afternoon", "evening"]),
  category: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  country: z.string().optional(),
  limit: z.number().int().min(1).max(20).optional(),
});

export async function POST(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!checkRateLimit(`jobs:${session.userId}`, 10, 60_000)) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  try {
    const body = RunJobSchema.parse(await req.json());
    if (body.phase === "morning") {
      const result = await runMorningPipeline({
        category: body.category,
        city: body.city,
        state: body.state,
        country: body.country,
        limit: body.limit,
      });
      return NextResponse.json({ phase: "morning", result });
    }
    if (body.phase === "afternoon") {
      const result = await runAfternoonPipeline();
      return NextResponse.json({ phase: "afternoon", result });
    }
    const result = await runEveningPipeline();
    return NextResponse.json({ phase: "evening", result });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Pipeline execution failed" },
      { status: 500 }
    );
  }
}
