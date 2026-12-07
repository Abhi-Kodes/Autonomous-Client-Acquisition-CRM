import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit, getSessionFromRequest } from "@/lib/auth";
import {
  getDashboardMetrics,
  insertOrSkipDuplicateLead,
  queryLeads,
} from "@/lib/leads-repo";
import { inspectPublicWebsiteDetails, researchLeadWithAI } from "@/lib/research/researcher";
import { scoreLead } from "@/lib/scoring/scorer";
import { verifyBusinessWebsite } from "@/lib/verifier/website-verifier";

export async function GET(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const sp = req.nextUrl.searchParams;
  const minScoreRaw = sp.get("minScore");
  const maxScoreRaw = sp.get("maxScore");

  const leads = await queryLeads({
    section: sp.get("section") || undefined,
    country: sp.get("country") || undefined,
    city: sp.get("city") || undefined,
    category: sp.get("category") || undefined,
    minScore: minScoreRaw ? Number(minScoreRaw) : undefined,
    maxScore: maxScoreRaw ? Number(maxScoreRaw) : undefined,
    websiteStatus: sp.get("websiteStatus") || undefined,
    outreachStatus: sp.get("outreachStatus") || undefined,
    search: sp.get("search") || undefined,
  });

  const metrics = await getDashboardMetrics();
  return NextResponse.json({ leads, metrics });
}

const CreateLeadSchema = z.object({
  business_name: z.string().min(2).max(160),
  business_category: z.string().min(2).max(100),
  owner_name: z.string().max(120).optional().nullable(),
  city: z.string().max(100).optional().nullable(),
  state: z.string().max(100).optional().nullable(),
  country: z.string().max(100).optional().nullable(),
  address: z.string().max(250).optional().nullable(),
  public_phone: z.string().max(40).optional().nullable(),
  public_email: z.string().email().optional().nullable().or(z.literal("")),
  candidate_website_url: z.string().max(300).optional().nullable(),
  google_business_url: z.string().max(300).optional().nullable(),
  instagram_url: z.string().max(300).optional().nullable(),
  facebook_url: z.string().max(300).optional().nullable(),
  source_urls: z.array(z.string()).optional(),
});

export async function POST(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!checkRateLimit(`leads:post:${session.userId}`, 30, 60_000)) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  try {
    const body = CreateLeadSchema.parse(await req.json());
    const { verification, extraSourceUrls } = await verifyBusinessWebsite({
      businessName: body.business_name,
      city: body.city ?? null,
      candidateUrl: body.candidate_website_url ?? null,
    });

    const pageInsights = await inspectPublicWebsiteDetails(verification.verifiedUrl);
    const mergedEmail = (body.public_email || pageInsights.publicEmail || "").trim() || null;
    const mergedInstagram = body.instagram_url || pageInsights.instagramUrl || null;
    const mergedFacebook = body.facebook_url || pageInsights.facebookUrl || null;

    const research = await researchLeadWithAI({
      businessName: body.business_name,
      category: body.business_category,
      city: body.city ?? null,
      country: body.country ?? null,
      googleRating: null,
      googleReviewCount: null,
      websiteVerification: verification,
      pageInsights,
    });

    const scoring = scoreLead({
      business_category: body.business_category,
      website_status: verification.status,
      google_business_url: body.google_business_url ?? null,
      instagram_url: mergedInstagram,
      facebook_url: mergedFacebook,
      google_rating: null,
      google_review_count: null,
      public_email: mergedEmail,
      public_phone: body.public_phone ?? null,
      business_services: research.business_services,
    });

    const result = await insertOrSkipDuplicateLead({
      business_name: body.business_name,
      business_category: body.business_category,
      owner_name: body.owner_name || pageInsights.ownerName || null,
      city: body.city ?? null,
      state: body.state ?? null,
      country: body.country ?? null,
      address: body.address ?? null,
      public_phone: body.public_phone ?? null,
      public_email: mergedEmail,
      official_website_url: verification.verifiedUrl,
      website_status: verification.status,
      website_verification: verification,
      instagram_url: mergedInstagram,
      facebook_url: mergedFacebook,
      google_business_url: body.google_business_url ?? null,
      business_services: research.business_services,
      website_need_reason: research.website_need_reason,
      recommended_features: research.recommended_features,
      source_urls: Array.from(
        new Set([...(body.source_urls ?? []), ...extraSourceUrls, ...pageInsights.sourceUrls])
      ),
      discovery_source: "manual_verified_entry",
      lead_score: scoring.score,
      priority_tier: scoring.tier,
      score_breakdown: scoring.breakdown,
      outreach_status: "researched",
      researched_at: new Date().toISOString(),
    });

    return NextResponse.json(result, { status: result.created ? 201 : 200 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Invalid lead payload" },
      { status: 400 }
    );
  }
}
