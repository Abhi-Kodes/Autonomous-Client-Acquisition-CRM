import type { IntegrationItemStatus } from "./types";

export function getAppConfig() {
  return {
    appUrl: process.env.APP_URL || "http://localhost:3000",
    sessionSecret: process.env.SESSION_SECRET || "",
    adminEmail: process.env.ADMIN_EMAIL || "",
    adminPassword: process.env.ADMIN_PASSWORD || "",
    cronSecret: process.env.CRON_SECRET || "",
    databaseUrl: process.env.DATABASE_URL || "",
    sqlitePath: process.env.SQLITE_PATH || "./data/acquisition.db",
    geminiApiKey: process.env.GEMINI_API_KEY || "",
    geminiModel: process.env.GEMINI_MODEL || "gemini-4-hydrogen",
    googlePlacesApiKey: process.env.GOOGLE_PLACES_API_KEY || "",
    googleCseApiKey: process.env.GOOGLE_CSE_API_KEY || "",
    googleCseCx: process.env.GOOGLE_CSE_CX || "",
    gmailClientId: process.env.GMAIL_CLIENT_ID || "",
    gmailClientSecret: process.env.GMAIL_CLIENT_SECRET || "",
    gmailRedirectUri:
      process.env.GMAIL_REDIRECT_URI ||
      `${process.env.APP_URL || "http://localhost:3000"}/api/auth/gmail/callback`,
    gmailRefreshToken: process.env.GMAIL_REFRESH_TOKEN || "",
    gmailSenderEmail: process.env.GMAIL_SENDER_EMAIL || "",
    smtpHost: process.env.SMTP_HOST || "",
    smtpPort: Number(process.env.SMTP_PORT || "587"),
    smtpSecure: process.env.SMTP_SECURE === "true",
    smtpUser: process.env.SMTP_USER || "",
    smtpPass: process.env.SMTP_PASS || "",
    smtpFromEmail: process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER || "",
    imapHost: process.env.IMAP_HOST || "",
    imapPort: Number(process.env.IMAP_PORT || "993"),
    imapUser: process.env.IMAP_USER || process.env.SMTP_USER || "",
    imapPass: process.env.IMAP_PASS || process.env.SMTP_PASS || "",
    alertEmail:
      process.env.ALERT_EMAIL ||
      process.env.GMAIL_SENDER_EMAIL ||
      process.env.ADMIN_EMAIL ||
      "",
    telegramBotToken: process.env.TELEGRAM_BOT_TOKEN || "",
    telegramChatId: process.env.TELEGRAM_CHAT_ID || "",
    outreachMode:
      process.env.OUTREACH_MODE === "autonomous" ? ("autonomous" as const) : ("approval" as const),
    dailyEmailLimit: Math.max(1, Number(process.env.DAILY_EMAIL_LIMIT || "20")),
    cronTz: process.env.CRON_TZ || "Asia/Kolkata",
    cronMorning: process.env.CRON_MORNING || "0 9 * * *",
    cronAfternoon: process.env.CRON_AFTERNOON || "0 14 * * *",
    cronEvening: process.env.CRON_EVENING || "0 19 * * *",
  };
}

export function getIntegrationStatuses(): IntegrationItemStatus[] {
  const cfg = getAppConfig();

  const missingGemini = cfg.geminiApiKey ? [] : ["GEMINI_API_KEY"];
  const missingPlaces = cfg.googlePlacesApiKey ? [] : ["GOOGLE_PLACES_API_KEY"];
  const missingCse = [
    ...(cfg.googleCseApiKey ? [] : ["GOOGLE_CSE_API_KEY"]),
    ...(cfg.googleCseCx ? [] : ["GOOGLE_CSE_CX"]),
  ];

  const missingGmail = [
    ...(cfg.gmailClientId ? [] : ["GMAIL_CLIENT_ID"]),
    ...(cfg.gmailClientSecret ? [] : ["GMAIL_CLIENT_SECRET"]),
    ...(cfg.gmailRefreshToken ? [] : ["GMAIL_REFRESH_TOKEN"]),
    ...(cfg.gmailSenderEmail ? [] : ["GMAIL_SENDER_EMAIL"]),
  ];

  const missingSmtp = [
    ...(cfg.smtpHost ? [] : ["SMTP_HOST"]),
    ...(cfg.smtpUser ? [] : ["SMTP_USER"]),
    ...(cfg.smtpPass ? [] : ["SMTP_PASS"]),
  ];

  const missingImap = [
    ...(cfg.imapHost ? [] : ["IMAP_HOST"]),
    ...(cfg.imapUser ? [] : ["IMAP_USER"]),
    ...(cfg.imapPass ? [] : ["IMAP_PASS"]),
  ];

  const missingTelegram = [
    ...(cfg.telegramBotToken ? [] : ["TELEGRAM_BOT_TOKEN"]),
    ...(cfg.telegramChatId ? [] : ["TELEGRAM_CHAT_ID"]),
  ];

  return [
    {
      id: "gemini",
      name: "Gemini AI API",
      configured: missingGemini.length === 0,
      requiredFor: "Business research synthesis, personalized outreach emails, and 8-class reply analysis",
      subscriptionType: "freemium",
      missingVars: missingGemini,
      setupHint: "Create an API key in Google AI Studio (free tier available; paid tier for higher rate limits).",
    },
    {
      id: "google_places",
      name: "Google Places API (New)",
      configured: missingPlaces.length === 0,
      requiredFor: "Primary business discovery, Google Business Profile links, phone numbers, and review counts",
      subscriptionType: "paid",
      missingVars: missingPlaces,
      setupHint: "Enable Places API (New) in Google Cloud Console with billing enabled (includes monthly Maps credit).",
    },
    {
      id: "overpass",
      name: "OpenStreetMap Overpass API",
      configured: true,
      requiredFor: "Free public business directory supplement/fallback when Google Places is unconfigured",
      subscriptionType: "free",
      missingVars: [],
      setupHint: "Built-in public API (no key required; subject to public rate limits).",
    },
    {
      id: "google_cse",
      name: "Google Custom Search API",
      configured: missingCse.length === 0,
      requiredFor: "Secondary web search to verify whether businesses without a GBP URL actually lack a website",
      subscriptionType: "freemium",
      missingVars: missingCse,
      setupHint: "Free for up to 100 queries/day via Google Programmable Search Engine + Cloud Custom Search API.",
    },
    {
      id: "gmail",
      name: "Gmail API (OAuth2)",
      configured: missingGmail.length === 0,
      requiredFor: "Authorized outreach sending, thread tracking, and automatic reply monitoring",
      subscriptionType: "free",
      missingVars: missingGmail,
      setupHint: "Create OAuth2 Web Credentials in Google Cloud Console and complete /api/auth/gmail/start or set GMAIL_REFRESH_TOKEN.",
    },
    {
      id: "smtp_imap",
      name: "SMTP / IMAP Email Fallback",
      configured: missingSmtp.length === 0,
      requiredFor: "Alternative email sending & reply polling when not using Gmail OAuth2",
      subscriptionType: "free",
      missingVars: missingImap.length > 0 ? [...missingSmtp, ...missingImap] : missingSmtp,
      setupHint: "Configure SMTP_HOST/USER/PASS for sending and IMAP_HOST/USER/PASS for reply polling.",
    },
    {
      id: "telegram",
      name: "Telegram Bot Notifications",
      configured: missingTelegram.length === 0,
      requiredFor: "Instant mobile/desktop alerts when a HOT prospect replies",
      subscriptionType: "free",
      missingVars: missingTelegram,
      setupHint: "Create a bot with @BotFather and set TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID.",
    },
    {
      id: "postgres",
      name: "PostgreSQL / Supabase Cloud DB",
      configured: Boolean(cfg.databaseUrl && cfg.databaseUrl.startsWith("postgres")),
      requiredFor: "Persistent cloud database for 24/7 off-laptop deployments (local SQLite is active as fallback)",
      subscriptionType: "freemium",
      missingVars: cfg.databaseUrl ? [] : ["DATABASE_URL"],
      setupHint: "Set DATABASE_URL to a Supabase, Neon, or Railway PostgreSQL connection string for cloud hosting.",
    },
  ];
}
