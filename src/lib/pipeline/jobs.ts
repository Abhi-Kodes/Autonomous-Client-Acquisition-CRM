import { randomUUID } from "node:crypto";
import { getAppConfig } from "../config";
import { getDb, getSetting } from "../db";
import { discoverBusinesses } from "../discovery/discover";
import { getEmailsSentTodayCount, sendQueuedOutreachEmail } from "../email/sender";
import { insertOrSkipDuplicateLead, mapLeadRow } from "../leads-repo";
import { logEvent } from "../logger";
import { createDashboardNotification, notifyDailyReport } from "../notifications/notifier";
import { queueOutreachDraftForLead } from "../outreach/generator";
import { pollAndProcessReplies } from "../replies/monitor";
import { inspectPublicWebsiteDetails, researchLeadWithAI } from "../research/researcher";
import { scoreLead } from "../scoring/scorer";
import type { CampaignConfig, DailyReport } from "../types";
import { verifyBusinessWebsite } from "../verifier/website-verifier";

function parseCampaign(row: Record<string, unknown>): CampaignConfig {
  return {
    id: String(row.id),
    name: String(row.name),
    categories: JSON.parse(String(row.categories_json || "[]")),
    locations: JSON.parse(String(row.locations_json || "[]")),
    is_active: Boolean(Number(row.is_active ?? 1)),
    max_leads_per_run: Number(row.max_leads_per_run ?? 15),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

export async function runMorningPipeline(options?: {
  category?: string;
  city?: string;
  state?: string;
  country?: string;
  limit?: number;
}) {
  const db = await getDb();
  const warnings: string[] = [];
  let discoveredCount = 0;
  let duplicatesSkipped = 0;
  let noWebsiteCount = 0;
  let outdatedCount = 0;

  const queries: Array<{ category: string; city: string; state?: string; country: string; limit: number }> = [];

  if (options?.category && options?.city && options?.country) {
    queries.push({
      category: options.category,
      city: options.city,
      state: options.state,
      country: options.country,
      limit: options.limit ?? 10,
    });
  } else {
    const campaignRows = await db.queryAll("SELECT * FROM campaigns WHERE is_active = 1");
    for (const row of campaignRows) {
      const c = parseCampaign(row);
      if (c.categories.length === 0 || c.locations.length === 0) continue;
      // Pick up to 3 category/location pairs per morning run to keep API usage controlled
      const dayIndex = Math.floor(Date.now() / (24 * 60 * 60 * 1000));
      for (let i = 0; i < Math.min(3, c.categories.length); i++) {
        const category = c.categories[(dayIndex + i) % c.categories.length];
        const loc = c.locations[(dayIndex + i) % c.locations.length];
        queries.push({
          category,
          city: loc.city,
          state: loc.state,
          country: loc.country,
          limit: Math.max(5, Math.ceil(c.max_leads_per_run / 3)),
        });
      }
    }
  }

  for (const q of queries) {
    const disc = await discoverBusinesses(q);
    warnings.push(...disc.warnings);

    for (const biz of disc.businesses) {
      // 1. Verify website availability carefully (never assume missing link = no website)
      const { verification, extraSourceUrls } = await verifyBusinessWebsite({
        businessName: biz.business_name,
        city: biz.city,
        candidateUrl: biz.candidate_website_url,
      });

      // 2. Inspect public website details if a URL exists
      const pageInsights = await inspectPublicWebsiteDetails(verification.verifiedUrl);

      const mergedEmail = biz.public_email || pageInsights.publicEmail || null;
      const mergedInstagram = biz.instagram_url || pageInsights.instagramUrl || null;
      const mergedFacebook = biz.facebook_url || pageInsights.facebookUrl || null;
      const allSources = Array.from(
        new Set([...biz.source_urls, ...extraSourceUrls, ...pageInsights.sourceUrls])
      );

      // 3. AI Research Synthesis
      const research = await researchLeadWithAI({
        businessName: biz.business_name,
        category: biz.business_category,
        city: biz.city,
        country: biz.country,
        googleRating: biz.google_rating,
        googleReviewCount: biz.google_review_count,
        websiteVerification: verification,
        pageInsights,
      });

      // 4. Score & Rank (0-100)
      const scoring = scoreLead({
        business_category: biz.business_category,
        website_status: verification.status,
        google_business_url: biz.google_business_url,
        instagram_url: mergedInstagram,
        facebook_url: mergedFacebook,
        google_rating: biz.google_rating,
        google_review_count: biz.google_review_count,
        public_email: mergedEmail,
        public_phone: biz.public_phone,
        business_services: research.business_services,
      });

      const inserted = await insertOrSkipDuplicateLead({
        external_place_id: biz.external_place_id,
        business_name: biz.business_name,
        business_category: biz.business_category,
        owner_name: pageInsights.ownerName,
        city: biz.city,
        state: biz.state,
        country: biz.country,
        address: biz.address,
        public_phone: biz.public_phone,
        public_email: mergedEmail,
        official_website_url: verification.verifiedUrl,
        website_status: verification.status,
        website_verification: verification,
        instagram_url: mergedInstagram,
        facebook_url: mergedFacebook,
        google_business_url: biz.google_business_url,
        business_services: research.business_services,
        website_need_reason: research.website_need_reason,
        recommended_features: research.recommended_features,
        source_urls: allSources,
        discovery_source: biz.discovery_source,
        google_rating: biz.google_rating,
        google_review_count: biz.google_review_count,
        lead_score: scoring.score,
        priority_tier: scoring.tier,
        score_breakdown: scoring.breakdown,
        outreach_status: "researched",
        researched_at: new Date().toISOString(),
      });

      if (inserted.created) {
        discoveredCount++;
        if (verification.status === "no_website" || verification.status === "social_only") {
          noWebsiteCount++;
        } else if (verification.status === "outdated") {
          outdatedCount++;
        }
      } else {
        duplicatesSkipped++;
      }
    }
  }

  const uniqueWarnings = Array.from(new Set(warnings));
  await logEvent("info", "pipeline.morning", "Morning discovery & research completed", {
    discoveredCount,
    duplicatesSkipped,
    noWebsiteCount,
    outdatedCount,
  });

  return {
    discoveredCount,
    duplicatesSkipped,
    noWebsiteCount,
    outdatedCount,
    warnings: uniqueWarnings,
  };
}

export async function runAfternoonPipeline() {
  const db = await getDb();
  const cfg = getAppConfig();
  const mode = (await getSetting("outreach_mode", cfg.outreachMode)) as "approval" | "autonomous";
  const dailyLimit = Math.max(
    1,
    Number(await getSetting("daily_email_limit", String(cfg.dailyEmailLimit))) || cfg.dailyEmailLimit
  );

  // Pick top researched leads with a public email that haven't been drafted/contacted yet
  const candidateRows = await db.queryAll(
    `SELECT * FROM leads
     WHERE public_email IS NOT NULL
       AND lead_score >= 40
       AND website_status != 'active_modern'
       AND outreach_status IN ('discovered', 'researched')
     ORDER BY lead_score DESC
     LIMIT ?`,
    [dailyLimit]
  );

  let draftsCreated = 0;
  let emailsSent = 0;
  let emailsFailed = 0;
  const errors: string[] = [];

  for (const row of candidateRows) {
    const lead = mapLeadRow(row);
    const res = await queueOutreachDraftForLead(lead);
    if (res.created && res.outreachId) {
      draftsCreated++;
      if (mode === "autonomous") {
        const sentToday = await getEmailsSentTodayCount();
        if (sentToday >= dailyLimit) break;
        const sendRes = await sendQueuedOutreachEmail(res.outreachId);
        if (sendRes.sent) emailsSent++;
        else {
          emailsFailed++;
          if (sendRes.error) errors.push(sendRes.error);
        }
      }
    }
  }

  // Also send any already-approved emails when in autonomous or manual approved state
  const approvedRows = await db.queryAll<{ id: string }>(
    "SELECT id FROM outreach_emails WHERE status = 'approved' ORDER BY created_at ASC"
  );
  for (const row of approvedRows) {
    const sentToday = await getEmailsSentTodayCount();
    if (sentToday >= dailyLimit) break;
    const sendRes = await sendQueuedOutreachEmail(row.id);
    if (sendRes.sent) emailsSent++;
    else {
      emailsFailed++;
      if (sendRes.error) errors.push(sendRes.error);
    }
  }

  if (mode === "approval" && draftsCreated > 0) {
    await createDashboardNotification({
      type: "system_alert",
      title: `${draftsCreated} personalized outreach drafts ready for review`,
      message: `Human Approval Mode is active. Review and approve the ${draftsCreated} queued outreach emails in the Emails Sent / Approval Queue section.`,
      channelsSent: ["dashboard"],
    });
  }

  await logEvent("info", "pipeline.afternoon", "Afternoon outreach job completed", {
    mode,
    draftsCreated,
    emailsSent,
    emailsFailed,
  });

  return {
    mode,
    draftsCreated,
    emailsSent,
    emailsFailed,
    errors: Array.from(new Set(errors)),
  };
}

export async function runEveningPipeline(): Promise<{
  repliesProcessed: number;
  hotLeadsDetected: number;
  report: DailyReport;
  warnings: string[];
}> {
  const db = await getDb();
  const replyResult = await pollAndProcessReplies();

  const today = new Date().toISOString().slice(0, 10);
  const likeToday = `${today}%`;

  const countWhere = async (sql: string, params: unknown[] = []) => {
    const r = await db.queryOne<{ cnt: number | string }>(sql, params);
    return Number(r?.cnt ?? 0);
  };

  const leadsDiscovered = await countWhere(
    "SELECT COUNT(*) AS cnt FROM leads WHERE created_at LIKE ?",
    [likeToday]
  );
  const noWebsiteFound = await countWhere(
    "SELECT COUNT(*) AS cnt FROM leads WHERE created_at LIKE ? AND website_status IN ('no_website', 'social_only')",
    [likeToday]
  );
  const outdatedFound = await countWhere(
    "SELECT COUNT(*) AS cnt FROM leads WHERE created_at LIKE ? AND website_status = 'outdated'",
    [likeToday]
  );
  const highPriorityCount = await countWhere(
    "SELECT COUNT(*) AS cnt FROM leads WHERE created_at LIKE ? AND priority_tier = 'high'",
    [likeToday]
  );
  const emailsDrafted = await countWhere(
    "SELECT COUNT(*) AS cnt FROM outreach_emails WHERE created_at LIKE ?",
    [likeToday]
  );
  const emailsSent = await countWhere(
    "SELECT COUNT(*) AS cnt FROM outreach_emails WHERE sent_at LIKE ? AND status IN ('sent', 'delivered', 'replied')",
    [likeToday]
  );
  const emailsFailed = await countWhere(
    "SELECT COUNT(*) AS cnt FROM outreach_emails WHERE created_at LIKE ? AND status = 'failed'",
    [likeToday]
  );
  const repliesReceived = await countWhere(
    "SELECT COUNT(*) AS cnt FROM email_conversations WHERE direction = 'inbound' AND received_at LIKE ?",
    [likeToday]
  );
  const hotLeadsToday = await countWhere(
    "SELECT COUNT(*) AS cnt FROM leads WHERE is_hot = 1 AND updated_at LIKE ?",
    [likeToday]
  );
  const unsubscribes = await countWhere(
    "SELECT COUNT(*) AS cnt FROM suppression_list WHERE created_at LIKE ?",
    [likeToday]
  );

  const summary_markdown = [
    `Date: ${today}`,
    `Leads Discovered: ${leadsDiscovered}`,
    `No Official Website: ${noWebsiteFound}`,
    `Outdated Websites: ${outdatedFound}`,
    `High Priority (80-100): ${highPriorityCount}`,
    `Emails Drafted: ${emailsDrafted}`,
    `Emails Sent/Delivered: ${emailsSent}`,
    `Emails Failed: ${emailsFailed}`,
    `Inbound Replies Processed: ${repliesReceived}`,
    `Hot Leads Flagged: ${hotLeadsToday}`,
    `Unsubscribes/Opt-outs: ${unsubscribes}`,
  ].join("\n");

  const now = new Date().toISOString();
  const existing = await db.queryOne<{ id: string }>(
    "SELECT id FROM daily_reports WHERE report_date = ?",
    [today]
  );

  let reportId = existing?.id || randomUUID();
  if (existing) {
    await db.execute(
      `UPDATE daily_reports
       SET leads_discovered = ?, no_website_found = ?, outdated_website_found = ?,
           high_priority_count = ?, emails_drafted = ?, emails_sent = ?,
           emails_failed = ?, replies_received = ?, hot_leads_detected = ?,
           unsubscribes = ?, summary_markdown = ?, created_at = ?
       WHERE id = ?`,
      [
        leadsDiscovered,
        noWebsiteFound,
        outdatedFound,
        highPriorityCount,
        emailsDrafted,
        emailsSent,
        emailsFailed,
        repliesReceived,
        hotLeadsToday,
        unsubscribes,
        summary_markdown,
        now,
        reportId,
      ]
    );
  } else {
    await db.execute(
      `INSERT INTO daily_reports (
        id, report_date, leads_discovered, no_website_found, outdated_website_found,
        high_priority_count, emails_drafted, emails_sent, emails_failed,
        replies_received, hot_leads_detected, unsubscribes, summary_markdown, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        reportId,
        today,
        leadsDiscovered,
        noWebsiteFound,
        outdatedFound,
        highPriorityCount,
        emailsDrafted,
        emailsSent,
        emailsFailed,
        repliesReceived,
        hotLeadsToday,
        unsubscribes,
        summary_markdown,
        now,
      ]
    );
  }

  const reportRow = await db.queryOne("SELECT * FROM daily_reports WHERE id = ?", [reportId]);
  const report = reportRow as unknown as DailyReport;
  await notifyDailyReport(report);

  await logEvent("info", "pipeline.evening", "Evening reply monitoring & daily report completed", {
    repliesProcessed: replyResult.repliesProcessed,
    hotLeadsDetected: replyResult.hotLeadsDetected,
  });

  return {
    repliesProcessed: replyResult.repliesProcessed,
    hotLeadsDetected: replyResult.hotLeadsDetected,
    report,
    warnings: replyResult.warnings,
  };
}
