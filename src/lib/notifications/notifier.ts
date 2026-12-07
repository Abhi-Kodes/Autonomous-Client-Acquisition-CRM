import { randomUUID } from "node:crypto";
import { getAppConfig } from "../config";
import { getDb } from "../db";
import { isAnyEmailSenderConfigured, sendRawEmail } from "../email/sender";
import { logEvent } from "../logger";
import { withRetry } from "../retry";
import type { DailyReport, Lead, ReplyClassification } from "../types";

async function sendTelegramMessage(text: string): Promise<boolean> {
  const cfg = getAppConfig();
  if (!cfg.telegramBotToken || !cfg.telegramChatId) return false;

  try {
    await withRetry(async () => {
      const res = await fetch(
        `https://api.telegram.org/bot${cfg.telegramBotToken}/sendMessage`,
        {
          method: "POST",
          signal: AbortSignal.timeout(8000),
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: cfg.telegramChatId,
            text,
          }),
        }
      );
      if (!res.ok) {
        throw new Error(`Telegram API ${res.status}: ${await res.text()}`);
      }
    });
    return true;
  } catch (err) {
    await logEvent("warn", "notifications.telegram", "Failed to send Telegram alert", {
      error: err instanceof Error ? err.message : String(err),
    });
    return false;
  }
}

export async function createDashboardNotification(params: {
  leadId?: string | null;
  type: "hot_lead" | "daily_report" | "system_alert" | "reply_received";
  title: string;
  message: string;
  channelsSent: string[];
}): Promise<void> {
  const db = await getDb();
  await db.execute(
    `INSERT INTO notifications (id, lead_id, type, title, message, channels_sent_json, is_read, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
    [
      randomUUID(),
      params.leadId ?? null,
      params.type,
      params.title,
      params.message,
      JSON.stringify(params.channelsSent),
      new Date().toISOString(),
    ]
  );
}

const CLASSIFICATION_LABEL: Record<ReplyClassification, string> = {
  interested: "Interested in website development",
  wants_pricing: "Requested pricing details",
  wants_portfolio: "Requested portfolio / sample work",
  wants_meeting: "Requested a meeting / call",
  needs_more_info: "Asked for more information",
  not_interested: "Not interested",
  no_response: "No response",
  unsubscribe: "Unsubscribed",
};

export function formatHotLeadAlert(lead: Lead): string {
  const location = [lead.city, lead.state, lead.country].filter(Boolean).join(", ") || "Unknown";
  const websiteStatusLabel =
    lead.website_status === "no_website" || lead.website_status === "social_only"
      ? "No verified official website"
      : lead.website_status === "outdated"
      ? "Outdated / non-mobile-friendly website"
      : lead.website_status;

  const contact = [lead.public_email, lead.public_phone].filter(Boolean).join(" | ") || "Public business contact";
  const interest =
    (lead.last_reply_classification && CLASSIFICATION_LABEL[lead.last_reply_classification]) ||
    "Interested prospect";
  const requirement =
    lead.requested_features.length > 0
      ? lead.requested_features.join(", ")
      : lead.recommended_features.join(", ") || "Professional business website";

  return `NEW HOT CLIENT LEAD!

Business: ${lead.business_name}
Location: ${location}
Website Status: ${websiteStatusLabel}
Contact: ${contact}
Lead Score: ${lead.lead_score}/100
Interest: ${interest}
Requirement: ${requirement}

AI Summary:
${lead.ai_summary || "The prospect replied positively to website development outreach."}

Recommended Action:
Review the conversation and suggested reply in the CRM dashboard, then respond directly to begin the project discussion.`;
}

export async function notifyHotLead(lead: Lead): Promise<string[]> {
  const cfg = getAppConfig();
  const formatted = formatHotLeadAlert(lead);
  const channels: string[] = ["dashboard"];

  if (cfg.alertEmail && isAnyEmailSenderConfigured()) {
    try {
      await sendRawEmail({
        to: cfg.alertEmail,
        subject: `NEW HOT CLIENT LEAD: ${lead.business_name} (${lead.lead_score}/100)`,
        text: formatted,
        html: `<pre style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; white-space: pre-wrap; line-height: 1.5;">${formatted
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")}</pre>`,
      });
      channels.push("email");
    } catch (err) {
      await logEvent("warn", "notifications.email", "Failed to send hot lead email alert", {
        leadId: lead.id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (await sendTelegramMessage(formatted)) {
    channels.push("telegram");
  }

  await createDashboardNotification({
    leadId: lead.id,
    type: "hot_lead",
    title: `NEW HOT CLIENT LEAD: ${lead.business_name}`,
    message: formatted,
    channelsSent: channels,
  });

  return channels;
}

export async function notifyDailyReport(report: DailyReport): Promise<void> {
  const cfg = getAppConfig();
  const channels: string[] = ["dashboard"];
  const title = `Daily Acquisition Report — ${report.report_date}`;

  if (cfg.alertEmail && isAnyEmailSenderConfigured()) {
    try {
      await sendRawEmail({
        to: cfg.alertEmail,
        subject: title,
        text: report.summary_markdown,
        html: `<pre style="font-family: sans-serif; white-space: pre-wrap;">${report.summary_markdown
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")}</pre>`,
      });
      channels.push("email");
    } catch {
      // logged separately
    }
  }

  if (await sendTelegramMessage(`${title}\n\n${report.summary_markdown}`)) {
    channels.push("telegram");
  }

  await createDashboardNotification({
    type: "daily_report",
    title,
    message: report.summary_markdown,
    channelsSent: channels,
  });
}
