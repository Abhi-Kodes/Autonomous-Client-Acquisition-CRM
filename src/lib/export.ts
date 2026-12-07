import ExcelJS from "exceljs";
import type { Lead } from "./types";

function escapeCsvCell(val: unknown): string {
  const s = val === null || val === undefined ? "" : String(val);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

const EXPORT_COLUMNS: Array<{ header: string; key: string; get: (l: Lead) => string | number }> = [
  { header: "Business Name", key: "business_name", get: (l) => l.business_name },
  { header: "Category", key: "business_category", get: (l) => l.business_category },
  { header: "Owner Name", key: "owner_name", get: (l) => l.owner_name || "" },
  { header: "City", key: "city", get: (l) => l.city || "" },
  { header: "State", key: "state", get: (l) => l.state || "" },
  { header: "Country", key: "country", get: (l) => l.country || "" },
  { header: "Public Phone", key: "public_phone", get: (l) => l.public_phone || "" },
  { header: "Public Email", key: "public_email", get: (l) => l.public_email || "" },
  { header: "Website Status", key: "website_status", get: (l) => l.website_status },
  { header: "Official Website URL", key: "official_website_url", get: (l) => l.official_website_url || "" },
  { header: "Google Business Profile", key: "google_business_url", get: (l) => l.google_business_url || "" },
  { header: "Instagram", key: "instagram_url", get: (l) => l.instagram_url || "" },
  { header: "Facebook", key: "facebook_url", get: (l) => l.facebook_url || "" },
  { header: "Lead Score", key: "lead_score", get: (l) => l.lead_score },
  { header: "Priority Tier", key: "priority_tier", get: (l) => l.priority_tier },
  { header: "Outreach Status", key: "outreach_status", get: (l) => l.outreach_status },
  { header: "Hot Lead", key: "is_hot", get: (l) => (l.is_hot ? "YES" : "NO") },
  { header: "Services", key: "business_services", get: (l) => l.business_services.join("; ") },
  { header: "Website Need Reason", key: "website_need_reason", get: (l) => l.website_need_reason || "" },
  { header: "Recommended Features", key: "recommended_features", get: (l) => l.recommended_features.join("; ") },
  { header: "Source URLs", key: "source_urls", get: (l) => l.source_urls.join("; ") },
  { header: "Research Date", key: "researched_at", get: (l) => l.researched_at || "" },
];

export function leadsToCsvBuffer(leads: Lead[]): Buffer {
  const headerLine = EXPORT_COLUMNS.map((c) => escapeCsvCell(c.header)).join(",");
  const dataLines = leads.map((lead) =>
    EXPORT_COLUMNS.map((c) => escapeCsvCell(c.get(lead))).join(",")
  );
  return Buffer.from([headerLine, ...dataLines].join("\r\n"), "utf8");
}

export async function leadsToExcelBuffer(leads: Lead[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Independent Website Developer";
  wb.created = new Date();

  const sheet = wb.addWorksheet("Leads");
  sheet.columns = EXPORT_COLUMNS.map((c) => ({
    header: c.header,
    key: c.key,
    width: Math.max(16, Math.min(42, c.header.length + 8)),
  }));

  sheet.getRow(1).font = { bold: true };

  for (const lead of leads) {
    const rowData: Record<string, string | number> = {};
    for (const c of EXPORT_COLUMNS) {
      rowData[c.key] = c.get(lead);
    }
    sheet.addRow(rowData);
  }

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}
