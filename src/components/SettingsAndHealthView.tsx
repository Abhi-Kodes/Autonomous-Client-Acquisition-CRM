"use client";

import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  ExternalLink,
  KeyRound,
  Plus,
  Save,
  Trash2,
} from "lucide-react";
import type { CampaignConfig, IntegrationItemStatus, SuppressionEntry } from "@/lib/types";

interface IntegrationFieldItem {
  key: string;
  label: string;
  group: "ai" | "discovery" | "gmail" | "smtp" | "alerts";
  isSecret: boolean;
  placeholder?: string;
  configured: boolean;
  value: string;
  maskedPreview: string;
}

const GROUP_LABELS: Array<{ id: IntegrationFieldItem["group"]; title: string; subtitle: string }> = [
  {
    id: "ai",
    title: "AI Engine (Gemini)",
    subtitle: "Powers business research synthesis, personalized email drafting, and 8-class reply analysis.",
  },
  {
    id: "discovery",
    title: "Lead Discovery & Website Verification",
    subtitle: "Google Places API (New) + Google Custom Search JSON API (OpenStreetMap Overpass works free without a key).",
  },
  {
    id: "gmail",
    title: "Email Delivery — Gmail OAuth2 (Recommended)",
    subtitle: "Enter Client ID, Client Secret, and Sender Email, save, then click 'Connect Gmail OAuth2' above.",
  },
  {
    id: "smtp",
    title: "Email Delivery — SMTP & IMAP Fallback",
    subtitle: "Use any SMTP/IMAP mailbox (e.g. Google Workspace App Password, Zoho, or custom domain) instead of Gmail OAuth2.",
  },
  {
    id: "alerts",
    title: "Hot Lead Alerts & Daily Summary",
    subtitle: "Configure alert email and optional Telegram Bot notifications.",
  },
];

interface SettingsAndHealthViewProps {
  systemStatus: {
    database: { type: string; connected: boolean };
    outreachMode: "approval" | "autonomous";
    dailyEmailLimit: number;
    emailsSentToday: number;
    schedules: {
      cronMorning: string;
      cronAfternoon: string;
      cronEvening: string;
      cronTz: string;
    };
    integrations: IntegrationItemStatus[];
  } | null;
  campaigns: CampaignConfig[];
  suppression: SuppressionEntry[];
  onRefresh: () => void;
}

export function SettingsAndHealthView({
  systemStatus,
  campaigns,
  suppression,
  onRefresh,
}: SettingsAndHealthViewProps) {
  const [outreachMode, setOutreachMode] = useState<"approval" | "autonomous">(
    systemStatus?.outreachMode || "approval"
  );
  const [dailyLimit, setDailyLimit] = useState(systemStatus?.dailyEmailLimit || 20);
  const [saveMsg, setSaveMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [newSuppressEmail, setNewSuppressEmail] = useState("");
  const [integrationFields, setIntegrationFields] = useState<IntegrationFieldItem[]>([]);
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const [clearKeys, setClearKeys] = useState<Record<string, boolean>>({});
  const [savingApis, setSavingApis] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/system/integrations")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data?.fields) return;
        const fields = data.fields as IntegrationFieldItem[];
        setIntegrationFields(fields);
        const initial: Record<string, string> = {};
        for (const f of fields) {
          initial[f.key] = f.isSecret ? "" : f.value;
        }
        setFormValues(initial);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  async function saveApiKeys(e: React.FormEvent) {
    e.preventDefault();
    setSaveMsg("");
    setErrorMsg("");
    setSavingApis(true);
    try {
      const keysToClear = Object.entries(clearKeys)
        .filter(([, checked]) => checked)
        .map(([k]) => k);

      const res = await fetch("/api/system/integrations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          values: formValues,
          clearKeys: keysToClear,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to save API keys");
      }
      if (data.fields) {
        const fields = data.fields as IntegrationFieldItem[];
        setIntegrationFields(fields);
        const refreshed: Record<string, string> = {};
        for (const f of fields) {
          refreshed[f.key] = f.isSecret ? "" : f.value;
        }
        setFormValues(refreshed);
      }
      setClearKeys({});
      setSaveMsg(
        `API configuration saved (${data.updatedKeys?.length || 0} updated${
          data.syncedEnvFile ? ", synced to .env" : ""
        }).`
      );
      onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to save API keys");
    } finally {
      setSavingApis(false);
    }
  }

  const activeCampaign = campaigns[0];
  const [categoriesText, setCategoriesText] = useState(
    activeCampaign ? activeCampaign.categories.join("\n") : ""
  );
  const [locationsText, setLocationsText] = useState(
    activeCampaign
      ? activeCampaign.locations
          .map((l) => [l.city, l.state, l.country].filter(Boolean).join(", "))
          .join("\n")
      : ""
  );

  async function saveSettings() {
    setSaveMsg("");
    const res = await fetch("/api/system/status", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        outreachMode,
        dailyEmailLimit: Number(dailyLimit),
      }),
    });
    if (res.ok) {
      setSaveMsg("Outreach settings saved.");
      onRefresh();
    }
  }

  async function saveCampaign() {
    if (!activeCampaign) return;
    setSaveMsg("");
    const categories = categoriesText
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    const locations = locationsText
      .split(/\r?\n/)
      .map((line) => line.split(",").map((s) => s.trim()))
      .filter((parts) => parts[0] && parts[parts.length - 1])
      .map((parts) =>
        parts.length >= 3
          ? { city: parts[0], state: parts[1], country: parts[2] }
          : { city: parts[0], country: parts[1] }
      );

    const res = await fetch("/api/campaigns", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: activeCampaign.id,
        name: activeCampaign.name,
        categories,
        locations,
        is_active: true,
        max_leads_per_run: activeCampaign.max_leads_per_run,
      }),
    });
    if (res.ok) {
      setSaveMsg("Target categories & locations updated.");
      onRefresh();
    }
  }

  async function addSuppression(e: React.FormEvent) {
    e.preventDefault();
    if (!newSuppressEmail.trim()) return;
    await fetch("/api/suppression", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: newSuppressEmail.trim(), reason: "manual" }),
    });
    setNewSuppressEmail("");
    onRefresh();
  }

  async function removeSuppression(id: string) {
    await fetch(`/api/suppression?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    onRefresh();
  }

  return (
    <div className="space-y-6">
      {saveMsg && (
        <div className="rounded-lg bg-emerald-500/15 border border-emerald-500/30 px-4 py-2.5 text-xs text-emerald-300">
          {saveMsg}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-lg bg-rose-500/15 border border-rose-500/30 px-4 py-2.5 text-xs text-rose-300">
          {errorMsg}
        </div>
      )}

      {/* Integration Readiness Matrix */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white">
              API & Integration Readiness (No Simulated Data)
            </h2>
            <p className="text-xs text-slate-400">
              Missing integrations are clearly flagged with setup & subscription requirements.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <a
              href="/api/auth/gmail/start"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-medium text-white"
            >
              Connect Gmail OAuth2 <ExternalLink className="w-3.5 h-3.5" />
            </a>
            <a
              href="/api/system/backup"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200"
            >
              <Download className="w-3.5 h-3.5" /> JSON Backup
            </a>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {(systemStatus?.integrations || []).map((item) => (
            <div
              key={item.id}
              className={`rounded-xl p-4 border ${
                item.configured
                  ? "bg-emerald-500/5 border-emerald-500/25"
                  : "bg-amber-500/5 border-amber-500/25"
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <div className="flex items-center gap-2">
                  {item.configured ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                  )}
                  <span className="text-sm font-semibold text-white">{item.name}</span>
                </div>
                <span className="text-[10px] uppercase px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                  {item.subscriptionType}
                </span>
              </div>
              <p className="text-xs text-slate-300 mb-1">{item.requiredFor}</p>
              <p className="text-[11px] text-slate-400">{item.setupHint}</p>
              {!item.configured && item.missingVars.length > 0 && (
                <p className="text-[11px] text-amber-300 mt-1.5 font-mono">
                  Missing: {item.missingVars.join(", ")}
                </p>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Configure API Keys & Credentials */}
      <form
        onSubmit={saveApiKeys}
        className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-indigo-400" />
            <div>
              <h2 className="text-base font-semibold text-white">
                Configure API Keys & Credentials
              </h2>
              <p className="text-xs text-slate-400">
                Saved securely to SQLite/PostgreSQL and synced to .env for immediate use (no restart required).
              </p>
            </div>
          </div>
          <button
            type="submit"
            disabled={savingApis}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-xs font-semibold text-white cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            {savingApis ? "Saving..." : "Save API Configuration"}
          </button>
        </div>

        <div className="space-y-5">
          {GROUP_LABELS.map((group) => {
            const fields = integrationFields.filter((f) => f.group === group.id);
            if (fields.length === 0) return null;
            return (
              <div
                key={group.id}
                className="rounded-xl bg-slate-950/70 border border-slate-800 p-4 space-y-3"
              >
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-indigo-300">
                    {group.title}
                  </h3>
                  <p className="text-[11px] text-slate-400 mt-0.5">{group.subtitle}</p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {fields.map((field) => (
                    <div key={field.key} className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-xs text-slate-300 font-medium">
                          {field.label}{" "}
                          <span className="text-[10px] font-mono text-slate-500">
                            ({field.key})
                          </span>
                        </label>
                        {field.configured && (
                          <label className="inline-flex items-center gap-1 text-[10px] text-slate-400 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(clearKeys[field.key])}
                              onChange={(e) =>
                                setClearKeys((prev) => ({
                                  ...prev,
                                  [field.key]: e.target.checked,
                                }))
                              }
                            />
                            Clear
                          </label>
                        )}
                      </div>
                      <input
                        type={field.isSecret ? "password" : "text"}
                        autoComplete="off"
                        value={formValues[field.key] ?? ""}
                        disabled={Boolean(clearKeys[field.key])}
                        onChange={(e) =>
                          setFormValues((prev) => ({
                            ...prev,
                            [field.key]: e.target.value,
                          }))
                        }
                        placeholder={
                          field.isSecret && field.configured
                            ? `Configured (${field.maskedPreview}) — leave blank to keep`
                            : field.placeholder || ""
                        }
                        className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-500 disabled:opacity-40"
                      />
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </form>

      {/* Outreach Safety & Scheduler Settings */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">
              Outreach Safety & Sending Mode
            </h3>
            <span className="inline-flex items-center gap-1 text-xs text-slate-400">
              <Database className="w-3.5 h-3.5" /> DB: {systemStatus?.database.type || "sqlite"}
            </span>
          </div>

          <div className="space-y-3 text-sm">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Outreach Mode</label>
              <select
                value={outreachMode}
                onChange={(e) =>
                  setOutreachMode(e.target.value as "approval" | "autonomous")
                }
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-white"
              >
                <option value="approval">
                  Human Approval Mode (Recommended for initial batches)
                </option>
                <option value="autonomous">
                  Autonomous Mode (Auto-send within daily limit)
                </option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Daily Email Sending Limit (Sent today: {systemStatus?.emailsSentToday ?? 0})
              </label>
              <input
                type="number"
                min={1}
                max={200}
                value={dailyLimit}
                onChange={(e) => setDailyLimit(Number(e.target.value))}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-white"
              />
            </div>
            {systemStatus && (
              <div className="text-xs text-slate-400 bg-slate-950 rounded-lg p-3 space-y-1">
                <p>Timezone: {systemStatus.schedules.cronTz}</p>
                <p>Morning Discovery: {systemStatus.schedules.cronMorning}</p>
                <p>Afternoon Outreach: {systemStatus.schedules.cronAfternoon}</p>
                <p>Evening Replies & Report: {systemStatus.schedules.cronEvening}</p>
              </div>
            )}
            <button
              onClick={saveSettings}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" /> Save Outreach Settings
            </button>
          </div>
        </div>

        {/* Suppression List */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
          <h3 className="text-sm font-semibold text-white">
            Suppression & Opt-Out List ({suppression.length})
          </h3>
          <form onSubmit={addSuppression} className="flex gap-2">
            <input
              type="email"
              value={newSuppressEmail}
              onChange={(e) => setNewSuppressEmail(e.target.value)}
              placeholder="Add email to never contact..."
              className="flex-1 rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-white"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-white cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Block
            </button>
          </form>
          <div className="max-h-56 overflow-y-auto divide-y divide-slate-800">
            {suppression.length === 0 && (
              <p className="text-xs text-slate-500 py-4">No suppressed emails.</p>
            )}
            {suppression.map((entry) => (
              <div
                key={entry.id}
                className="flex items-center justify-between py-2 text-xs"
              >
                <div>
                  <span className="text-slate-200">{entry.email}</span>
                  <span className="ml-2 text-slate-500">({entry.reason})</span>
                </div>
                <button
                  onClick={() => removeSuppression(entry.id)}
                  className="text-slate-500 hover:text-rose-400 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Campaign Target Categories & Locations */}
      {activeCampaign && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
          <h3 className="text-sm font-semibold text-white">
            Active Discovery Targets ({activeCampaign.name})
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Target Business Categories (one per line)
              </label>
              <textarea
                rows={8}
                value={categoriesText}
                onChange={(e) => setCategoriesText(e.target.value)}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 p-3 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Target Locations (City, State, Country — one per line)
              </label>
              <textarea
                rows={8}
                value={locationsText}
                onChange={(e) => setLocationsText(e.target.value)}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 p-3 text-xs text-white"
              />
            </div>
          </div>
          <button
            onClick={saveCampaign}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" /> Save Discovery Targets
          </button>
        </div>
      )}
    </div>
  );
}
