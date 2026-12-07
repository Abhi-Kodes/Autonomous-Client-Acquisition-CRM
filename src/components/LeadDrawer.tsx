"use client";

import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  Flame,
  Globe,
  Mail,
  Phone,
  Send,
  ShieldAlert,
  X,
} from "lucide-react";
import type { EmailConversation, Lead, OutreachEmail } from "@/lib/types";

interface LeadDrawerProps {
  leadId: string | null;
  onClose: () => void;
  onUpdated: () => void;
}

export function LeadDrawer({ leadId, onClose, onUpdated }: LeadDrawerProps) {
  const [lead, setLead] = useState<Lead | null>(null);
  const [emails, setEmails] = useState<OutreachEmail[]>([]);
  const [conversations, setConversations] = useState<EmailConversation[]>([]);
  const [loading, setLoading] = useState(false);
  const [actionMsg, setActionMsg] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editPhone, setEditPhone] = useState("");

  async function loadDetail(id: string) {
    setLoading(true);
    try {
      const res = await fetch(`/api/leads/${id}`);
      const data = await res.json();
      if (res.ok && data.lead) {
        setLead(data.lead);
        setEmails(data.outreachEmails || []);
        setConversations(data.conversations || []);
        setEditEmail(data.lead.public_email || "");
        setEditPhone(data.lead.public_phone || "");
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (leadId) {
      setActionMsg("");
      loadDetail(leadId);
    } else {
      setLead(null);
    }
  }, [leadId]);

  if (!leadId) return null;

  async function updateStatus(outreach_status: string) {
    if (!lead) return;
    setActionMsg("");
    const res = await fetch(`/api/leads/${lead.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ outreach_status }),
    });
    if (res.ok) {
      setActionMsg(`Status updated to ${outreach_status}`);
      await loadDetail(lead.id);
      onUpdated();
    }
  }

  async function saveContacts() {
    if (!lead) return;
    setActionMsg("");
    const res = await fetch(`/api/leads/${lead.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        public_email: editEmail.trim() || null,
        public_phone: editPhone.trim() || null,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setActionMsg(data.error || "Failed to save contacts");
    } else {
      setActionMsg("Contact details saved & lead re-scored");
      await loadDetail(lead.id);
      onUpdated();
    }
  }

  async function generateDraft() {
    if (!lead) return;
    setActionMsg("");
    const res = await fetch(`/api/leads/${lead.id}/draft`, { method: "POST" });
    const data = await res.json();
    if (!res.ok) {
      setActionMsg(data.error || "Could not create draft");
    } else {
      setActionMsg("Personalized outreach draft created in Approval Queue");
      await loadDetail(lead.id);
      onUpdated();
    }
  }

  const breakdownRows = lead?.score_breakdown
    ? [
        ["No Official Website", lead.score_breakdown.no_official_website, 30],
        ["Active Business Presence", lead.score_breakdown.active_business_presence, 15],
        ["Portfolio Need", lead.score_breakdown.portfolio_need, 15],
        ["Public Contact Info", lead.score_breakdown.public_contact_info, 10],
        ["Business Growth Signals", lead.score_breakdown.growth_signals, 10],
        ["Commercial Potential", lead.score_breakdown.commercial_potential, 10],
        ["Active Customer Acquisition", lead.score_breakdown.customer_acquisition, 10],
      ]
    : [];

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex justify-end">
      <div className="w-full max-w-2xl bg-slate-900 border-l border-slate-800 h-full overflow-y-auto p-6 space-y-6">
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-xl font-bold text-white">
                {lead?.business_name || "Loading lead..."}
              </h2>
              {lead?.is_hot && (
                <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40">
                  <Flame className="w-3.5 h-3.5" /> HOT LEAD
                </span>
              )}
            </div>
            {lead && (
              <p className="text-sm text-slate-400 mt-1">
                {lead.business_category} •{" "}
                {[lead.city, lead.state, lead.country].filter(Boolean).join(", ") || "Location N/A"}
              </p>
            )}
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {loading && !lead && <p className="text-sm text-slate-400">Loading details...</p>}

        {lead && (
          <>
            {actionMsg && (
              <div className="rounded-lg bg-indigo-500/15 border border-indigo-500/30 px-3.5 py-2.5 text-xs text-indigo-200">
                {actionMsg}
              </div>
            )}

            {/* Quick Actions */}
            <div className="flex flex-wrap gap-2">
              <button
                onClick={generateDraft}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-medium text-white cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" /> Generate AI Email Draft
              </button>
              <button
                onClick={() => updateStatus("converted")}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600/20 border border-emerald-500/40 hover:bg-emerald-600/30 text-xs font-medium text-emerald-300 cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" /> Mark Converted
              </button>
              <button
                onClick={() => updateStatus("follow_up_required")}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer"
              >
                Follow-up Required
              </button>
              <button
                onClick={() => updateStatus("not_interested")}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/15 border border-rose-500/30 hover:bg-rose-500/25 text-xs text-rose-300 cursor-pointer"
              >
                <ShieldAlert className="w-3.5 h-3.5" /> Not Interested
              </button>
            </div>

            {/* Contact & Social Verification */}
            <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Verified Contact & Online Presence
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                <div>
                  <label className="text-xs text-slate-400 flex items-center gap-1 mb-1">
                    <Mail className="w-3.5 h-3.5" /> Public Business Email
                  </label>
                  <input
                    value={editEmail}
                    onChange={(e) => setEditEmail(e.target.value)}
                    placeholder="No verified public email"
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-400 flex items-center gap-1 mb-1">
                    <Phone className="w-3.5 h-3.5" /> Public Business Phone
                  </label>
                  <input
                    value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                    placeholder="No verified phone"
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs text-white"
                  />
                </div>
              </div>
              <div className="flex items-center justify-between pt-1">
                <span className="text-xs text-slate-400">
                  Owner: {lead.owner_name || "Not publicly listed"} • Address:{" "}
                  {lead.address || "N/A"}
                </span>
                <button
                  onClick={saveContacts}
                  className="text-xs px-3 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-indigo-300 cursor-pointer"
                >
                  Save & Re-score
                </button>
              </div>
              <div className="flex flex-wrap gap-3 pt-2 text-xs">
                {lead.google_business_url && (
                  <a
                    href={lead.google_business_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-indigo-400 hover:underline"
                  >
                    Google Business Profile <ExternalLink className="w-3 h-3" />
                  </a>
                )}
                {lead.official_website_url && (
                  <a
                    href={lead.official_website_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-cyan-400 hover:underline"
                  >
                    <Globe className="w-3 h-3" /> {lead.official_website_url}
                  </a>
                )}
                {lead.instagram_url && (
                  <a
                    href={lead.instagram_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-pink-400 hover:underline"
                  >
                    Instagram <ExternalLink className="w-3 h-3" />
                  </a>
                )}
                {lead.facebook_url && (
                  <a
                    href={lead.facebook_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-blue-400 hover:underline"
                  >
                    Facebook <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            </div>

            {/* Website Verification Audit */}
            <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Website Verification Check
                </h3>
                <span className="text-xs font-semibold px-2 py-0.5 rounded bg-slate-800 text-slate-200">
                  {lead.website_status} ({lead.website_verification?.verificationMethod || "n/a"})
                </span>
              </div>
              {lead.website_verification && (
                <div className="text-xs text-slate-300 space-y-1">
                  <p>
                    SSL: {lead.website_verification.hasSsl ? "Yes" : "No"} • Mobile Viewport:{" "}
                    {lead.website_verification.hasViewportMeta === null
                      ? "N/A"
                      : lead.website_verification.hasViewportMeta
                      ? "Yes"
                      : "Missing"}{" "}
                    • HTTP: {lead.website_verification.httpStatus ?? "N/A"}
                  </p>
                  {lead.website_verification.issues.length > 0 && (
                    <ul className="list-disc pl-4 text-amber-300/90 space-y-0.5">
                      {lead.website_verification.issues.map((iss, i) => (
                        <li key={i}>{iss}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>

            {/* AI Research & Recommended Features */}
            <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-2.5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Business Research & Website Opportunity
              </h3>
              <p className="text-sm text-slate-200 leading-relaxed">
                {lead.website_need_reason || "No research summary recorded yet."}
              </p>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {lead.recommended_features.map((f, i) => (
                  <span
                    key={i}
                    className="text-xs px-2.5 py-1 rounded-full bg-indigo-500/15 border border-indigo-500/30 text-indigo-300"
                  >
                    {f}
                  </span>
                ))}
              </div>
              <p className="text-[11px] text-slate-500 pt-1">
                Researched: {lead.researched_at ? new Date(lead.researched_at).toLocaleString() : "N/A"} •
                Sources: {lead.source_urls.length} verified URLs
              </p>
            </div>

            {/* 0-100 Score Breakdown */}
            {lead.score_breakdown && (
              <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Lead Score Breakdown
                  </h3>
                  <span className="text-lg font-bold text-indigo-400">
                    {lead.lead_score}/100 ({lead.priority_tier})
                  </span>
                </div>
                <div className="space-y-2">
                  {breakdownRows.map(([label, val, max]) => (
                    <div key={String(label)} className="text-xs">
                      <div className="flex justify-between text-slate-300 mb-0.5">
                        <span>{label}</span>
                        <span>
                          {val}/{max}
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-indigo-500 rounded-full"
                          style={{ width: `${(Number(val) / Number(max)) * 100}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
                <p className="text-[11px] text-slate-500">{lead.score_breakdown.caveat}</p>
              </div>
            )}

            {/* Hot Lead Summary & Suggested Reply */}
            {(lead.ai_summary || lead.suggested_reply) && (
              <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-4 space-y-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-amber-300">
                  Reply Intelligence & Human-Review Suggested Reply
                </h3>
                {lead.ai_summary && (
                  <p className="text-sm text-slate-100">{lead.ai_summary}</p>
                )}
                {lead.requested_features.length > 0 && (
                  <p className="text-xs text-amber-200">
                    Requested Features: {lead.requested_features.join(", ")}
                  </p>
                )}
                {lead.suggested_reply && (
                  <div className="bg-slate-950/80 border border-slate-800 rounded-lg p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] text-slate-400">
                        Suggested Reply (never sent without your approval)
                      </span>
                      <button
                        onClick={() => navigator.clipboard.writeText(lead.suggested_reply || "")}
                        className="inline-flex items-center gap-1 text-xs text-indigo-400 hover:text-indigo-300 cursor-pointer"
                      >
                        <Copy className="w-3 h-3" /> Copy
                      </button>
                    </div>
                    <pre className="text-xs text-slate-200 whitespace-pre-wrap font-sans">
                      {lead.suggested_reply}
                    </pre>
                  </div>
                )}
              </div>
            )}

            {/* Email Conversation History */}
            <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Email Conversation & Outreach History ({conversations.length} messages, {emails.length} drafts/sends)
              </h3>
              {conversations.length === 0 && emails.length === 0 && (
                <p className="text-xs text-slate-500">No outreach messages yet.</p>
              )}
              <div className="space-y-2.5">
                {conversations.map((msg) => (
                  <div
                    key={msg.id}
                    className={`rounded-lg p-3 text-xs border ${
                      msg.direction === "inbound"
                        ? "bg-emerald-500/10 border-emerald-500/30"
                        : "bg-slate-900 border-slate-800"
                    }`}
                  >
                    <div className="flex justify-between text-slate-400 mb-1">
                      <span className="font-semibold text-slate-200">
                        {msg.direction === "inbound" ? `Reply from ${msg.from_email}` : `Sent to ${msg.to_email}`}
                      </span>
                      <span>{new Date(msg.received_at).toLocaleString()}</span>
                    </div>
                    <p className="font-medium text-slate-300 mb-1">{msg.subject}</p>
                    <p className="text-slate-300 whitespace-pre-wrap">{msg.body_text}</p>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
