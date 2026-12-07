import { randomUUID } from "node:crypto";
import { google } from "googleapis";
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { z } from "zod";
import { generateJsonWithGemini, isGeminiConfigured } from "../ai/gemini";
import { getAppConfig } from "../config";
import { getDb } from "../db";
import {
  addToSuppressionList,
  createGmailOAuthClient,
  isGmailConfigured,
} from "../email/sender";
import { mapLeadRow } from "../leads-repo";
import { logEvent } from "../logger";
import { notifyHotLead } from "../notifications/notifier";
import { SERVICE_PROVIDER_LABEL, type Lead, type ReplyClassification } from "../types";

const ReplyAnalysisSchema = z.object({
  classification: z.enum([
    "interested",
    "wants_pricing",
    "wants_portfolio",
    "wants_meeting",
    "needs_more_info",
    "not_interested",
    "no_response",
    "unsubscribe",
  ]),
  ai_summary: z.string().min(5),
  requested_features: z.array(z.string()).max(8),
  suggested_reply: z.string().min(10),
});

export function isImapConfigured(): boolean {
  const cfg = getAppConfig();
  return Boolean(cfg.imapHost && cfg.imapUser && cfg.imapPass);
}

function deterministicReplyClassification(text: string, lead: Lead) {
  const lower = text.toLowerCase();
  let classification: ReplyClassification = "needs_more_info";

  if (/\b(unsubscribe|remove me|stop emailing|opt out|take me off)\b/i.test(lower)) {
    classification = "unsubscribe";
  } else if (/\b(not interested|no thanks|already have a website|don't need|do not need)\b/i.test(lower)) {
    classification = "not_interested";
  } else if (/\b(call|meeting|schedule|zoom|google meet|phone|speak|discuss)\b/i.test(lower)) {
    classification = "wants_meeting";
  } else if (/\b(price|pricing|cost|quote|budget|how much|charges|fee)\b/i.test(lower)) {
    classification = "wants_pricing";
  } else if (/\b(portfolio|samples|examples|previous work|projects)\b/i.test(lower)) {
    classification = "wants_portfolio";
  } else if (/\b(yes|interested|sure|sounds good|tell me more|let's talk|go ahead)\b/i.test(lower)) {
    classification = "interested";
  }

  const isPositive = ["interested", "wants_pricing", "wants_portfolio", "wants_meeting", "needs_more_info"].includes(
    classification
  );

  const suggested_reply = isPositive
    ? `Hello ${lead.owner_name || lead.business_name + " team"},\n\nThank you for getting back to me! I would be glad to learn a bit more about what you want your website to achieve for ${lead.business_name} (such as key pages, enquiry forms, or gallery sections) so I can share relevant ideas and options.\n\nWhat time works best for a brief chat or email follow-up?\n\nBest regards,\n${SERVICE_PROVIDER_LABEL}`
    : `Thank you for letting me know. I have updated our records and will not send further follow-ups.\n\nBest regards,\n${SERVICE_PROVIDER_LABEL}`;

  return {
    classification,
    ai_summary: `Prospect reply classified as "${classification}" based on message content.`,
    requested_features: lead.recommended_features.slice(0, 3),
    suggested_reply,
  };
}

export async function analyzeReplyWithAI(replyText: string, lead: Lead) {
  if (!isGeminiConfigured()) {
    return deterministicReplyClassification(replyText, lead);
  }

  const prompt = `You are analyzing an email reply received by an "${SERVICE_PROVIDER_LABEL}" from "${lead.business_name}" (${lead.business_category}).
Classify the reply into EXACTLY ONE of:
- interested
- wants_pricing
- wants_portfolio
- wants_meeting
- needs_more_info
- not_interested
- no_response
- unsubscribe

CRITICAL RULES FOR "suggested_reply":
- Sign off strictly as "${SERVICE_PROVIDER_LABEL}".
- NEVER promise specific prices, fixed delivery dates, or custom technical guarantees without the developer's approval.
- Keep it warm, helpful, and focused on clarifying their needs or inviting them to a direct conversation.

Reply text:
"""
${replyText.slice(0, 3000)}
"""

Return JSON with keys: "classification", "ai_summary", "requested_features" (string array), "suggested_reply".`;

  try {
    return await generateJsonWithGemini(prompt, ReplyAnalysisSchema);
  } catch (err) {
    await logEvent("warn", "replies.ai", "Gemini reply classification failed; using deterministic fallback", {
      leadId: lead.id,
      error: err instanceof Error ? err.message : String(err),
    });
    return deterministicReplyClassification(replyText, lead);
  }
}

export async function processInboundReplyMessage(params: {
  providerMessageId: string;
  providerThreadId: string | null;
  fromEmail: string;
  toEmail: string;
  subject: string;
  bodyText: string;
  receivedAt: string;
}): Promise<{ processed: boolean; isHot: boolean }> {
  const db = await getDb();

  const already = await db.queryOne<{ id: string }>(
    "SELECT id FROM email_conversations WHERE provider_message_id = ?",
    [params.providerMessageId]
  );
  if (already) return { processed: false, isHot: false };

  // Match to outreach email or lead by threadId or fromEmail
  let outreachRow: Record<string, unknown> | null = null;
  if (params.providerThreadId) {
    outreachRow = await db.queryOne(
      "SELECT * FROM outreach_emails WHERE provider_thread_id = ?",
      [params.providerThreadId]
    );
  }

  const cleanFrom = (params.fromEmail.match(/<([^>]+)>/)?.[1] || params.fromEmail)
    .trim()
    .toLowerCase();

  if (!outreachRow) {
    outreachRow = await db.queryOne(
      "SELECT * FROM outreach_emails WHERE LOWER(to_email) = ? ORDER BY sent_at DESC LIMIT 1",
      [cleanFrom]
    );
  }

  let leadRow: Record<string, unknown> | null = null;
  if (outreachRow) {
    leadRow = await db.queryOne("SELECT * FROM leads WHERE id = ?", [
      String(outreachRow.lead_id),
    ]);
  } else {
    leadRow = await db.queryOne(
      "SELECT * FROM leads WHERE LOWER(public_email) = ?",
      [cleanFrom]
    );
  }

  if (!leadRow) {
    return { processed: false, isHot: false };
  }

  const lead = mapLeadRow(leadRow);
  const analysis = await analyzeReplyWithAI(params.bodyText, lead);
  const now = new Date().toISOString();

  await db.execute(
    `INSERT INTO email_conversations (
      id, lead_id, outreach_email_id, direction, from_email, to_email,
      subject, body_text, provider_message_id, provider_thread_id,
      classification, ai_summary, received_at
    ) VALUES (?, ?, ?, 'inbound', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      randomUUID(),
      lead.id,
      outreachRow ? String(outreachRow.id) : null,
      cleanFrom,
      params.toEmail,
      params.subject,
      params.bodyText,
      params.providerMessageId,
      params.providerThreadId,
      analysis.classification,
      analysis.ai_summary,
      params.receivedAt,
    ]
  );

  if (outreachRow) {
    await db.execute(
      "UPDATE outreach_emails SET status = 'replied' WHERE id = ?",
      [String(outreachRow.id)]
    );
  }

  const positiveIntents: ReplyClassification[] = [
    "interested",
    "wants_pricing",
    "wants_portfolio",
    "wants_meeting",
    "needs_more_info",
  ];
  const isHot = positiveIntents.includes(analysis.classification);

  if (isHot) {
    const newOutreachStatus =
      analysis.classification === "needs_more_info" ? "follow_up_required" : "interested";
    await db.execute(
      `UPDATE leads
       SET is_hot = 1, outreach_status = ?, ai_summary = ?,
           requested_features_json = ?, suggested_reply = ?,
           last_reply_classification = ?, updated_at = ?
       WHERE id = ?`,
      [
        newOutreachStatus,
        analysis.ai_summary,
        JSON.stringify(analysis.requested_features),
        analysis.suggested_reply,
        analysis.classification,
        now,
        lead.id,
      ]
    );

    const updatedRow = await db.queryOne("SELECT * FROM leads WHERE id = ?", [lead.id]);
    if (updatedRow) {
      await notifyHotLead(mapLeadRow(updatedRow));
    }
  } else if (analysis.classification === "unsubscribe" || analysis.classification === "not_interested") {
    const status = analysis.classification === "unsubscribe" ? "unsubscribed" : "not_interested";
    await db.execute(
      `UPDATE leads
       SET is_hot = 0, outreach_status = ?, ai_summary = ?,
           last_reply_classification = ?, updated_at = ?
       WHERE id = ?`,
      [status, analysis.ai_summary, analysis.classification, now, lead.id]
    );
    await addToSuppressionList({
      email: cleanFrom,
      reason: analysis.classification === "unsubscribe" ? "unsubscribed" : "declined",
      sourceLeadId: lead.id,
    });
  }

  return { processed: true, isHot };
}

function decodeGmailBody(payload: Record<string, unknown> | undefined): string {
  if (!payload) return "";
  const body = payload.body as { data?: string } | undefined;
  if (body?.data) {
    return Buffer.from(body.data, "base64url").toString("utf8");
  }
  const parts = (payload.parts as Array<Record<string, unknown>>) || [];
  for (const part of parts) {
    if (part.mimeType === "text/plain") {
      const text = decodeGmailBody(part);
      if (text) return text;
    }
  }
  for (const part of parts) {
    const text = decodeGmailBody(part);
    if (text) return text;
  }
  return "";
}

export async function pollAndProcessReplies(): Promise<{
  checked: boolean;
  repliesProcessed: number;
  hotLeadsDetected: number;
  warnings: string[];
}> {
  const cfg = getAppConfig();
  const warnings: string[] = [];
  let repliesProcessed = 0;
  let hotLeadsDetected = 0;

  if (isGmailConfigured()) {
    try {
      const auth = createGmailOAuthClient();
      const gmail = google.gmail({ version: "v1", auth });
      const listRes = await gmail.users.messages.list({
        userId: "me",
        q: "in:inbox newer_than:7d",
        maxResults: 50,
      });

      for (const msgRef of listRes.data.messages ?? []) {
        if (!msgRef.id) continue;
        const msg = await gmail.users.messages.get({
          userId: "me",
          id: msgRef.id,
          format: "full",
        });

        const headers = msg.data.payload?.headers ?? [];
        const getHeader = (name: string) =>
          headers.find((h) => h.name?.toLowerCase() === name.toLowerCase())?.value || "";

        const from = getHeader("From");
        if (from.toLowerCase().includes(cfg.gmailSenderEmail.toLowerCase())) continue;

        const bodyText = decodeGmailBody(msg.data.payload as Record<string, unknown>) ||
          msg.data.snippet ||
          "";

        const res = await processInboundReplyMessage({
          providerMessageId: msg.data.id || msgRef.id,
          providerThreadId: msg.data.threadId || null,
          fromEmail: from,
          toEmail: getHeader("To") || cfg.gmailSenderEmail,
          subject: getHeader("Subject") || "(No Subject)",
          bodyText,
          receivedAt: msg.data.internalDate
            ? new Date(Number(msg.data.internalDate)).toISOString()
            : new Date().toISOString(),
        });

        if (res.processed) {
          repliesProcessed++;
          if (res.isHot) hotLeadsDetected++;
        }
      }

      return { checked: true, repliesProcessed, hotLeadsDetected, warnings };
    } catch (err) {
      warnings.push(
        `Gmail reply polling failed: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  if (isImapConfigured()) {
    const client = new ImapFlow({
      host: cfg.imapHost,
      port: cfg.imapPort,
      secure: true,
      auth: { user: cfg.imapUser, pass: cfg.imapPass },
      logger: false,
    });
    try {
      await client.connect();
      const lock = await client.getMailboxLock("INBOX");
      try {
        const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
        const uids = await client.search({ since });
        if (Array.isArray(uids)) {
          for (const uid of uids.slice(-50)) {
            const fetched = await client.fetchOne(String(uid), { source: true });
            if (!fetched || !("source" in fetched) || !fetched.source) continue;
            const parsed = await simpleParser(fetched.source);
            const fromEmail = parsed.from?.value?.[0]?.address || "";
            if (!fromEmail || fromEmail.toLowerCase() === cfg.imapUser.toLowerCase()) continue;

            const res = await processInboundReplyMessage({
              providerMessageId: parsed.messageId || `imap_${uid}`,
              providerThreadId: parsed.inReplyTo || null,
              fromEmail,
              toEmail: cfg.imapUser,
              subject: parsed.subject || "(No Subject)",
              bodyText: parsed.text || "",
              receivedAt: (parsed.date || new Date()).toISOString(),
            });

            if (res.processed) {
              repliesProcessed++;
              if (res.isHot) hotLeadsDetected++;
            }
          }
        }
      } finally {
        lock.release();
      }
      await client.logout();
      return { checked: true, repliesProcessed, hotLeadsDetected, warnings };
    } catch (err) {
      warnings.push(
        `IMAP reply polling failed: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  if (warnings.length === 0) {
    warnings.push(
      "Neither Gmail OAuth2 nor IMAP is configured; incoming reply monitoring is skipped."
    );
  }
  return { checked: false, repliesProcessed, hotLeadsDetected, warnings };
}
