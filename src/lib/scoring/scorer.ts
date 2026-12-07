import type { Lead, PriorityTier, ScoreBreakdown, WebsiteStatus } from "../types";

const HIGH_PORTFOLIO_CATEGORIES = [
  "interior",
  "modular kitchen",
  "architect",
  "photography",
  "event",
  "beauty",
  "salon",
  "renovation",
  "construction",
  "hotel",
  "real estate",
  "property",
  "restaurant",
  "cafe",
  "clinic",
  "dental",
  "gym",
  "fitness",
];

const HIGH_COMMERCIAL_CATEGORIES = [
  "real estate",
  "property",
  "construction",
  "interior",
  "modular kitchen",
  "architect",
  "hotel",
  "clinic",
  "dental",
  "manufacturer",
  "wholesaler",
  "distributor",
  "renovation",
  "event",
];

export function classifyPriorityTier(score: number): PriorityTier {
  if (score >= 80) return "high";
  if (score >= 60) return "medium";
  if (score >= 40) return "low";
  return "do_not_contact";
}

export function scoreLead(input: {
  business_category: string;
  website_status: WebsiteStatus;
  google_business_url: string | null;
  instagram_url: string | null;
  facebook_url: string | null;
  google_rating: number | null;
  google_review_count: number | null;
  public_email: string | null;
  public_phone: string | null;
  business_services: string[];
}): { score: number; tier: PriorityTier; breakdown: ScoreBreakdown } {
  const cat = input.business_category.toLowerCase();

  // 1. No official website (max 30)
  let no_official_website = 0;
  if (input.website_status === "no_website" || input.website_status === "social_only") {
    no_official_website = 30;
  } else if (input.website_status === "needs_verification") {
    no_official_website = 20;
  } else if (input.website_status === "outdated") {
    no_official_website = 18;
  }

  // 2. Active business presence (max 15)
  let active_business_presence = 0;
  if (input.google_business_url) active_business_presence += 6;
  if (input.instagram_url || input.facebook_url) active_business_presence += 5;
  if ((input.google_review_count ?? 0) >= 3 || (input.google_rating ?? 0) >= 3.8) {
    active_business_presence += 4;
  } else if (input.public_phone || input.public_email) {
    active_business_presence += 3;
  }
  active_business_presence = Math.min(15, active_business_presence);

  // 3. Strong need for an online portfolio (max 15)
  const portfolio_need = HIGH_PORTFOLIO_CATEGORIES.some((k) => cat.includes(k)) ? 15 : 11;

  // 4. Public business contact information (max 10)
  let public_contact_info = 0;
  if (input.public_email) public_contact_info += 6;
  if (input.public_phone) public_contact_info += 4;
  public_contact_info = Math.min(10, public_contact_info);

  // 5. Signs of business growth (max 10)
  let growth_signals = 3;
  const reviews = input.google_review_count ?? 0;
  if (reviews >= 50) growth_signals = 10;
  else if (reviews >= 20) growth_signals = 8;
  else if (reviews >= 5) growth_signals = 6;
  else if (input.business_services.length >= 2) growth_signals = 5;

  // 6. High commercial potential (max 10)
  const commercial_potential = HIGH_COMMERCIAL_CATEGORIES.some((k) => cat.includes(k)) ? 10 : 7;

  // 7. Evidence of active customer acquisition (max 10)
  let customer_acquisition = 0;
  if (input.google_business_url && reviews > 0) customer_acquisition += 5;
  else if (input.google_business_url) customer_acquisition += 3;
  if (input.instagram_url || input.facebook_url) customer_acquisition += 5;
  else if (input.public_phone) customer_acquisition += 2;
  customer_acquisition = Math.min(10, customer_acquisition);

  const score = Math.min(
    100,
    no_official_website +
      active_business_presence +
      portfolio_need +
      public_contact_info +
      growth_signals +
      commercial_potential +
      customer_acquisition
  );

  const tier = classifyPriorityTier(score);

  const rationaleParts: string[] = [];
  if (input.website_status === "no_website" || input.website_status === "social_only") {
    rationaleParts.push("No verified official website");
  } else if (input.website_status === "outdated") {
    rationaleParts.push("Existing website has quality or mobile-readiness issues");
  } else if (input.website_status === "needs_verification") {
    rationaleParts.push("Website absence requires search verification");
  } else {
    rationaleParts.push("Already operates a modern website");
  }
  if (input.public_email) rationaleParts.push("verified public email available");
  if (reviews > 0) rationaleParts.push(`${reviews} public reviews`);

  return {
    score,
    tier,
    breakdown: {
      no_official_website,
      active_business_presence,
      portfolio_need,
      public_contact_info,
      growth_signals,
      commercial_potential,
      customer_acquisition,
      rationale: rationaleParts.join("; "),
      caveat: "Score reflects verified business fit signals only and is not proof of purchase intent.",
    },
  };
}

export function scoreLeadRecord(lead: Lead) {
  return scoreLead({
    business_category: lead.business_category,
    website_status: lead.website_status,
    google_business_url: lead.google_business_url,
    instagram_url: lead.instagram_url,
    facebook_url: lead.facebook_url,
    google_rating: lead.google_rating,
    google_review_count: lead.google_review_count,
    public_email: lead.public_email,
    public_phone: lead.public_phone,
    business_services: lead.business_services,
  });
}
