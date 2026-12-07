"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";

function UnsubscribeContent() {
  const params = useSearchParams();
  const token = params.get("token") || "";
  const [status, setStatus] = useState<"idle" | "loading" | "done" | "error">("idle");
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!token) {
      setStatus("error");
      setMessage("No unsubscribe token was provided.");
      return;
    }
    setStatus("loading");
    fetch("/api/unsubscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    })
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw new Error(data.error || "Unable to process opt-out");
        setStatus("done");
        setMessage(
          `You (${data.email}) have been removed from our outreach list and will not receive further messages.`
        );
      })
      .catch((err) => {
        setStatus("error");
        setMessage(err instanceof Error ? err.message : "Failed to process opt-out");
      });
  }, [token]);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-2xl p-8 shadow-xl">
        <h1 className="text-xl font-semibold mb-3">Email Preference Updated</h1>
        {status === "loading" && (
          <p className="text-slate-400 text-sm">Processing your opt-out request...</p>
        )}
        {status === "done" && (
          <p className="text-emerald-400 text-sm leading-relaxed">{message}</p>
        )}
        {status === "error" && (
          <p className="text-rose-400 text-sm leading-relaxed">{message}</p>
        )}
      </div>
    </div>
  );
}

export default function UnsubscribePage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-slate-950" />}>
      <UnsubscribeContent />
    </Suspense>
  );
}
