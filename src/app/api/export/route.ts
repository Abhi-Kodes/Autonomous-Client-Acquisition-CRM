import { NextRequest, NextResponse } from "next/server";
import { getSessionFromRequest } from "@/lib/auth";
import { leadsToCsvBuffer, leadsToExcelBuffer } from "@/lib/export";
import { queryLeads } from "@/lib/leads-repo";

export async function GET(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const sp = req.nextUrl.searchParams;
  const format = sp.get("format") === "xlsx" ? "xlsx" : "csv";
  const minScoreRaw = sp.get("minScore");

  const leads = await queryLeads({
    section: sp.get("section") || undefined,
    country: sp.get("country") || undefined,
    city: sp.get("city") || undefined,
    category: sp.get("category") || undefined,
    minScore: minScoreRaw ? Number(minScoreRaw) : undefined,
    websiteStatus: sp.get("websiteStatus") || undefined,
    outreachStatus: sp.get("outreachStatus") || undefined,
    search: sp.get("search") || undefined,
  });

  const dateTag = new Date().toISOString().slice(0, 10);

  if (format === "xlsx") {
    const buffer = await leadsToExcelBuffer(leads);
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="leads-${dateTag}.xlsx"`,
      },
    });
  }

  const csvBuf = leadsToCsvBuffer(leads);
  return new NextResponse(new Uint8Array(csvBuf), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="leads-${dateTag}.csv"`,
    },
  });
}
