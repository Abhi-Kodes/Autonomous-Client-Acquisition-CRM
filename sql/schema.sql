-- ==============================================================================
-- Autonomous AI Client Acquisition & Lead Generation System — SQL Schema
-- Compatible with SQLite (node:sqlite) and PostgreSQL / Supabase
-- ==============================================================================

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'owner',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS campaigns (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  categories_json TEXT NOT NULL,
  locations_json TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  max_leads_per_run INTEGER NOT NULL DEFAULT 15,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS leads (
  id TEXT PRIMARY KEY,
  external_place_id TEXT UNIQUE,
  business_name TEXT NOT NULL,
  business_category TEXT NOT NULL,
  owner_name TEXT,
  city TEXT,
  state TEXT,
  country TEXT,
  address TEXT,
  public_phone TEXT,
  public_email TEXT,
  official_website_url TEXT,
  website_status TEXT NOT NULL DEFAULT 'needs_verification',
  website_verification_json TEXT,
  instagram_url TEXT,
  facebook_url TEXT,
  google_business_url TEXT,
  business_services_json TEXT NOT NULL DEFAULT '[]',
  website_need_reason TEXT,
  recommended_features_json TEXT NOT NULL DEFAULT '[]',
  source_urls_json TEXT NOT NULL DEFAULT '[]',
  discovery_source TEXT NOT NULL,
  google_rating REAL,
  google_review_count INTEGER,
  lead_score INTEGER NOT NULL DEFAULT 0,
  priority_tier TEXT NOT NULL DEFAULT 'do_not_contact',
  score_breakdown_json TEXT,
  outreach_status TEXT NOT NULL DEFAULT 'discovered',
  is_hot INTEGER NOT NULL DEFAULT 0,
  ai_summary TEXT,
  requested_features_json TEXT NOT NULL DEFAULT '[]',
  suggested_reply TEXT,
  last_reply_classification TEXT,
  researched_at TEXT,
  last_contacted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS outreach_emails (
  id TEXT PRIMARY KEY,
  lead_id TEXT NOT NULL,
  to_email TEXT NOT NULL,
  subject TEXT NOT NULL,
  body_text TEXT NOT NULL,
  body_html TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending_approval',
  provider TEXT,
  provider_message_id TEXT,
  provider_thread_id TEXT,
  unsubscribe_token TEXT UNIQUE NOT NULL,
  error_message TEXT,
  retry_count INTEGER NOT NULL DEFAULT 0,
  approved_at TEXT,
  sent_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS email_conversations (
  id TEXT PRIMARY KEY,
  lead_id TEXT NOT NULL,
  outreach_email_id TEXT,
  direction TEXT NOT NULL,
  from_email TEXT NOT NULL,
  to_email TEXT NOT NULL,
  subject TEXT NOT NULL,
  body_text TEXT NOT NULL,
  provider_message_id TEXT UNIQUE,
  provider_thread_id TEXT,
  classification TEXT,
  ai_summary TEXT,
  received_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS suppression_list (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  domain TEXT,
  reason TEXT NOT NULL,
  source_lead_id TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  lead_id TEXT,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  channels_sent_json TEXT NOT NULL DEFAULT '[]',
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS daily_reports (
  id TEXT PRIMARY KEY,
  report_date TEXT UNIQUE NOT NULL,
  leads_discovered INTEGER NOT NULL DEFAULT 0,
  no_website_found INTEGER NOT NULL DEFAULT 0,
  outdated_website_found INTEGER NOT NULL DEFAULT 0,
  high_priority_count INTEGER NOT NULL DEFAULT 0,
  emails_drafted INTEGER NOT NULL DEFAULT 0,
  emails_sent INTEGER NOT NULL DEFAULT 0,
  emails_failed INTEGER NOT NULL DEFAULT 0,
  replies_received INTEGER NOT NULL DEFAULT 0,
  hot_leads_detected INTEGER NOT NULL DEFAULT 0,
  unsubscribes INTEGER NOT NULL DEFAULT 0,
  summary_markdown TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS system_logs (
  id TEXT PRIMARY KEY,
  level TEXT NOT NULL,
  module TEXT NOT NULL,
  message TEXT NOT NULL,
  meta_json TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_leads_website_status ON leads(website_status);
CREATE INDEX IF NOT EXISTS idx_leads_priority_tier ON leads(priority_tier);
CREATE INDEX IF NOT EXISTS idx_leads_outreach_status ON leads(outreach_status);
CREATE INDEX IF NOT EXISTS idx_leads_is_hot ON leads(is_hot);
CREATE INDEX IF NOT EXISTS idx_leads_email ON leads(public_email);
CREATE INDEX IF NOT EXISTS idx_outreach_lead_id ON outreach_emails(lead_id);
CREATE INDEX IF NOT EXISTS idx_outreach_status ON outreach_emails(status);
CREATE INDEX IF NOT EXISTS idx_suppression_domain ON suppression_list(domain);
