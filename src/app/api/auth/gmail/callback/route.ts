import { NextRequest, NextResponse } from "next/server";
import { getSessionFromRequest } from "@/lib/auth";
import { createGmailOAuthClient } from "@/lib/email/sender";
import { saveIntegrationValues } from "@/lib/integrations-store";

export async function GET(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const code = req.nextUrl.searchParams.get("code");
  if (!code) {
    return NextResponse.json({ error: "Missing authorization code" }, { status: 400 });
  }

  try {
    const oauth2 = createGmailOAuthClient();
    const { tokens } = await oauth2.getToken(code);
    const refreshToken = tokens.refresh_token || "";

    if (refreshToken) {
      await saveIntegrationValues({ GMAIL_REFRESH_TOKEN: refreshToken });
    }

    return new NextResponse(
      `<html><body style="font-family:sans-serif;max-width:640px;margin:40px auto;line-height:1.6;">
        <h2>Gmail OAuth2 Connected</h2>
        <p>${
          refreshToken
            ? "Your <code>GMAIL_REFRESH_TOKEN</code> has been saved automatically to the database and <code>.env</code>."
            : "No refresh_token returned — revoke app access in Google Account and re-run with consent."
        }</p>
        <pre style="background:#f3f4f6;padding:12px;border-radius:8px;overflow:auto;">${
          refreshToken || "(No refresh_token returned)"
        }</pre>
        <p><a href="/">Return to CRM Dashboard</a></p>
      </body></html>`,
      { headers: { "Content-Type": "text/html" } }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "OAuth exchange failed" },
      { status: 500 }
    );
  }
}
