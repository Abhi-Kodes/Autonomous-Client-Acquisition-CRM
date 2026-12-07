import { randomUUID } from "node:crypto";
import { google } from "googleapis";
import nodemailer from "nodemailer";
import { getAppConfig } from "../config";
import { getDb, getSetting } from "../db";
import { logEvent } from "../logger";
import { withRetry } from "../retry";
import { isEmailOrDomainSuppressed } from "../outreach/generator";

export function isGmailConfigured(): boolean {
  const cfg = getAppConfig();
  return Boolean(
    cfg.gmailClientId && cfg.gmailClientSecret && cfg.gmailRefreshToken && cfg.gmailSenderEmail
  );
}

export function isSmtpConfigured(): boolean {
  const cfg = getAppConfig();
  return Boolean(cfg.smtpHost && cfg.smtpUser && cfg.smtpPass);
}

export function isAnyEmailSenderConfigured(): boolean {
  return isGmailConfigured() || isSmtpConfigured();
}

export function createGmailOAuthClient() {
  const cfg = getAppConfig();
  const oauth2 = new google.auth.OAuth2(
    cfg.gmailClientId,
    cfg.gmailClientSecret,
    cfg.gmailRedirectUri
  );
  if (cfg.gmailRefreshToken) {
    oauth2.setCredentials({ refresh_token: cfg.gmailRefreshToken });
  }
  return oauth2;
}

function encodeRawMimeMessage(params: {
  from: string;
  to: string;
  subject: string;
  text: string;
  html: string;
  unsubscribeUrl?: string;
}): string {
  const boundary = `=_Part_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const headers = [
    `From: Independent Website Developer <${params.from}>`,
    `To: ${params.to}`,
    `Subject: =?UTF-8?B?${Buffer.from(params.subject, "utf8").toString("base64")}?=`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
  ];
  if (params.unsubscribeUrl) {
    headers.push(`List-Unsubscribe: <${params.unsubscribeUrl}>`);
  }

  const raw = [
    ...headers,
    "",
    `--${boundary}`,
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: 7bit",
    "",
    params.text,
    "",
    `--${boundary}`,
    "Content-Type: text/html; charset=UTF-8",
    "Content-Transfer-Encoding: 7bit",
    "",
    params.html,
    "",
    `--${boundary}--`,
  ].join("\r\n");

  return Buffer.from(raw, "utf8").toString("base64url");
}

export async function getEmailsSentTodayCount(): Promise<number> {
  const db = await getDb();
  const todayPrefix = new Date().toISOString().slice(0, 10);
  const row = await db.queryOne<{ cnt: number | string }>(
    `SELECT COUNT(*) AS cnt FROM outreach_emails
     WHERE status IN ('sent', 'delivered', 'replied')
       AND sent_at LIKE ?`,
    [`${todayPrefix}%`]
  );
  return Number(row?.cnt ?? 0);
}

export async function sendRawEmail(params: {
  to: string;
  subject: string;
  text: string;
  html: string;
  unsubscribeUrl?: string;
}): Promise<{ provider: "gmail" | "smtp"; messageId: string; threadId: string | null }> {
  const cfg = getAppConfig();

  if (isGmailConfigured()) {
    const auth = createGmailOAuthClient();
    const gmail = google.gmail({ version: "v1", auth });
    const raw = encodeRawMimeMessage({
      from: cfg.gmailSenderEmail,
      to: params.to,
      subject: params.subject,
      text: params.text,
      html: params.html,
      unsubscribeUrl: params.unsubscribeUrl,
    });

    const res = await withRetry(
      () =>
        gmail.users.messages.send({
          userId: "me",
          requestBody: { raw },
        }),
      { retries: 2, label: "gmail_send" }
    );

    return {
      provider: "gmail",
      messageId: res.data.id || randomUUID(),
      threadId: res.data.threadId || null,
    };
  }

  if (isSmtpConfigured()) {
    const transporter = nodemailer.createTransport({
      host: cfg.smtpHost,
      port: cfg.smtpPort,
      secure: cfg.smtpSecure,
      auth: { user: cfg.smtpUser, pass: cfg.smtpPass },
    });

    const info = await withRetry(
      () =>
        transporter.sendMail({
          from: `Independent Website Developer <${cfg.smtpFromEmail}>`,
          to: params.to,
          subject: params.subject,
          text: params.text,
          html: params.html,
          headers: params.unsubscribeUrl
            ? { "List-Unsubscribe": `<${params.unsubscribeUrl}>` }
            : undefined,
        }),
      { retries: 2, label: "smtp_send" }
    );

    return {
      provider: "smtp",
      messageId: info.messageId || randomUUID(),
      threadId: null,
    };
  }

  throw new Error(
    "No authorized email provider is configured. Set Gmail OAuth2 credentials (GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN, GMAIL_SENDER_EMAIL) or SMTP credentials."
  );
}

export async function sendQueuedOutreachEmail(outreachId: string): Promise<{
  sent: boolean;
  error?: string;
}> {
  const db = await getDb();
  const cfg = getAppConfig();
  const emailRow = await db.queryOne<Record<string, unknown>>(
    "SELECT * FROM outreach_emails WHERE id = ?",
    [outreachId]
  );
  if (!emailRow) {
    return { sent: false, error: "Outreach email draft not found" };
  }

  const toEmail = String(emailRow.to_email);
  const leadId = String(emailRow.lead_id);
  const status = String(emailRow.status);

  if (status === "sent" || status === "delivered" || status === "replied") {
    return { sent: false, error: "Email has already been sent" };
  }

  if (await isEmailOrDomainSuppressed(toEmail)) {
    await db.execute(
      "UPDATE outreach_emails SET status = 'cancelled', error_message = 'Recipient suppressed' WHERE id = ?",
      [outreachId]
    );
    return { sent: false, error: "Recipient or domain is in the suppression list" };
  }

  const limitStr = await getSetting("daily_email_limit", String(cfg.dailyEmailLimit));
  const dailyLimit = Math.max(1, Number(limitStr) || cfg.dailyEmailLimit);
  const sentToday = await getEmailsSentTodayCount();
  if (sentToday >= dailyLimit) {
    return { sent: false, error: `Daily sending limit reached (${sentToday}/${dailyLimit})` };
  }

  if (!isAnyEmailSenderConfigured()) {
    return {
      sent: false,
      error: "Email provider not configured. Connect Gmail API OAuth2 or SMTP in environment variables.",
    };
  }

  const unsubscribeUrl = `${cfg.appUrl.replace(/\/$/, "")}/unsubscribe?token=${String(
    emailRow.unsubscribe_token
  )}`;
  const now = new Date().toISOString();

  try {
    const result = await sendRawEmail({
      to: toEmail,
      subject: String(emailRow.subject),
      text: String(emailRow.body_text),
      html: String(emailRow.body_html),
      unsubscribeUrl,
    });

    await db.execute(
      `UPDATE outreach_emails
       SET status = 'delivered', provider = ?, provider_message_id = ?, provider_thread_id = ?,
           approved_at = COALESCE(approved_at, ?), sent_at = ?, error_message = NULL
       WHERE id = ?`,
      [result.provider, result.messageId, result.threadId, now, now, outreachId]
    );

    await db.execute(
      "UPDATE leads SET outreach_status = 'delivered', last_contacted_at = ?, updated_at = ? WHERE id = ?",
      [now, now, leadId]
    );

    const fromAddr = isGmailConfigured() ? cfg.gmailSenderEmail : cfg.smtpFromEmail;
    await db.execute(
      `INSERT INTO email_conversations (
        id, lead_id, outreach_email_id, direction, from_email, to_email,
        subject, body_text, provider_message_id, provider_thread_id, received_at
      ) VALUES (?, ?, ?, 'outbound', ?, ?, ?, ?, ?, ?, ?)`,
      [
        randomUUID(),
        leadId,
        outreachId,
        fromAddr,
        toEmail,
        String(emailRow.subject),
        String(emailRow.body_text),
        result.messageId,
        result.threadId,
        now,
      ]
    );

    await logEvent("info", "email.sender", `Sent outreach email to ${toEmail}`, {
      outreachId,
      leadId,
      provider: result.provider,
    });
    return { sent: true };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    await db.execute(
      `UPDATE outreach_emails
       SET status = 'failed', retry_count = retry_count + 1, error_message = ?
       WHERE id = ?`,
      [errMsg, outreachId]
    );
    await db.execute(
      "UPDATE leads SET outreach_status = 'failed', updated_at = ? WHERE id = ?",
      [now, leadId]
    );
    await logEvent("error", "email.sender", `Failed to send outreach email to ${toEmail}`, {
      outreachId,
      error: errMsg,
    });
    return { sent: false, error: errMsg };
  }
}

export async function addToSuppressionList(params: {
  email: string;
  reason: "unsubscribed" | "declined" | "bounced" | "manual";
  sourceLeadId?: string | null;
}): Promise<void> {
  const db = await getDb();
  const normalized = params.email.trim().toLowerCase();
  const domain = normalized.split("@")[1] || null;
  const now = new Date().toISOString();

  const existing = await db.queryOne<{ id: string }>(
    "SELECT id FROM suppression_list WHERE LOWER(email) = ?",
    [normalized]
  );
  if (!existing) {
    await db.execute(
      `INSERT INTO suppression_list (id, email, domain, reason, source_lead_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [randomUUID(), normalized, domain, params.reason, params.sourceLeadId ?? null, now]
    );
  }
}
