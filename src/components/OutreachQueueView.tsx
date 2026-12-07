"use client";

import React, { useState } from "react";
import { Check, Edit3, MailCheck, Send, XCircle } from "lucide-react";

export interface OutreachEmailRow {
  id: string;
  lead_id: string;
  business_name?: string;
  city?: string;
  country?: string;
  lead_score?: number;
  to_email: string;
  subject: string;
  body_text: string;
  status: string;
  provider: string | null;
  error_message: string | null;
  sent_at: string | null;
  created_at: string;
}

interface OutreachQueueViewProps {
  emails: OutreachEmailRow[];
  onRefresh: () => void;
  onSelectLead: (leadId: string) => void;
}

export function OutreachQueueView({
  emails,
  onRefresh,
  onSelectLead,
}: OutreachQueueViewProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editSubject, setEditSubject] = useState("");
  const [editBody, setEditBody] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState("");

  const pendingIds = emails
    .filter((e) => e.status === "pending_approval")
    .map((e) => e.id);

  async function doAction(payload: Record<string, unknown>, idForBusy?: string) {
    setFeedback("");
    if (idForBusy) setBusyId(idForBusy);
    try {
      const res = await fetch("/api/outreach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback(data.error || "Action failed");
      } else {
        setFeedback(
          data.sent
            ? "Email approved and sent successfully."
            : data.sentCount !== undefined
            ? `Batch complete: ${data.sentCount} sent.${
                data.errors?.length ? " Errors: " + data.errors.join("; ") : ""
              }`
            : "Outreach draft updated."
        );
        setEditingId(null);
        onRefresh();
      }
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-900 border border-slate-800 rounded-xl p-4">
        <div>
          <h2 className="text-base font-semibold text-white">
            Outreach Queue & Sent Email History
          </h2>
          <p className="text-xs text-slate-400">
            Review personalized drafts in Human Approval Mode or inspect delivery and reply statuses.
          </p>
        </div>
        {pendingIds.length > 0 && (
          <button
            onClick={() =>
              doAction({ action: "batch_approve_send", ids: pendingIds }, "batch")
            }
            disabled={busyId === "batch"}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-xs font-semibold text-white cursor-pointer"
          >
            <MailCheck className="w-4 h-4" />
            {busyId === "batch"
              ? "Sending Batch..."
              : `Approve & Send All (${pendingIds.length})`}
          </button>
        )}
      </div>

      {feedback && (
        <div className="rounded-lg bg-indigo-500/15 border border-indigo-500/30 px-4 py-2.5 text-xs text-indigo-200">
          {feedback}
        </div>
      )}

      {emails.length === 0 ? (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-10 text-center text-sm text-slate-400">
          No outreach drafts or sent emails yet. Run the Afternoon Outreach pipeline or generate a draft from a lead.
        </div>
      ) : (
        <div className="space-y-3">
          {emails.map((item) => {
            const isEditing = editingId === item.id;
            const isPending = item.status === "pending_approval";
            return (
              <div
                key={item.id}
                className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <button
                      onClick={() => onSelectLead(item.lead_id)}
                      className="text-sm font-semibold text-indigo-300 hover:underline cursor-pointer"
                    >
                      {item.business_name || "Business Lead"}
                    </button>
                    <span className="text-xs text-slate-400 ml-2">
                      To: {item.to_email} • Score: {item.lead_score ?? "-"}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`text-xs px-2.5 py-0.5 rounded-full font-medium ${
                        item.status === "delivered" || item.status === "replied"
                          ? "bg-emerald-500/20 text-emerald-300"
                          : item.status === "pending_approval"
                          ? "bg-amber-500/20 text-amber-300"
                          : item.status === "failed"
                          ? "bg-rose-500/20 text-rose-300"
                          : "bg-slate-800 text-slate-300"
                      }`}
                    >
                      {item.status}
                    </span>
                    {item.provider && (
                      <span className="text-[11px] text-slate-500 uppercase">
                        {item.provider}
                      </span>
                    )}
                  </div>
                </div>

                {isEditing ? (
                  <div className="space-y-2.5">
                    <input
                      value={editSubject}
                      onChange={(e) => setEditSubject(e.target.value)}
                      className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-white"
                    />
                    <textarea
                      rows={8}
                      value={editBody}
                      onChange={(e) => setEditBody(e.target.value)}
                      className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-white font-sans"
                    />
                    <div className="flex gap-2">
                      <button
                        onClick={() =>
                          doAction(
                            {
                              action: "edit_draft",
                              id: item.id,
                              subject: editSubject,
                              body_text: editBody,
                            },
                            item.id
                          )
                        }
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-600 text-xs text-white cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" /> Save Changes
                      </button>
                      <button
                        onClick={() => setEditingId(null)}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 text-xs text-slate-300 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3 space-y-1.5">
                      <p className="text-xs font-semibold text-slate-200">
                        Subject: {item.subject}
                      </p>
                      <pre className="text-xs text-slate-300 whitespace-pre-wrap font-sans leading-relaxed">
                        {item.body_text}
                      </pre>
                    </div>
                    {item.error_message && (
                      <p className="text-xs text-rose-400">Error: {item.error_message}</p>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="text-[11px] text-slate-500">
                        Created: {new Date(item.created_at).toLocaleString()}
                        {item.sent_at
                          ? ` • Sent: ${new Date(item.sent_at).toLocaleString()}`
                          : ""}
                      </span>
                      {isPending && (
                        <div className="flex gap-2">
                          <button
                            onClick={() => {
                              setEditingId(item.id);
                              setEditSubject(item.subject);
                              setEditBody(item.body_text);
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" /> Edit
                          </button>
                          <button
                            onClick={() =>
                              doAction({ action: "cancel", id: item.id }, item.id)
                            }
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-xs text-rose-300 cursor-pointer"
                          >
                            <XCircle className="w-3.5 h-3.5" /> Cancel
                          </button>
                          <button
                            onClick={() =>
                              doAction({ action: "approve_and_send", id: item.id }, item.id)
                            }
                            disabled={busyId === item.id}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-xs font-semibold text-white cursor-pointer"
                          >
                            <Send className="w-3.5 h-3.5" />
                            {busyId === item.id ? "Sending..." : "Approve & Send"}
                          </button>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
