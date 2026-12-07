import { randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import { generateJsonWithGemini, isGeminiConfigured } from "../ai/gemini";
import { getAppConfig } from "../config";
import { getDb } from "../db";
import { logEvent } from "../logger";
import { Lead, SERVICE_PROVIDER_LABEL } from "../types";

const EmailDraftSchema = z.object({
  subject: z.string().min(5).max(160),
  body_text: z.string().min(60).max(2500),
});

export async function isEmailOrDomainSuppressed(email: string): Promise<boolean> {
  const db = await getDb();
  const normalized = email.trim().toLowerCase();
  const domain = normalized.split("@")[1] || "";
  const hit = await db.queryOne<{ id: string }>(
    "SELECT id FROM suppression_list WHERE LOWER(email) = ? OR (domain IS NOT NULL AND LOWER(domain) = ?)",
    [normalized, domain]
  );
  return Boolean(hit);
}

export async function hasAlreadyContactedLead(leadId: string, email: string): Promise<boolean> {
  const db = await getDb();
  const hit = await db.queryOne<{ id: string }>(
    `SELECT id FROM outreach_emails
     WHERE (lead_id = ? OR LOWER(to_email) = LOWER(?))
       AND status IN ('pending_approval', 'approved', 'sent', 'delivered', 'replied')`,
    [leadId, email.trim()]
  );
  return Boolean(hit);
}

function buildUnsubscribeFooter(unsubscribeUrl: string): string {
  return `\n\n---\nIf you prefer not to receive messages like this, simply reply "Unsubscribe" or opt out here: ${unsubscribeUrl}`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\n/g, "<br/>");
}

function buildFallbackEmail(lead: Lead): { subject: string; body_text: string } {
  const location = [lead.city, lead.country].filter(Boolean).join(", ") || "your area";
  const features =
    lead.recommended_features.length > 0
      ? lead.recommended_features.slice(0, 3).join(", ")
      : "a service showcase, mobile-friendly layout, and direct enquiry form";
  const servicesText =
    lead.business_services.length > 0
      ? lead.business_services.slice(0, 2).join(" and ")
      : lead.business_category.toLowerCase();

  const greeting = lead.owner_name ? `Hello ${lead.owner_name},` : `Hello ${lead.business_name} team,`;

  const situationLine =
    lead.website_status === "outdated"
      ? `I noticed your current website for ${lead.business_name} in ${location} could benefit from a modern, mobile-friendly refresh to convert more visitors into enquiries.`
      : `I came across ${lead.business_name} in ${location} and noticed your work in ${servicesText}, while seeing that you don't yet appear to have a dedicated official website.`;

  const subject =
    lead.website_status === "outdated"
      ? `A modern website refresh idea for ${lead.business_name}`
      : `A website idea for ${lead.business_name}`;

  const body_text = `${greeting}

${situationLine}

Having a dedicated, fast, mobile-friendly website with ${features} can make it much easier for local customers to explore your services, trust your brand, and send direct enquiries.

I work as an ${SERVICE_PROVIDER_LABEL} helping local businesses build clean, effective websites at affordable rates.

Would you be open to a quick chat or seeing a few layout ideas tailored for ${lead.business_name}?

Best regards,
${SERVICE_PROVIDER_LABEL}`;

  return { subject, body_text };
}

export async function generatePersonalizedEmail(lead: Lead): Promise<{
  subject: string;
  body_text: string;
  body_html: string;
  unsubscribe_token: string;
  usedAi: boolean;
}> {
  const cfg = getAppConfig();
  const token = randomBytes(24).toString("hex");
  const unsubscribeUrl = `${cfg.appUrl.replace(/\/$/, "")}/unsubscribe?token=${token}`;

  let subject: string;
  let bodyCore: string;
  let usedAi = false;

  if (isGeminiConfigured()) {
    const prompt = `You are writing a concise, natural, human outreach email on behalf of an "${SERVICE_PROVIDER_LABEL}".
CRITICAL RULES:
- Never invent a company or agency name. Sign off strictly as "${SERVICE_PROVIDER_LABEL}".
- Address "${lead.business_name}"${lead.owner_name ? ` (Owner: ${lead.owner_name})` : ""} naturally.
- Reference only these verified facts:
  - Category: ${lead.business_category}
  - Location: ${[lead.city, lead.state, lead.country].filter(Boolean).join(", ") || "Local area"}
  - Services: ${lead.business_services.join(", ") || lead.business_category}
  - Website Status: ${lead.website_status}
  - Why a website helps: ${lead.website_need_reason || "Showcase services and capture direct customer enquiries"}
  - Suggested Website Features: ${lead.recommended_features.join(", ") || "Service showcase, project gallery, enquiry form"}
- Explain clearly how a mobile-friendly website can help showcase their work and bring direct enquiries at an affordable price.
- Sound warm, respectful, and conversational. Avoid pushy sales hype, false urgency, or pricing promises.
- End with a simple, low-pressure reply invitation (e.g., asking if they'd like to explore ideas).
- Do NOT include an unsubscribe footer (the system appends it automatically).

Return JSON with keys "subject" and "body_text".`;

    try {
      const draft = await generateJsonWithGemini(prompt, EmailDraftSchema);
      subject = draft.subject;
      bodyCore = draft.body_text;
      usedAi = true;
    } catch (err) {
      await logEvent("warn", "outreach.generator", "Gemini email generation failed; using structured fallback", {
        leadId: lead.id,
        error: err instanceof Error ? err.message : String(err),
      });
      const fb = buildFallbackEmail(lead);
      subject = fb.subject;
      bodyCore = fb.body_text;
    }
  } else {
    const fb = buildFallbackEmail(lead);
    subject = fb.subject;
    bodyCore = fb.body_text;
  }

  const body_text = `${bodyCore.trim()}${buildUnsubscribeFooter(unsubscribeUrl)}`;
  const body_html = `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #1f2937; line-height: 1.6; max-width: 600px;">
  <p>${escapeHtml(bodyCore.trim())}</p>
  <hr style="border:none;border-top:1px solid #e5e7eb;margin:20px 0;"/>
  <p style="font-size:12px;color:#6b7280;">If you prefer not to receive messages like this, reply "Unsubscribe" or <a href="${unsubscribeUrl}">click here to opt out</a>.</p>
</div>`;

  return {
    subject,
    body_text,
    body_html,
    unsubscribe_token: token,
    usedAi,
  };
}

export async function queueOutreachDraftForLead(lead: Lead): Promise<{
  created: boolean;
  reason?: string;
  outreachId?: string;
}> {
  if (!lead.public_email) {
    return { created: false, reason: "Lead has no verified public email address" };
  }
  if (lead.website_status === "active_modern") {
    return { created: false, reason: "Lead already has an active modern website" };
  }
  if (lead.priority_tier === "do_not_contact" || lead.lead_score < 40) {
    return { created: false, reason: "Lead score is below outreach threshold (40)" };
  }
  if (await isEmailOrDomainSuppressed(lead.public_email)) {
    return { created: false, reason: "Email or domain is on the suppression list" };
  }
  if (await hasAlreadyContactedLead(lead.id, lead.public_email)) {
    return { created: false, reason: "Lead already has an outreach draft or sent email" };
  }

  const draft = await generatePersonalizedEmail(lead);
  const db = await getDb();
  const id = randomUUID();
  const now = new Date().toISOString();

  await db.execute(
    `INSERT INTO outreach_emails (
      id, lead_id, to_email, subject, body_text, body_html,
      status, unsubscribe_token, retry_count, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, 'pending_approval', ?, 0, ?)`,
    [id, lead.id, lead.public_email.toLowerCase(), draft.subject, draft.body_text, draft.body_html, draft.unsubscribe_token, now]
  );

  await db.execute(
    "UPDATE leads SET outreach_status = 'draft_pending_approval', updated_at = ? WHERE id = ?",
    [now, lead.id]
  );

  return { created: true, outreachId: id };
}
