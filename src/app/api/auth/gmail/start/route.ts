import { NextRequest, NextResponse } from "next/server";
import { getSessionFromRequest } from "@/lib/auth";
import { getAppConfig } from "@/lib/config";
import { createGmailOAuthClient } from "@/lib/email/sender";

export async function GET(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const cfg = getAppConfig();
  if (!cfg.gmailClientId || !cfg.gmailClientSecret) {
    return NextResponse.json(
      { error: "Configure GMAIL_CLIENT_ID and GMAIL_CLIENT_SECRET first." },
      { status: 400 }
    );
  }

  const oauth2 = createGmailOAuthClient();
  const url = oauth2.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: [
      "https://www.googleapis.com/auth/gmail.send",
      "https://www.googleapis.com/auth/gmail.readonly",
      "https://www.googleapis.com/auth/gmail.modify",
    ],
  });

  return NextResponse.redirect(url);
}
