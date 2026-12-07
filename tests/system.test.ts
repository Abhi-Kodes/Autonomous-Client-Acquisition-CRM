import assert from "node:assert/strict";
import test from "node:test";

// Force in-memory SQLite for deterministic isolated tests
process.env.SQLITE_PATH = ":memory:";
process.env.DATABASE_URL = "";
process.env.APP_URL = "http://localhost:3000";
process.env.SESSION_SECRET = "test-session-secret-at-least-32-chars";

import {
  checkRateLimit,
  hashPassword,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from "../src/lib/auth";
import { getDb, resetDbForTests } from "../src/lib/db";
import { addToSuppressionList } from "../src/lib/email/sender";
import { leadsToCsvBuffer, leadsToExcelBuffer } from "../src/lib/export";
import {
  getDashboardMetrics,
  insertOrSkipDuplicateLead,
  queryLeads,
} from "../src/lib/leads-repo";
import {
  generatePersonalizedEmail,
  isEmailOrDomainSuppressed,
  queueOutreachDraftForLead,
} from "../src/lib/outreach/generator";
import { processInboundReplyMessage } from "../src/lib/replies/monitor";
import { scoreLead } from "../src/lib/scoring/scorer";
import {
  isSocialOrDirectoryUrl,
  normalizeUrl,
  verifyBusinessWebsite,
} from "../src/lib/verifier/website-verifier";

test("Lead scoring rubric computes accurate 0-100 scores and tiers", () => {
  const highLead = scoreLead({
    business_category: "Interior designers",
    website_status: "no_website",
    google_business_url: "https://maps.google.com/?cid=123",
    instagram_url: "https://instagram.com/abcstudio",
    facebook_url: null,
    google_rating: 4.7,
    google_review_count: 64,
    public_email: "contact@abcinterior.example",
    public_phone: "+919876543210",
    business_services: ["Residential Interiors", "Modular Kitchens"],
  });

  assert.equal(highLead.score, 100);
  assert.equal(highLead.tier, "high");
  assert.equal(highLead.breakdown.no_official_website, 30);

  const modernLead = scoreLead({
    business_category: "Local manufacturers",
    website_status: "active_modern",
    google_business_url: null,
    instagram_url: null,
    facebook_url: null,
    google_rating: null,
    google_review_count: 0,
    public_email: null,
    public_phone: null,
    business_services: [],
  });

  assert.ok(modernLead.score < 40);
  assert.equal(modernLead.tier, "do_not_contact");
});

test("Website verifier distinguishes social links and avoids assuming missing URL = no website", async () => {
  assert.equal(normalizeUrl("example.com"), "https://example.com/");
  assert.equal(isSocialOrDirectoryUrl("https://www.instagram.com/studio"), true);
  assert.equal(isSocialOrDirectoryUrl("https://justdial.com/delhi/abc"), true);
  assert.equal(isSocialOrDirectoryUrl("https://abcinteriors.in"), false);

  // Without GOOGLE_CSE_API_KEY, missing URL must return needs_verification
  delete process.env.GOOGLE_CSE_API_KEY;
  delete process.env.GOOGLE_CSE_CX;
  const res = await verifyBusinessWebsite({
    businessName: "Test Studio",
    city: "Delhi",
    candidateUrl: null,
  });
  assert.equal(res.verification.status, "needs_verification");
  assert.equal(res.verification.verificationMethod, "missing_search_api");
});

test("Auth password hashing, HMAC session tokens, and rate limiter", () => {
  const hash = hashPassword("StrongPass#2026");
  assert.equal(verifyPassword("StrongPass#2026", hash), true);
  assert.equal(verifyPassword("WrongPass", hash), false);

  const token = signSessionToken({
    userId: "u-1",
    email: "owner@example.com",
    exp: Date.now() + 60_000,
  });
  const verified = verifySessionToken(token);
  assert.equal(verified?.email, "owner@example.com");
  assert.equal(verifySessionToken(token + "tamper"), null);

  assert.equal(checkRateLimit("test-bucket", 2, 10_000), true);
  assert.equal(checkRateLimit("test-bucket", 2, 10_000), true);
  assert.equal(checkRateLimit("test-bucket", 2, 10_000), false);
});

test("End-to-end DB lead deduplication, personalized draft, reply hot-detection, suppression, and exports", async () => {
  resetDbForTests();
  const db = await getDb();
  assert.equal(db.dialect, "sqlite");

  const insert1 = await insertOrSkipDuplicateLead({
    external_place_id: "place_abc_1",
    business_name: "Vertex Interior Studio",
    business_category: "Interior designers",
    city: "Delhi",
    state: "Delhi",
    country: "India",
    public_email: "hello@vertexstudio.example",
    public_phone: "+91-98111-22233",
    website_status: "no_website",
    google_business_url: "https://maps.google.com/?cid=999",
    instagram_url: "https://instagram.com/vertexstudio",
    business_services: ["Residential Interiors", "Modular Kitchens"],
    recommended_features: ["Project Gallery", "Enquiry Form"],
    source_urls: ["https://maps.google.com/?cid=999"],
    discovery_source: "google_places",
    lead_score: 92,
    priority_tier: "high",
    outreach_status: "researched",
    researched_at: new Date().toISOString(),
  });
  assert.equal(insert1.created, true);

  // Duplicate detection by phone & name
  const dup = await insertOrSkipDuplicateLead({
    business_name: "Vertex Interior Studio",
    business_category: "Interior designers",
    city: "Delhi",
    public_phone: "919811122233",
    discovery_source: "osm_overpass",
  });
  assert.equal(dup.created, false);
  assert.equal(dup.lead.id, insert1.lead.id);

  // Personalized email strictly represents Independent Website Developer & includes opt-out
  const emailDraft = await generatePersonalizedEmail(insert1.lead);
  assert.match(emailDraft.body_text, /Independent Website Developer/);
  assert.match(emailDraft.body_text, /unsubscribe\?token=/i);
  assert.match(emailDraft.body_text, /Vertex Interior Studio/);

  const queued = await queueOutreachDraftForLead(insert1.lead);
  assert.equal(queued.created, true);

  // Duplicate outreach draft prevented
  const queuedAgain = await queueOutreachDraftForLead(insert1.lead);
  assert.equal(queuedAgain.created, false);

  // Inbound positive reply marks lead as HOT and creates notification
  const replyRes = await processInboundReplyMessage({
    providerMessageId: "msg-in-1",
    providerThreadId: null,
    fromEmail: "hello@vertexstudio.example",
    toEmail: "dev@example.com",
    subject: "Re: A website idea for Vertex Interior Studio",
    bodyText: "Hi, yes we are interested! Can you share pricing and schedule a call this week?",
    receivedAt: new Date().toISOString(),
  });
  assert.equal(replyRes.processed, true);
  assert.equal(replyRes.isHot, true);

  const hotLeads = await queryLeads({ section: "interested" });
  assert.equal(hotLeads.length, 1);
  assert.equal(hotLeads[0].is_hot, true);
  assert.ok(hotLeads[0].suggested_reply);

  const notifs = await db.queryAll("SELECT * FROM notifications WHERE type = 'hot_lead'");
  assert.equal(notifs.length, 1);

  // Suppression blocks future contact
  await addToSuppressionList({
    email: "optout@blockedstudio.example",
    reason: "unsubscribed",
  });
  assert.equal(await isEmailOrDomainSuppressed("someone@blockedstudio.example"), true);

  // CSV & Excel exports
  const allLeads = await queryLeads();
  const csv = leadsToCsvBuffer(allLeads).toString("utf8");
  assert.match(csv, /Vertex Interior Studio/);
  const xlsx = await leadsToExcelBuffer(allLeads);
  assert.ok(xlsx.byteLength > 1000);

  const metrics = await getDashboardMetrics();
  assert.equal(metrics.totalLeads, 1);
  assert.equal(metrics.interestedProspects, 1);
});
