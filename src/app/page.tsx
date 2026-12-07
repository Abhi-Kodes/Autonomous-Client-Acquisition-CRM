"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Activity,
  Bell,
  Download,
  FileSpreadsheet,
  Flame,
  LogOut,
  Mail,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
} from "lucide-react";
import { AddLeadModal } from "@/components/AddLeadModal";
import { AuthGate } from "@/components/AuthGate";
import { LeadDrawer } from "@/components/LeadDrawer";
import { OutreachEmailRow, OutreachQueueView } from "@/components/OutreachQueueView";
import { SettingsAndHealthView } from "@/components/SettingsAndHealthView";
import {
  DEFAULT_TARGET_CATEGORIES,
  type CampaignConfig,
  type DailyReport,
  type IntegrationItemStatus,
  type Lead,
  type NotificationItem,
  type SuppressionEntry,
} from "@/lib/types";

type SectionTab =
  | "all"
  | "high_priority"
  | "no_website"
  | "outdated_website"
  | "emails_sent"
  | "interested"
  | "not_interested"
  | "follow_up"
  | "daily_reports"
  | "settings";

const TABS: Array<{ id: SectionTab; label: string }> = [
  { id: "all", label: "All Leads" },
  { id: "high_priority", label: "High Priority Leads" },
  { id: "no_website", label: "No Website Businesses" },
  { id: "outdated_website", label: "Outdated Website Businesses" },
  { id: "emails_sent", label: "Emails Sent & Queue" },
  { id: "interested", label: "Interested Clients" },
  { id: "not_interested", label: "Not Interested" },
  { id: "follow_up", label: "Follow-up Required" },
  { id: "daily_reports", label: "Daily Reports" },
  { id: "settings", label: "Settings & APIs" },
];

interface Metrics {
  totalLeads: number;
  noWebsiteBusinesses: number;
  outdatedWebsiteBusinesses: number;
  highPriorityLeads: number;
  emailsSent: number;
  emailsDelivered: number;
  pendingApprovalEmails: number;
  interestedProspects: number;
  positiveReplyRate: number;
  meetingsRequested: number;
  clientsConverted: number;
}

export default function DashboardPage() {
  const [authState, setAuthState] = useState<{
    checked: boolean;
    authenticated: boolean;
    hasUsers: boolean;
  }>({ checked: false, authenticated: false, hasUsers: true });

  const [tab, setTab] = useState<SectionTab>("all");
  const [leads, setLeads] = useState<Lead[]>([]);
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [outreachEmails, setOutreachEmails] = useState<OutreachEmailRow[]>([]);
  const [reports, setReports] = useState<DailyReport[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [campaigns, setCampaigns] = useState<CampaignConfig[]>([]);
  const [suppression, setSuppression] = useState<SuppressionEntry[]>([]);
  const [systemStatus, setSystemStatus] = useState<{
    database: { type: string; connected: boolean };
    outreachMode: "approval" | "autonomous";
    dailyEmailLimit: number;
    emailsSentToday: number;
    schedules: { cronMorning: string; cronAfternoon: string; cronEvening: string; cronTz: string };
    integrations: IntegrationItemStatus[];
  } | null>(null);

  const [filters, setFilters] = useState({
    search: "",
    country: "",
    city: "",
    category: "",
    minScore: "",
    websiteStatus: "",
    outreachStatus: "",
  });

  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showNotifMenu, setShowNotifMenu] = useState(false);
  const [runningPhase, setRunningPhase] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ text: string; warnings?: string[] } | null>(null);

  const checkAuth = useCallback(async () => {
    const res = await fetch("/api/auth/session");
    const data = await res.json();
    setAuthState({
      checked: true,
      authenticated: Boolean(data.authenticated),
      hasUsers: Boolean(data.hasUsers),
    });
  }, []);

  const buildFilterQuery = useCallback(() => {
    const sp = new URLSearchParams();
    if (!["emails_sent", "daily_reports", "settings"].includes(tab) && tab !== "all") {
      sp.set("section", tab);
    }
    if (filters.search) sp.set("search", filters.search);
    if (filters.country) sp.set("country", filters.country);
    if (filters.city) sp.set("city", filters.city);
    if (filters.category) sp.set("category", filters.category);
    if (filters.minScore) sp.set("minScore", filters.minScore);
    if (filters.websiteStatus) sp.set("websiteStatus", filters.websiteStatus);
    if (filters.outreachStatus) sp.set("outreachStatus", filters.outreachStatus);
    return sp.toString();
  }, [tab, filters]);

  const loadAllData = useCallback(async () => {
    if (!authState.authenticated) return;
    const qs = buildFilterQuery();

    const [leadsRes, emailsRes, reportsRes, notifRes, statusRes, campRes, supRes] =
      await Promise.all([
        fetch(`/api/leads?${qs}`),
        fetch("/api/outreach"),
        fetch("/api/reports"),
        fetch("/api/notifications"),
        fetch("/api/system/status"),
        fetch("/api/campaigns"),
        fetch("/api/suppression"),
      ]);

    if (leadsRes.ok) {
      const d = await leadsRes.json();
      setLeads(d.leads || []);
      setMetrics(d.metrics || null);
    }
    if (emailsRes.ok) {
      const d = await emailsRes.json();
      setOutreachEmails(d.emails || []);
    }
    if (reportsRes.ok) {
      const d = await reportsRes.json();
      setReports(d.reports || []);
    }
    if (notifRes.ok) {
      const d = await notifRes.json();
      setNotifications(d.notifications || []);
    }
    if (statusRes.ok) {
      setSystemStatus(await statusRes.json());
    }
    if (campRes.ok) {
      const d = await campRes.json();
      setCampaigns(d.campaigns || []);
    }
    if (supRes.ok) {
      const d = await supRes.json();
      setSuppression(d.entries || []);
    }
  }, [authState.authenticated, buildFilterQuery]);

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  useEffect(() => {
    loadAllData();
  }, [loadAllData]);

  async function runPhase(phase: "morning" | "afternoon" | "evening") {
    setRunningPhase(phase);
    setBanner(null);
    try {
      const res = await fetch("/api/jobs/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phase }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Job failed");
      const r = data.result;
      if (phase === "morning") {
        setBanner({
          text: `Morning Discovery finished: ${r.discoveredCount} new leads saved (${r.noWebsiteCount} no-website, ${r.outdatedCount} outdated, ${r.duplicatesSkipped} duplicates skipped).`,
          warnings: r.warnings,
        });
      } else if (phase === "afternoon") {
        setBanner({
          text: `Afternoon Outreach (${r.mode} mode): ${r.draftsCreated} drafts created, ${r.emailsSent} sent, ${r.emailsFailed} failed.`,
          warnings: r.errors,
        });
      } else {
        setBanner({
          text: `Evening Monitoring & Report: ${r.repliesProcessed} replies processed, ${r.hotLeadsDetected} HOT leads flagged.`,
          warnings: r.warnings,
        });
      }
      await loadAllData();
    } catch (err) {
      setBanner({
        text: err instanceof Error ? err.message : "Pipeline failed",
      });
    } finally {
      setRunningPhase(null);
    }
  }

  async function markAllNotifsRead() {
    await fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    loadAllData();
  }

  async function logout() {
    await fetch("/api/auth/session", { method: "DELETE" });
    setAuthState({ checked: true, authenticated: false, hasUsers: true });
  }

  if (!authState.checked) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center text-slate-400 text-sm">
        Initializing Client Acquisition CRM...
      </div>
    );
  }

  if (!authState.authenticated) {
    return (
      <AuthGate
        hasUsers={authState.hasUsers}
        onAuthenticated={() => checkAuth()}
      />
    );
  }

  const unreadCount = notifications.filter((n) => !n.is_read).length;
  const exportQs = buildFilterQuery();

  const kpiCards = [
    { label: "Total Leads", value: metrics?.totalLeads ?? 0, accent: "text-white" },
    { label: "No Website", value: metrics?.noWebsiteBusinesses ?? 0, accent: "text-cyan-400" },
    { label: "High Priority", value: metrics?.highPriorityLeads ?? 0, accent: "text-indigo-400" },
    { label: "Emails Sent", value: metrics?.emailsSent ?? 0, accent: "text-slate-200" },
    { label: "Delivered", value: metrics?.emailsDelivered ?? 0, accent: "text-emerald-400" },
    { label: "Interested (HOT)", value: metrics?.interestedProspects ?? 0, accent: "text-amber-400" },
    { label: "Positive Reply %", value: `${metrics?.positiveReplyRate ?? 0}%`, accent: "text-amber-300" },
    { label: "Meetings Req.", value: metrics?.meetingsRequested ?? 0, accent: "text-pink-400" },
    { label: "Converted", value: metrics?.clientsConverted ?? 0, accent: "text-emerald-300" },
  ];

  const isLeadsTab = !["emails_sent", "daily_reports", "settings"].includes(tab);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 bg-slate-950/90 backdrop-blur-md border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-indigo-600/20 border border-indigo-500/40 flex items-center justify-center text-indigo-400">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-sm sm:text-base font-bold text-white leading-tight">
                Autonomous Client Acquisition CRM
              </h1>
              <p className="text-[11px] text-slate-400">
                Service Provider: Independent Website Developer • Mode:{" "}
                <span className="text-indigo-300 font-medium">
                  {systemStatus?.outreachMode === "autonomous" ? "Autonomous" : "Human Approval"}
                </span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => runPhase("morning")}
              disabled={runningPhase !== null}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-xs text-slate-200 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 text-cyan-400" />
              {runningPhase === "morning" ? "Discovering..." : "Morning Discovery"}
            </button>
            <button
              onClick={() => runPhase("afternoon")}
              disabled={runningPhase !== null}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-xs text-slate-200 cursor-pointer"
            >
              <Mail className="w-3.5 h-3.5 text-indigo-400" />
              {runningPhase === "afternoon" ? "Drafting..." : "Afternoon Outreach"}
            </button>
            <button
              onClick={() => runPhase("evening")}
              disabled={runningPhase !== null}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-xs text-slate-200 cursor-pointer"
            >
              <Activity className="w-3.5 h-3.5 text-amber-400" />
              {runningPhase === "evening" ? "Checking..." : "Evening Replies"}
            </button>

            <button
              onClick={() => setShowAddModal(true)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add Lead
            </button>

            {/* Notification Bell */}
            <div className="relative">
              <button
                onClick={() => setShowNotifMenu((s) => !s)}
                className="relative p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 h-4 min-w-4 px-1 rounded-full bg-amber-500 text-slate-950 text-[10px] font-bold flex items-center justify-center">
                    {unreadCount}
                  </span>
                )}
              </button>
              {showNotifMenu && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl p-3 z-40 space-y-2">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                    <span className="text-xs font-semibold text-white">Notifications</span>
                    <button
                      onClick={markAllNotifsRead}
                      className="text-[11px] text-indigo-400 hover:underline cursor-pointer"
                    >
                      Mark all read
                    </button>
                  </div>
                  <div className="max-h-80 overflow-y-auto space-y-2">
                    {notifications.length === 0 && (
                      <p className="text-xs text-slate-500 py-4 text-center">
                        No notifications yet.
                      </p>
                    )}
                    {notifications.map((n) => (
                      <div
                        key={n.id}
                        onClick={() => {
                          if (n.lead_id) setSelectedLeadId(n.lead_id);
                          setShowNotifMenu(false);
                        }}
                        className={`p-2.5 rounded-lg border text-xs cursor-pointer ${
                          n.is_read
                            ? "bg-slate-950/60 border-slate-800 text-slate-400"
                            : "bg-amber-500/10 border-amber-500/30 text-slate-100"
                        }`}
                      >
                        <p className="font-semibold">{n.title}</p>
                        <p className="text-[11px] opacity-80 line-clamp-3 mt-0.5 whitespace-pre-line">
                          {n.message}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <button
              onClick={logout}
              title="Sign Out"
              className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Status Banner */}
        {banner && (
          <div className="rounded-xl bg-indigo-500/10 border border-indigo-500/30 p-4 text-xs space-y-1.5">
            <p className="text-indigo-200 font-medium">{banner.text}</p>
            {banner.warnings && banner.warnings.length > 0 && (
              <ul className="list-disc pl-4 text-amber-300/90 space-y-0.5">
                {banner.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* KPI Grid */}
        <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-9 gap-3">
          {kpiCards.map((k) => (
            <div
              key={k.label}
              className="bg-slate-900 border border-slate-800 rounded-xl p-3.5"
            >
              <p className="text-[11px] text-slate-400 truncate">{k.label}</p>
              <p className={`text-xl font-bold mt-1 ${k.accent}`}>{k.value}</p>
            </div>
          ))}
        </section>

        {/* Section Tabs */}
        <nav className="flex flex-wrap gap-1.5 border-b border-slate-800 pb-3">
          {TABS.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer inline-flex items-center gap-1.5 ${
                  active
                    ? "bg-indigo-600 text-white"
                    : "bg-slate-900 text-slate-400 hover:text-white hover:bg-slate-800"
                }`}
              >
                {t.id === "settings" && <Settings className="w-3.5 h-3.5" />}
                {t.label}
                {t.id === "emails_sent" && (metrics?.pendingApprovalEmails ?? 0) > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full bg-amber-500 text-slate-950 text-[10px] font-bold">
                    {metrics?.pendingApprovalEmails}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Leads Table Views */}
        {isLeadsTab && (
          <section className="space-y-4">
            {/* Filters & Export Bar */}
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-wrap gap-2.5 items-center">
              <div className="relative flex-1 min-w-48">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-2.5" />
                <input
                  value={filters.search}
                  onChange={(e) => setFilters({ ...filters, search: e.target.value })}
                  placeholder="Search business, city, email..."
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 pl-8 pr-3 py-1.5 text-xs text-white"
                />
              </div>
              <input
                value={filters.country}
                onChange={(e) => setFilters({ ...filters, country: e.target.value })}
                placeholder="Country"
                className="w-28 rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-white"
              />
              <input
                value={filters.city}
                onChange={(e) => setFilters({ ...filters, city: e.target.value })}
                placeholder="City"
                className="w-28 rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-white"
              />
              <select
                value={filters.category}
                onChange={(e) => setFilters({ ...filters, category: e.target.value })}
                className="w-40 rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-white"
              >
                <option value="">All Categories</option>
                {DEFAULT_TARGET_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <select
                value={filters.minScore}
                onChange={(e) => setFilters({ ...filters, minScore: e.target.value })}
                className="w-32 rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-white"
              >
                <option value="">Any Score</option>
                <option value="80">80+ (High)</option>
                <option value="60">60+ (Medium+)</option>
                <option value="40">40+ (Low+)</option>
              </select>
              <select
                value={filters.websiteStatus}
                onChange={(e) =>
                  setFilters({ ...filters, websiteStatus: e.target.value })
                }
                className="w-36 rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-white"
              >
                <option value="">Any Website Status</option>
                <option value="no_website">No Website</option>
                <option value="social_only">Social Only</option>
                <option value="outdated">Outdated Website</option>
                <option value="needs_verification">Needs Verification</option>
                <option value="active_modern">Active Modern</option>
              </select>

              <div className="flex items-center gap-1.5 ml-auto">
                <button
                  onClick={() => loadAllData()}
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                  title="Refresh"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
                <a
                  href={`/api/export?format=csv&${exportQs}`}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200"
                >
                  <Download className="w-3.5 h-3.5" /> CSV
                </a>
                <a
                  href={`/api/export?format=xlsx&${exportQs}`}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600/20 border border-emerald-500/30 hover:bg-emerald-600/30 text-xs text-emerald-300"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" /> Excel
                </a>
              </div>
            </div>

            {/* Leads Table */}
            <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-950/70 text-slate-400 border-b border-slate-800">
                    <tr>
                      <th className="px-4 py-3 font-medium">Business</th>
                      <th className="px-4 py-3 font-medium">Location</th>
                      <th className="px-4 py-3 font-medium">Public Contact</th>
                      <th className="px-4 py-3 font-medium">Website Status</th>
                      <th className="px-4 py-3 font-medium">Score</th>
                      <th className="px-4 py-3 font-medium">Outreach</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {leads.length === 0 && (
                      <tr>
                        <td
                          colSpan={6}
                          className="px-4 py-12 text-center text-slate-400"
                        >
                          No leads match this view yet. Run{" "}
                          <span className="text-indigo-300">Morning Discovery</span> or
                          click <span className="text-indigo-300">Add Lead</span> to
                          verify and score real business prospects.
                        </td>
                      </tr>
                    )}
                    {leads.map((lead) => (
                      <tr
                        key={lead.id}
                        onClick={() => setSelectedLeadId(lead.id)}
                        className="hover:bg-slate-800/50 cursor-pointer transition"
                      >
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-1.5 font-semibold text-white">
                            {lead.is_hot && (
                              <Flame className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                            )}
                            <span>{lead.business_name}</span>
                          </div>
                          <p className="text-[11px] text-slate-400">
                            {lead.business_category}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-slate-300">
                          {[lead.city, lead.country].filter(Boolean).join(", ") || "—"}
                        </td>
                        <td className="px-4 py-3">
                          <p className="text-slate-200">{lead.public_email || "No email"}</p>
                          <p className="text-[11px] text-slate-400">
                            {lead.public_phone || "No phone"}
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-medium ${
                              lead.website_status === "no_website" ||
                              lead.website_status === "social_only"
                                ? "bg-cyan-500/15 text-cyan-300"
                                : lead.website_status === "outdated"
                                ? "bg-amber-500/15 text-amber-300"
                                : lead.website_status === "active_modern"
                                ? "bg-emerald-500/15 text-emerald-300"
                                : "bg-slate-800 text-slate-300"
                            }`}
                          >
                            {lead.website_status}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`font-bold ${
                              lead.lead_score >= 80
                                ? "text-emerald-400"
                                : lead.lead_score >= 60
                                ? "text-indigo-400"
                                : "text-slate-400"
                            }`}
                          >
                            {lead.lead_score}
                          </span>
                          <span className="text-slate-500">/100</span>
                        </td>
                        <td className="px-4 py-3">
                          <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-200 text-[11px]">
                            {lead.outreach_status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        )}

        {/* Emails Sent & Approval Queue */}
        {tab === "emails_sent" && (
          <OutreachQueueView
            emails={outreachEmails}
            onRefresh={loadAllData}
            onSelectLead={(id) => setSelectedLeadId(id)}
          />
        )}

        {/* Daily Reports */}
        {tab === "daily_reports" && (
          <section className="space-y-4">
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-white">
                  Daily Autonomous Performance Reports
                </h2>
                <p className="text-xs text-slate-400">
                  Generated every evening after reply monitoring and hot-lead classification.
                </p>
              </div>
              <button
                onClick={() => runPhase("evening")}
                className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white cursor-pointer"
              >
                Generate Today&apos;s Report Now
              </button>
            </div>
            {reports.length === 0 ? (
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-10 text-center text-sm text-slate-400">
                No daily reports generated yet.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {reports.map((rep) => (
                  <div
                    key={rep.id}
                    className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3"
                  >
                    <div className="flex justify-between items-center">
                      <h3 className="text-sm font-bold text-white">{rep.report_date}</h3>
                      <span className="text-xs text-amber-300 font-semibold">
                        {rep.hot_leads_detected} Hot Leads
                      </span>
                    </div>
                    <pre className="text-xs text-slate-300 whitespace-pre-wrap font-sans bg-slate-950 p-3 rounded-lg border border-slate-800">
                      {rep.summary_markdown}
                    </pre>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Settings, Campaigns & API Readiness */}
        {tab === "settings" && (
          <SettingsAndHealthView
            systemStatus={systemStatus}
            campaigns={campaigns}
            suppression={suppression}
            onRefresh={loadAllData}
          />
        )}
      </main>

      <LeadDrawer
        leadId={selectedLeadId}
        onClose={() => setSelectedLeadId(null)}
        onUpdated={loadAllData}
      />

      <AddLeadModal
        open={showAddModal}
        onClose={() => setShowAddModal(false)}
        onCreated={loadAllData}
      />
    </div>
  );
}
