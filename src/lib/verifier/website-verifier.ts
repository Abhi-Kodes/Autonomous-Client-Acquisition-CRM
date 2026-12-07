import * as cheerio from "cheerio";
import { getAppConfig } from "../config";
import { withRetry } from "../retry";
import type { WebsiteStatus, WebsiteVerificationResult } from "../types";

const SOCIAL_AND_DIRECTORY_HOSTS = [
  "facebook.com",
  "fb.com",
  "m.facebook.com",
  "instagram.com",
  "linktr.ee",
  "wa.me",
  "whatsapp.com",
  "youtube.com",
  "linkedin.com",
  "justdial.com",
  "indiamart.com",
  "sulekha.com",
  "yelp.com",
  "zomato.com",
  "swiggy.com",
  "tripadvisor.com",
  "booking.com",
  "practo.com",
  "urbancompany.com",
  "magicbricks.com",
  "99acres.com",
  "houzz.com",
];

const PARKED_OR_BROKEN_MARKERS = [
  "domain is for sale",
  "buy this domain",
  "this domain is parked",
  "godaddy",
  "sedoparking",
  "hugedomains",
  "website coming soon",
  "under construction",
  "site not found",
  "this site can’t be reached",
  "account suspended",
  "default web site page",
];

export function normalizeUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withProto);
    if (!parsed.hostname.includes(".")) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function isSocialOrDirectoryUrl(urlStr: string): boolean {
  try {
    const host = new URL(urlStr).hostname.toLowerCase().replace(/^www\./, "");
    return SOCIAL_AND_DIRECTORY_HOSTS.some(
      (s) => host === s || host.endsWith(`.${s}`)
    );
  } catch {
    return false;
  }
}

export function extractSocialClassification(urlStr: string): {
  instagramUrl?: string;
  facebookUrl?: string;
} {
  try {
    const host = new URL(urlStr).hostname.toLowerCase();
    if (host.includes("instagram.com")) return { instagramUrl: urlStr };
    if (host.includes("facebook.com") || host.includes("fb.com")) return { facebookUrl: urlStr };
  } catch {
    // ignore
  }
  return {};
}

export async function inspectWebsiteUrl(rawUrl: string): Promise<WebsiteVerificationResult> {
  const checkedAt = new Date().toISOString();
  const normalized = normalizeUrl(rawUrl);

  if (!normalized) {
    return {
      status: "needs_verification",
      verifiedUrl: null,
      httpStatus: null,
      hasSsl: false,
      isMobileFriendly: null,
      hasViewportMeta: null,
      loadTimeMs: null,
      issues: ["Invalid or malformed URL"],
      verificationMethod: "direct_http",
      checkedAt,
    };
  }

  if (isSocialOrDirectoryUrl(normalized)) {
    return {
      status: "social_only",
      verifiedUrl: normalized,
      httpStatus: null,
      hasSsl: normalized.startsWith("https://"),
      isMobileFriendly: null,
      hasViewportMeta: null,
      loadTimeMs: null,
      issues: ["Listed URL points to a social profile or third-party directory rather than an official domain"],
      verificationMethod: "social_redirect",
      checkedAt,
    };
  }

  const start = Date.now();
  try {
    const res = await fetch(normalized, {
      method: "GET",
      redirect: "follow",
      signal: AbortSignal.timeout(9000),
      headers: {
        "User-Agent": "IndependentWebDevVerifier/1.0 (+https://example.invalid/bot-info)",
        Accept: "text/html,application/xhtml+xml",
      },
    });
    const loadTimeMs = Date.now() - start;
    const finalUrl = res.url || normalized;
    const hasSsl = finalUrl.startsWith("https://");

    if (isSocialOrDirectoryUrl(finalUrl)) {
      return {
        status: "social_only",
        verifiedUrl: finalUrl,
        httpStatus: res.status,
        hasSsl,
        isMobileFriendly: null,
        hasViewportMeta: null,
        loadTimeMs,
        issues: ["Domain redirects to a social media page or directory listing"],
        verificationMethod: "social_redirect",
        checkedAt,
      };
    }

    const html = await res.text();
    const lowerHtml = html.toLowerCase();
    const issues: string[] = [];

    if (res.status >= 400) {
      issues.push(`HTTP error status ${res.status}`);
    }
    if (!hasSsl) {
      issues.push("Website does not enforce HTTPS/SSL");
    }
    if (loadTimeMs > 4500) {
      issues.push(`Slow page response (${loadTimeMs} ms)`);
    }

    const isParkedOrBroken = PARKED_OR_BROKEN_MARKERS.some((m) => lowerHtml.includes(m));
    if (isParkedOrBroken) {
      issues.push("Website shows parked domain, suspended account, or under-construction notice");
    }

    const $ = cheerio.load(html);
    const viewport = $('meta[name="viewport"]').attr("content") || "";
    const hasViewportMeta = viewport.toLowerCase().includes("width=device-width");
    if (!hasViewportMeta && res.status < 400) {
      issues.push("Missing responsive mobile viewport meta tag (non-mobile-friendly)");
    }

    const bodyTextLen = $("body").text().replace(/\s+/g, " ").trim().length;
    if (bodyTextLen < 120 && res.status < 400) {
      issues.push("Minimal or empty webpage content");
    }

    let status: WebsiteStatus = "active_modern";
    if (res.status >= 500 || res.status === 404 || isParkedOrBroken) {
      status = "outdated";
    } else if (!hasViewportMeta || !hasSsl || issues.length >= 2) {
      status = "outdated";
    }

    return {
      status,
      verifiedUrl: finalUrl,
      httpStatus: res.status,
      hasSsl,
      isMobileFriendly: hasViewportMeta,
      hasViewportMeta,
      loadTimeMs,
      issues,
      verificationMethod: "direct_http",
      checkedAt,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Network fetch failed";
    return {
      status: "outdated",
      verifiedUrl: normalized,
      httpStatus: null,
      hasSsl: normalized.startsWith("https://"),
      isMobileFriendly: false,
      hasViewportMeta: false,
      loadTimeMs: Date.now() - start,
      issues: [`Website unreachable or TLS error: ${msg}`],
      verificationMethod: "direct_http",
      checkedAt,
    };
  }
}

async function searchOfficialWebsiteViaGoogleCse(
  businessName: string,
  city?: string | null
): Promise<{ foundUrl: string | null; searched: boolean; searchUrls: string[] }> {
  const cfg = getAppConfig();
  if (!cfg.googleCseApiKey || !cfg.googleCseCx) {
    return { foundUrl: null, searched: false, searchUrls: [] };
  }

  const query = city ? `"${businessName}" "${city}"` : `"${businessName}"`;
  const endpoint = new URL("https://www.googleapis.com/customsearch/v1");
  endpoint.searchParams.set("key", cfg.googleCseApiKey);
  endpoint.searchParams.set("cx", cfg.googleCseCx);
  endpoint.searchParams.set("q", query);
  endpoint.searchParams.set("num", "5");

  const data = await withRetry(async () => {
    const res = await fetch(endpoint.toString(), { signal: AbortSignal.timeout(8000) });
    if (!res.ok) {
      throw new Error(`Google CSE error: ${res.status}`);
    }
    return (await res.json()) as {
      items?: Array<{ link?: string; title?: string; snippet?: string }>;
    };
  });

  const items = data.items ?? [];
  const searchUrls = items.map((i) => i.link).filter((u): u is string => Boolean(u));
  const nameTokens = businessName
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3);

  for (const item of items) {
    if (!item.link || isSocialOrDirectoryUrl(item.link)) continue;
    try {
      const host = new URL(item.link).hostname.toLowerCase();
      const titleLower = (item.title || "").toLowerCase();
      const matchesToken =
        nameTokens.length === 0 ||
        nameTokens.some((tok) => host.includes(tok) || titleLower.includes(tok));
      if (matchesToken) {
        return { foundUrl: item.link, searched: true, searchUrls };
      }
    } catch {
      // ignore invalid url
    }
  }

  return { foundUrl: null, searched: true, searchUrls };
}

export async function verifyBusinessWebsite(params: {
  businessName: string;
  city?: string | null;
  candidateUrl?: string | null;
}): Promise<{ verification: WebsiteVerificationResult; extraSourceUrls: string[] }> {
  const normalized = normalizeUrl(params.candidateUrl);

  if (normalized) {
    const direct = await inspectWebsiteUrl(normalized);
    if (direct.status !== "social_only") {
      return { verification: direct, extraSourceUrls: [normalized] };
    }
    // Even if directory listed a social link, check if an official website exists via search
    const cse = await searchOfficialWebsiteViaGoogleCse(params.businessName, params.city);
    if (cse.foundUrl) {
      const siteCheck = await inspectWebsiteUrl(cse.foundUrl);
      return { verification: siteCheck, extraSourceUrls: cse.searchUrls };
    }
    return {
      verification: direct,
      extraSourceUrls: [normalized, ...cse.searchUrls],
    };
  }

  // No website listed on Google Business Profile / directory: MUST verify before calling it no_website
  const cse = await searchOfficialWebsiteViaGoogleCse(params.businessName, params.city);
  if (cse.foundUrl) {
    const siteCheck = await inspectWebsiteUrl(cse.foundUrl);
    return { verification: siteCheck, extraSourceUrls: cse.searchUrls };
  }

  if (cse.searched) {
    return {
      verification: {
        status: "no_website",
        verifiedUrl: null,
        httpStatus: null,
        hasSsl: false,
        isMobileFriendly: null,
        hasViewportMeta: null,
        loadTimeMs: null,
        issues: ["No official website found in directory listing or Google Custom Search verification"],
        verificationMethod: "search_verified",
        checkedAt: new Date().toISOString(),
      },
      extraSourceUrls: cse.searchUrls,
    };
  }

  return {
    verification: {
      status: "needs_verification",
      verifiedUrl: null,
      httpStatus: null,
      hasSsl: false,
      isMobileFriendly: null,
      hasViewportMeta: null,
      loadTimeMs: null,
      issues: [
        "Directory listing has no website URL. Configure GOOGLE_CSE_API_KEY & GOOGLE_CSE_CX (or verify manually) before classifying as confirmed No Website.",
      ],
      verificationMethod: "missing_search_api",
      checkedAt: new Date().toISOString(),
    },
    extraSourceUrls: [],
  };
}
