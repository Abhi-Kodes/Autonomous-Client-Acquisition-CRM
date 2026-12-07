import { randomUUID } from "node:crypto";
import { getDb } from "./db";
import type {
  Lead,
  OutreachStatus,
  PriorityTier,
  ReplyClassification,
  ScoreBreakdown,
  WebsiteStatus,
  WebsiteVerificationResult,
} from "./types";

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function mapLeadRow(row: Record<string, unknown>): Lead {
  return {
    id: String(row.id),
    external_place_id: row.external_place_id ? String(row.external_place_id) : null,
    business_name: String(row.business_name),
    business_category: String(row.business_category),
    owner_name: row.owner_name ? String(row.owner_name) : null,
    city: row.city ? String(row.city) : null,
    state: row.state ? String(row.state) : null,
    country: row.country ? String(row.country) : null,
    address: row.address ? String(row.address) : null,
    public_phone: row.public_phone ? String(row.public_phone) : null,
    public_email: row.public_email ? String(row.public_email) : null,
    official_website_url: row.official_website_url ? String(row.official_website_url) : null,
    website_status: String(row.website_status) as WebsiteStatus,
    website_verification: parseJson<WebsiteVerificationResult | null>(
      row.website_verification_json as string | null,
      null
    ),
    instagram_url: row.instagram_url ? String(row.instagram_url) : null,
    facebook_url: row.facebook_url ? String(row.facebook_url) : null,
    google_business_url: row.google_business_url ? String(row.google_business_url) : null,
    business_services: parseJson<string[]>(row.business_services_json as string | null, []),
    website_need_reason: row.website_need_reason ? String(row.website_need_reason) : null,
    recommended_features: parseJson<string[]>(row.recommended_features_json as string | null, []),
    source_urls: parseJson<string[]>(row.source_urls_json as string | null, []),
    discovery_source: String(row.discovery_source),
    google_rating: row.google_rating !== null && row.google_rating !== undefined ? Number(row.google_rating) : null,
    google_review_count:
      row.google_review_count !== null && row.google_review_count !== undefined
        ? Number(row.google_review_count)
        : null,
    lead_score: Number(row.lead_score ?? 0),
    priority_tier: String(row.priority_tier) as PriorityTier,
    score_breakdown: parseJson<ScoreBreakdown | null>(row.score_breakdown_json as string | null, null),
    outreach_status: String(row.outreach_status) as OutreachStatus,
    is_hot: Boolean(Number(row.is_hot ?? 0)),
    ai_summary: row.ai_summary ? String(row.ai_summary) : null,
    requested_features: parseJson<string[]>(row.requested_features_json as string | null, []),
    suggested_reply: row.suggested_reply ? String(row.suggested_reply) : null,
    last_reply_classification: row.last_reply_classification
      ? (String(row.last_reply_classification) as ReplyClassification)
      : null,
    researched_at: row.researched_at ? String(row.researched_at) : null,
    last_contacted_at: row.last_contacted_at ? String(row.last_contacted_at) : null,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

export function normalizePhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/[^\d+]/g, "");
  return digits.length >= 7 ? digits : null;
}

export function normalizeNameKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export async function findDuplicateLead(candidate: {
  external_place_id?: string | null;
  business_name: string;
  city?: string | null;
  public_phone?: string | null;
  public_email?: string | null;
}): Promise<Lead | null> {
  const db = await getDb();

  if (candidate.external_place_id) {
    const byPlace = await db.queryOne(
      "SELECT * FROM leads WHERE external_place_id = ?",
      [candidate.external_place_id]
    );
    if (byPlace) return mapLeadRow(byPlace);
  }

  if (candidate.public_email) {
    const byEmail = await db.queryOne(
      "SELECT * FROM leads WHERE LOWER(public_email) = LOWER(?)",
      [candidate.public_email]
    );
    if (byEmail) return mapLeadRow(byEmail);
  }

  const normPhone = normalizePhone(candidate.public_phone);
  if (normPhone) {
    const rows = await db.queryAll("SELECT * FROM leads WHERE public_phone IS NOT NULL");
    for (const row of rows) {
      if (normalizePhone(row.public_phone as string) === normPhone) {
        return mapLeadRow(row);
      }
    }
  }

  const normName = normalizeNameKey(candidate.business_name);
  if (normName) {
    const cityLower = (candidate.city || "").toLowerCase();
    const rows = await db.queryAll("SELECT * FROM leads");
    for (const row of rows) {
      const existingName = normalizeNameKey(String(row.business_name || ""));
      const existingCity = String(row.city || "").toLowerCase();
      if (existingName === normName && (!cityLower || !existingCity || existingCity === cityLower)) {
        return mapLeadRow(row);
      }
    }
  }

  return null;
}

export interface UpsertLeadInput {
  external_place_id?: string | null;
  business_name: string;
  business_category: string;
  owner_name?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  address?: string | null;
  public_phone?: string | null;
  public_email?: string | null;
  official_website_url?: string | null;
  website_status?: WebsiteStatus;
  website_verification?: WebsiteVerificationResult | null;
  instagram_url?: string | null;
  facebook_url?: string | null;
  google_business_url?: string | null;
  business_services?: string[];
  website_need_reason?: string | null;
  recommended_features?: string[];
  source_urls?: string[];
  discovery_source: string;
  google_rating?: number | null;
  google_review_count?: number | null;
  lead_score?: number;
  priority_tier?: PriorityTier;
  score_breakdown?: ScoreBreakdown | null;
  outreach_status?: OutreachStatus;
  researched_at?: string | null;
}

export async function insertOrSkipDuplicateLead(
  input: UpsertLeadInput
): Promise<{ created: boolean; lead: Lead }> {
  const existing = await findDuplicateLead(input);
  if (existing) {
    return { created: false, lead: existing };
  }

  const db = await getDb();
  const id = randomUUID();
  const now = new Date().toISOString();

  await db.execute(
    `INSERT INTO leads (
      id, external_place_id, business_name, business_category, owner_name,
      city, state, country, address, public_phone, public_email,
      official_website_url, website_status, website_verification_json,
      instagram_url, facebook_url, google_business_url,
      business_services_json, website_need_reason, recommended_features_json,
      source_urls_json, discovery_source, google_rating, google_review_count,
      lead_score, priority_tier, score_breakdown_json, outreach_status,
      is_hot, requested_features_json, researched_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '[]', ?, ?, ?)`,
    [
      id,
      input.external_place_id ?? null,
      input.business_name,
      input.business_category,
      input.owner_name ?? null,
      input.city ?? null,
      input.state ?? null,
      input.country ?? null,
      input.address ?? null,
      input.public_phone ?? null,
      input.public_email ? input.public_email.toLowerCase() : null,
      input.official_website_url ?? null,
      input.website_status ?? "needs_verification",
      input.website_verification ? JSON.stringify(input.website_verification) : null,
      input.instagram_url ?? null,
      input.facebook_url ?? null,
      input.google_business_url ?? null,
      JSON.stringify(input.business_services ?? []),
      input.website_need_reason ?? null,
      JSON.stringify(input.recommended_features ?? []),
      JSON.stringify(input.source_urls ?? []),
      input.discovery_source,
      input.google_rating ?? null,
      input.google_review_count ?? null,
      input.lead_score ?? 0,
      input.priority_tier ?? "do_not_contact",
      input.score_breakdown ? JSON.stringify(input.score_breakdown) : null,
      input.outreach_status ?? "discovered",
      input.researched_at ?? null,
      now,
      now,
    ]
  );

  const created = await db.queryOne("SELECT * FROM leads WHERE id = ?", [id]);
  return { created: true, lead: mapLeadRow(created!) };
}

export interface LeadFilters {
  section?: string;
  country?: string;
  city?: string;
  category?: string;
  minScore?: number;
  maxScore?: number;
  websiteStatus?: string;
  outreachStatus?: string;
  search?: string;
}

export async function queryLeads(filters: LeadFilters = {}): Promise<Lead[]> {
  const db = await getDb();
  const where: string[] = ["1=1"];
  const params: unknown[] = [];

  if (filters.section === "high_priority") {
    where.push("priority_tier = 'high'");
  } else if (filters.section === "no_website") {
    where.push("(website_status = 'no_website' OR website_status = 'social_only')");
  } else if (filters.section === "outdated_website") {
    where.push("website_status = 'outdated'");
  } else if (filters.section === "emails_sent") {
    where.push(
      "outreach_status IN ('sent', 'delivered', 'interested', 'follow_up_required', 'not_interested', 'converted')"
    );
  } else if (filters.section === "interested") {
    where.push("(is_hot = 1 OR outreach_status IN ('interested', 'converted'))");
  } else if (filters.section === "not_interested") {
    where.push("outreach_status IN ('not_interested', 'unsubscribed')");
  } else if (filters.section === "follow_up") {
    where.push("outreach_status = 'follow_up_required'");
  }

  if (filters.country) {
    where.push("LOWER(country) = LOWER(?)");
    params.push(filters.country);
  }
  if (filters.city) {
    where.push("LOWER(city) = LOWER(?)");
    params.push(filters.city);
  }
  if (filters.category) {
    where.push("LOWER(business_category) = LOWER(?)");
    params.push(filters.category);
  }
  if (typeof filters.minScore === "number" && !Number.isNaN(filters.minScore)) {
    where.push("lead_score >= ?");
    params.push(filters.minScore);
  }
  if (typeof filters.maxScore === "number" && !Number.isNaN(filters.maxScore)) {
    where.push("lead_score <= ?");
    params.push(filters.maxScore);
  }
  if (filters.websiteStatus) {
    where.push("website_status = ?");
    params.push(filters.websiteStatus);
  }
  if (filters.outreachStatus) {
    where.push("outreach_status = ?");
    params.push(filters.outreachStatus);
  }
  if (filters.search) {
    where.push(
      "(LOWER(business_name) LIKE LOWER(?) OR LOWER(COALESCE(city, '')) LIKE LOWER(?) OR LOWER(COALESCE(public_email, '')) LIKE LOWER(?) OR LOWER(business_category) LIKE LOWER(?))"
    );
    const q = `%${filters.search}%`;
    params.push(q, q, q, q);
  }

  const rows = await db.queryAll(
    `SELECT * FROM leads WHERE ${where.join(" AND ")} ORDER BY is_hot DESC, lead_score DESC, created_at DESC`,
    params
  );
  return rows.map(mapLeadRow);
}

export async function getDashboardMetrics() {
  const db = await getDb();

  const leadRows = await db.queryAll<{
    website_status: string;
    priority_tier: string;
    outreach_status: string;
    is_hot: number;
    last_reply_classification: string | null;
  }>(
    "SELECT website_status, priority_tier, outreach_status, is_hot, last_reply_classification FROM leads"
  );

  const emailRows = await db.queryAll<{ status: string }>(
    "SELECT status FROM outreach_emails"
  );

  const totalLeads = leadRows.length;
  const noWebsiteBusinesses = leadRows.filter(
    (l) => l.website_status === "no_website" || l.website_status === "social_only"
  ).length;
  const outdatedWebsiteBusinesses = leadRows.filter(
    (l) => l.website_status === "outdated"
  ).length;
  const highPriorityLeads = leadRows.filter((l) => l.priority_tier === "high").length;
  const interestedProspects = leadRows.filter(
    (l) => Boolean(l.is_hot) || l.outreach_status === "interested"
  ).length;
  const meetingsRequested = leadRows.filter(
    (l) => l.last_reply_classification === "wants_meeting"
  ).length;
  const clientsConverted = leadRows.filter((l) => l.outreach_status === "converted").length;

  const emailsSent = emailRows.filter((e) =>
    ["sent", "delivered", "replied", "bounced"].includes(e.status)
  ).length;
  const emailsDelivered = emailRows.filter((e) =>
    ["sent", "delivered", "replied"].includes(e.status)
  ).length;
  const pendingApprovalEmails = emailRows.filter(
    (e) => e.status === "pending_approval"
  ).length;

  const positiveReplyRate =
    emailsDelivered > 0 ? Number(((interestedProspects / emailsDelivered) * 100).toFixed(1)) : 0;

  return {
    totalLeads,
    noWebsiteBusinesses,
    outdatedWebsiteBusinesses,
    highPriorityLeads,
    emailsSent,
    emailsDelivered,
    pendingApprovalEmails,
    interestedProspects,
    positiveReplyRate,
    meetingsRequested,
    clientsConverted,
  };
}
