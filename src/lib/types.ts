export const SERVICE_PROVIDER_LABEL = "Independent Website Developer";

export const DEFAULT_TARGET_CATEGORIES = [
  "Interior designers",
  "Modular kitchen businesses",
  "Construction companies",
  "Real estate agents",
  "Property dealers",
  "Architects",
  "Restaurants and cafes",
  "Hotels",
  "Clinics and dental practices",
  "Beauty salons",
  "Gyms and fitness studios",
  "Event management companies",
  "Travel agencies",
  "Photography studios",
  "Educational institutes",
  "Coaching centres",
  "Local manufacturers",
  "Wholesalers and distributors",
  "Home renovation companies",
  "Professional service providers",
] as const;

export type WebsiteStatus =
  | "no_website"
  | "social_only"
  | "outdated"
  | "active_modern"
  | "needs_verification";

export type PriorityTier = "high" | "medium" | "low" | "do_not_contact";

export type OutreachStatus =
  | "discovered"
  | "researched"
  | "draft_pending_approval"
  | "queued"
  | "sent"
  | "delivered"
  | "interested"
  | "follow_up_required"
  | "not_interested"
  | "unsubscribed"
  | "converted"
  | "failed";

export type ReplyClassification =
  | "interested"
  | "wants_pricing"
  | "wants_portfolio"
  | "wants_meeting"
  | "needs_more_info"
  | "not_interested"
  | "no_response"
  | "unsubscribe";

export interface ScoreBreakdown {
  no_official_website: number; // max 30
  active_business_presence: number; // max 15
  portfolio_need: number; // max 15
  public_contact_info: number; // max 10
  growth_signals: number; // max 10
  commercial_potential: number; // max 10
  customer_acquisition: number; // max 10
  rationale: string;
  caveat: string;
}

export interface WebsiteVerificationResult {
  status: WebsiteStatus;
  verifiedUrl: string | null;
  httpStatus: number | null;
  hasSsl: boolean;
  isMobileFriendly: boolean | null;
  hasViewportMeta: boolean | null;
  loadTimeMs: number | null;
  issues: string[];
  verificationMethod: "direct_http" | "search_verified" | "missing_search_api" | "social_redirect";
  checkedAt: string;
}

export interface Lead {
  id: string;
  external_place_id: string | null;
  business_name: string;
  business_category: string;
  owner_name: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  address: string | null;
  public_phone: string | null;
  public_email: string | null;
  official_website_url: string | null;
  website_status: WebsiteStatus;
  website_verification: WebsiteVerificationResult | null;
  instagram_url: string | null;
  facebook_url: string | null;
  google_business_url: string | null;
  business_services: string[];
  website_need_reason: string | null;
  recommended_features: string[];
  source_urls: string[];
  discovery_source: string;
  google_rating: number | null;
  google_review_count: number | null;
  lead_score: number;
  priority_tier: PriorityTier;
  score_breakdown: ScoreBreakdown | null;
  outreach_status: OutreachStatus;
  is_hot: boolean;
  ai_summary: string | null;
  requested_features: string[];
  suggested_reply: string | null;
  last_reply_classification: ReplyClassification | null;
  researched_at: string | null;
  last_contacted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface OutreachEmail {
  id: string;
  lead_id: string;
  to_email: string;
  subject: string;
  body_text: string;
  body_html: string;
  status: "pending_approval" | "approved" | "sent" | "delivered" | "failed" | "replied" | "bounced" | "cancelled";
  provider: "gmail" | "smtp" | null;
  provider_message_id: string | null;
  provider_thread_id: string | null;
  unsubscribe_token: string;
  error_message: string | null;
  retry_count: number;
  approved_at: string | null;
  sent_at: string | null;
  created_at: string;
}

export interface EmailConversation {
  id: string;
  lead_id: string;
  outreach_email_id: string | null;
  direction: "outbound" | "inbound";
  from_email: string;
  to_email: string;
  subject: string;
  body_text: string;
  provider_message_id: string | null;
  provider_thread_id: string | null;
  classification: ReplyClassification | null;
  ai_summary: string | null;
  received_at: string;
}

export interface SuppressionEntry {
  id: string;
  email: string;
  domain: string | null;
  reason: "unsubscribed" | "declined" | "bounced" | "manual";
  source_lead_id: string | null;
  created_at: string;
}

export interface NotificationItem {
  id: string;
  lead_id: string | null;
  type: "hot_lead" | "daily_report" | "system_alert" | "reply_received";
  title: string;
  message: string;
  channels_sent: string[];
  is_read: boolean;
  created_at: string;
}

export interface DailyReport {
  id: string;
  report_date: string;
  leads_discovered: number;
  no_website_found: number;
  outdated_website_found: number;
  high_priority_count: number;
  emails_drafted: number;
  emails_sent: number;
  emails_failed: number;
  replies_received: number;
  hot_leads_detected: number;
  unsubscribes: number;
  summary_markdown: string;
  created_at: string;
}

export interface CampaignConfig {
  id: string;
  name: string;
  categories: string[];
  locations: Array<{ city: string; state?: string; country: string }>;
  is_active: boolean;
  max_leads_per_run: number;
  created_at: string;
  updated_at: string;
}

export interface IntegrationItemStatus {
  id: string;
  name: string;
  configured: boolean;
  requiredFor: string;
  subscriptionType: "free" | "freemium" | "paid";
  missingVars: string[];
  setupHint: string;
}

export interface SystemHealthStatus {
  database: { type: "postgres" | "sqlite"; connected: boolean };
  outreachMode: "approval" | "autonomous";
  dailyEmailLimit: number;
  emailsSentToday: number;
  integrations: IntegrationItemStatus[];
}
