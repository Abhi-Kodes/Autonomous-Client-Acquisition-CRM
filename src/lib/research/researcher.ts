import * as cheerio from "cheerio";
import { z } from "zod";
import { generateJsonWithGemini, isGeminiConfigured } from "../ai/gemini";
import { logEvent } from "../logger";
import type { WebsiteVerificationResult } from "../types";
import { extractSocialClassification } from "../verifier/website-verifier";

const IGNORED_EMAIL_DOMAINS = [
  "example.com",
  "sentry.io",
  "wixpress.com",
  "w3.org",
  "schema.org",
  "googleapis.com",
  "googleusercontent.com",
  "cloudflare.com",
];

const IGNORED_EMAIL_PREFIXES = ["noreply@", "no-reply@", "donotreply@", "mailer-daemon@"];

const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;

function isValidPublicBusinessEmail(email: string): boolean {
  const lower = email.toLowerCase().trim();
  if (lower.length > 120) return false;
  if (/\.(png|jpg|jpeg|gif|svg|webp|css|js|woff|woff2)$/i.test(lower)) return false;
  if (IGNORED_EMAIL_PREFIXES.some((p) => lower.startsWith(p))) return false;
  const domain = lower.split("@")[1] || "";
  if (!domain || IGNORED_EMAIL_DOMAINS.some((d) => domain === d || domain.endsWith(`.${d}`))) {
    return false;
  }
  return true;
}

async function isAllowedByRobotsTxt(targetUrl: string): Promise<boolean> {
  try {
    const parsed = new URL(targetUrl);
    const robotsUrl = `${parsed.origin}/robots.txt`;
    const res = await fetch(robotsUrl, {
      signal: AbortSignal.timeout(4000),
      headers: { "User-Agent": "IndependentWebDevVerifier/1.0" },
    });
    if (!res.ok) return true;
    const text = await res.text();
    const lines = text.split(/\r?\n/);
    let inWildcard = false;
    for (const rawLine of lines) {
      const line = rawLine.split("#")[0].trim();
      if (!line) continue;
      if (/^User-agent:\s*\*/i.test(line)) {
        inWildcard = true;
      } else if (/^User-agent:/i.test(line)) {
        inWildcard = false;
      } else if (inWildcard && /^Disallow:\s*(.+)$/i.test(line)) {
        const pathRule = line.replace(/^Disallow:\s*/i, "").trim();
        if (pathRule === "/" || (pathRule && parsed.pathname.startsWith(pathRule))) {
          return false;
        }
      }
    }
    return true;
  } catch {
    return true;
  }
}

export interface PublicPageInsights {
  publicEmail: string | null;
  instagramUrl: string | null;
  facebookUrl: string | null;
  ownerName: string | null;
  pageTitle: string | null;
  metaDescription: string | null;
  headings: string[];
  sourceUrls: string[];
}

export async function inspectPublicWebsiteDetails(
  websiteUrl: string | null
): Promise<PublicPageInsights> {
  const empty: PublicPageInsights = {
    publicEmail: null,
    instagramUrl: null,
    facebookUrl: null,
    ownerName: null,
    pageTitle: null,
    metaDescription: null,
    headings: [],
    sourceUrls: [],
  };

  if (!websiteUrl) return empty;
  const social = extractSocialClassification(websiteUrl);
  if (social.instagramUrl || social.facebookUrl) {
    return {
      ...empty,
      instagramUrl: social.instagramUrl ?? null,
      facebookUrl: social.facebookUrl ?? null,
      sourceUrls: [websiteUrl],
    };
  }

  const allowed = await isAllowedByRobotsTxt(websiteUrl);
  if (!allowed) {
    return empty;
  }

  try {
    const res = await fetch(websiteUrl, {
      signal: AbortSignal.timeout(8000),
      headers: { "User-Agent": "IndependentWebDevVerifier/1.0" },
    });
    if (!res.ok) return empty;

    const html = await res.text();
    const $ = cheerio.load(html);
    const pageTitle = $("title").first().text().trim() || null;
    const metaDescription =
      $('meta[name="description"]').attr("content")?.trim() || null;

    const headings: string[] = [];
    $("h1, h2").each((_, el) => {
      const txt = $(el).text().replace(/\s+/g, " ").trim();
      if (txt && txt.length <= 120 && headings.length < 8) {
        headings.push(txt);
      }
    });

    let publicEmail: string | null = null;
    let instagramUrl: string | null = null;
    let facebookUrl: string | null = null;

    $("a[href]").each((_, el) => {
      const href = $(el).attr("href") || "";
      if (href.startsWith("mailto:") && !publicEmail) {
        const candidate = href.replace(/^mailto:/i, "").split("?")[0].trim();
        if (isValidPublicBusinessEmail(candidate)) publicEmail = candidate.toLowerCase();
      } else if (href.includes("instagram.com/") && !instagramUrl) {
        instagramUrl = href;
      } else if ((href.includes("facebook.com/") || href.includes("fb.com/")) && !facebookUrl) {
        facebookUrl = href;
      }
    });

    const bodyText = $("body").text().replace(/\s+/g, " ");
    if (!publicEmail) {
      const matches = bodyText.match(EMAIL_REGEX) ?? [];
      for (const m of matches) {
        if (isValidPublicBusinessEmail(m)) {
          publicEmail = m.toLowerCase();
          break;
        }
      }
    }

    // Only extract owner name when explicitly labeled in public text
    let ownerName: string | null = null;
    const ownerMatch = bodyText.match(
      /(?:Founder|Owner|Proprietor|Director)\s*[:\-]\s*([A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,2})/
    );
    if (ownerMatch?.[1]) {
      ownerName = ownerMatch[1].trim();
    }

    return {
      publicEmail,
      instagramUrl,
      facebookUrl,
      ownerName,
      pageTitle,
      metaDescription,
      headings,
      sourceUrls: [websiteUrl],
    };
  } catch {
    return empty;
  }
}

const ResearchSynthesisSchema = z.object({
  business_services: z.array(z.string()).min(1).max(8),
  website_need_reason: z.string().min(10),
  recommended_features: z.array(z.string()).min(2).max(6),
});

function deterministicResearchFallback(params: {
  businessName: string;
  category: string;
  websiteVerification: WebsiteVerificationResult;
}) {
  const cat = params.category.toLowerCase();
  const features = ["Mobile-Responsive Design", "Direct Enquiry & Quote Form", "Click-to-Call & Map Integration"];
  let services = [params.category];

  if (cat.includes("interior") || cat.includes("architect") || cat.includes("kitchen") || cat.includes("renovation")) {
    services = ["Space Planning & Design", "Custom Project Execution", "Client Consultations"];
    features.unshift("Before/After Project Portfolio Gallery", "Room & Style Showcase");
  } else if (cat.includes("restaurant") || cat.includes("cafe") || cat.includes("hotel")) {
    services = ["Hospitality & Dining", "Reservations & Group Bookings"];
    features.unshift("Digital Menu / Room Showcase", "Direct Table or Room Booking Form");
  } else if (cat.includes("clinic") || cat.includes("dental") || cat.includes("salon") || cat.includes("gym")) {
    services = ["Client Appointments", "Specialized Treatments & Packages"];
    features.unshift("Online Appointment Booking", "Treatment & Service Price Guide");
  } else if (cat.includes("real estate") || cat.includes("property")) {
    services = ["Property Buying & Selling", "Site Visits & Advisory"];
    features.unshift("Filterable Property Listings", "Site Visit Scheduling Form");
  } else if (cat.includes("education") || cat.includes("coaching")) {
    services = ["Courses & Batches", "Student Admissions & Counseling"];
    features.unshift("Course Curriculum Pages", "Admission Enquiry & Demo Class Form");
  }

  const reason =
    params.websiteVerification.status === "outdated"
      ? `${params.businessName} currently has an outdated or non-mobile-friendly website (${params.websiteVerification.issues.join("; ")}), which can reduce customer trust and enquiry conversions.`
      : `${params.businessName} operates in ${params.category} without a verified official website, missing high-intent customers searching online for local providers.`;

  return {
    business_services: services,
    website_need_reason: reason,
    recommended_features: features.slice(0, 5),
  };
}

export async function researchLeadWithAI(params: {
  businessName: string;
  category: string;
  city: string | null;
  country: string | null;
  googleRating: number | null;
  googleReviewCount: number | null;
  websiteVerification: WebsiteVerificationResult;
  pageInsights: PublicPageInsights;
}): Promise<{
  business_services: string[];
  website_need_reason: string;
  recommended_features: string[];
  usedAi: boolean;
}> {
  if (!isGeminiConfigured()) {
    const fallback = deterministicResearchFallback({
      businessName: params.businessName,
      category: params.category,
      websiteVerification: params.websiteVerification,
    });
    return { ...fallback, usedAi: false };
  }

  const prompt = `You are a B2B web development researcher assisting an Independent Website Developer.
Analyze ONLY the verified public facts below. Do NOT invent contact details, owner names, revenue figures, or unverified claims.

Business Name: ${params.businessName}
Category: ${params.category}
Location: ${[params.city, params.country].filter(Boolean).join(", ") || "Unknown"}
Google Rating: ${params.googleRating ?? "N/A"} (${params.googleReviewCount ?? 0} reviews)
Website Status: ${params.websiteVerification.status}
Website Issues: ${params.websiteVerification.issues.join("; ") || "None"}
Public Page Title: ${params.pageInsights.pageTitle || "N/A"}
Public Page Description: ${params.pageInsights.metaDescription || "N/A"}
Public Headings: ${params.pageInsights.headings.join(" | ") || "N/A"}

Return JSON with:
- "business_services": 2 to 5 concise service phrases relevant to this verified business.
- "website_need_reason": 1-2 factual sentences explaining why a professional website (or redesign) would help this business generate enquiries.
- "recommended_features": 3 to 5 specific website features tailored to this category (e.g. Project Portfolio Gallery, Direct Enquiry Form, Booking Request, Service Catalog).`;

  try {
    const result = await generateJsonWithGemini(prompt, ResearchSynthesisSchema);
    return { ...result, usedAi: true };
  } catch (err) {
    await logEvent("warn", "research.ai", "Gemini research synthesis failed; using deterministic fallback", {
      businessName: params.businessName,
      error: err instanceof Error ? err.message : String(err),
    });
    const fallback = deterministicResearchFallback({
      businessName: params.businessName,
      category: params.category,
      websiteVerification: params.websiteVerification,
    });
    return { ...fallback, usedAi: false };
  }
}
