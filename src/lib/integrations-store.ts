import fs from "node:fs";
import path from "node:path";
import type { DbClient } from "./db";
import { getDb } from "./db";

export interface IntegrationFieldDef {
  key: string;
  label: string;
  group: "ai" | "discovery" | "gmail" | "smtp" | "alerts";
  isSecret: boolean;
  placeholder?: string;
}

export const INTEGRATION_FIELDS: IntegrationFieldDef[] = [
  {
    key: "GEMINI_API_KEY",
    label: "Gemini API Key",
    group: "ai",
    isSecret: true,
    placeholder: "AIza...",
  },
  {
    key: "GEMINI_MODEL",
    label: "Gemini Model",
    group: "ai",
    isSecret: false,
    placeholder: "gemini-4-hydrogen",
  },
  {
    key: "GOOGLE_PLACES_API_KEY",
    label: "Google Places API Key (New)",
    group: "discovery",
    isSecret: true,
    placeholder: "AIza...",
  },
  {
    key: "GOOGLE_CSE_API_KEY",
    label: "Google Custom Search API Key",
    group: "discovery",
    isSecret: true,
    placeholder: "AIza...",
  },
  {
    key: "GOOGLE_CSE_CX",
    label: "Google Custom Search Engine ID (CX)",
    group: "discovery",
    isSecret: false,
    placeholder: "0123456789abcdef:xyz",
  },
  {
    key: "GMAIL_CLIENT_ID",
    label: "Gmail OAuth Client ID",
    group: "gmail",
    isSecret: false,
    placeholder: "123456.apps.googleusercontent.com",
  },
  {
    key: "GMAIL_CLIENT_SECRET",
    label: "Gmail OAuth Client Secret",
    group: "gmail",
    isSecret: true,
    placeholder: "GOCSPX-...",
  },
  {
    key: "GMAIL_SENDER_EMAIL",
    label: "Gmail Sender Email",
    group: "gmail",
    isSecret: false,
    placeholder: "you@gmail.com",
  },
  {
    key: "GMAIL_REDIRECT_URI",
    label: "Gmail OAuth Redirect URI",
    group: "gmail",
    isSecret: false,
    placeholder: "http://localhost:3000/api/auth/gmail/callback",
  },
  {
    key: "GMAIL_REFRESH_TOKEN",
    label: "Gmail Refresh Token",
    group: "gmail",
    isSecret: true,
    placeholder: "Auto-filled via Connect Gmail OAuth2",
  },
  {
    key: "SMTP_HOST",
    label: "SMTP Host",
    group: "smtp",
    isSecret: false,
    placeholder: "smtp.gmail.com",
  },
  {
    key: "SMTP_PORT",
    label: "SMTP Port",
    group: "smtp",
    isSecret: false,
    placeholder: "587",
  },
  {
    key: "SMTP_SECURE",
    label: "SMTP TLS Secure (true/false)",
    group: "smtp",
    isSecret: false,
    placeholder: "false",
  },
  {
    key: "SMTP_USER",
    label: "SMTP Username",
    group: "smtp",
    isSecret: false,
    placeholder: "you@domain.com",
  },
  {
    key: "SMTP_PASS",
    label: "SMTP Password / App Password",
    group: "smtp",
    isSecret: true,
    placeholder: "App password",
  },
  {
    key: "SMTP_FROM_EMAIL",
    label: "SMTP From Email",
    group: "smtp",
    isSecret: false,
    placeholder: "you@domain.com",
  },
  {
    key: "IMAP_HOST",
    label: "IMAP Host",
    group: "smtp",
    isSecret: false,
    placeholder: "imap.gmail.com",
  },
  {
    key: "IMAP_PORT",
    label: "IMAP Port",
    group: "smtp",
    isSecret: false,
    placeholder: "993",
  },
  {
    key: "IMAP_USER",
    label: "IMAP Username",
    group: "smtp",
    isSecret: false,
    placeholder: "you@domain.com",
  },
  {
    key: "IMAP_PASS",
    label: "IMAP Password / App Password",
    group: "smtp",
    isSecret: true,
    placeholder: "App password",
  },
  {
    key: "ALERT_EMAIL",
    label: "Hot Lead Alert Email",
    group: "alerts",
    isSecret: false,
    placeholder: "you@domain.com",
  },
  {
    key: "TELEGRAM_BOT_TOKEN",
    label: "Telegram Bot Token",
    group: "alerts",
    isSecret: true,
    placeholder: "123456:ABC-DEF...",
  },
  {
    key: "TELEGRAM_CHAT_ID",
    label: "Telegram Chat ID",
    group: "alerts",
    isSecret: false,
    placeholder: "987654321",
  },
];

const ALLOWED_KEYS = new Set(INTEGRATION_FIELDS.map((f) => f.key));
const SECRET_KEYS = new Set(INTEGRATION_FIELDS.filter((f) => f.isSecret).map((f) => f.key));
const ENV_PREFIX = "env:";

export function maskSecret(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (trimmed.length <= 6) return "••••••";
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

export async function hydrateIntegrationsFromDb(client: DbClient): Promise<void> {
  const rows = await client.queryAll<{ key: string; value: string }>(
    "SELECT key, value FROM app_settings WHERE key LIKE ?",
    [`${ENV_PREFIX}%`]
  );
  for (const row of rows) {
    const envKey = row.key.slice(ENV_PREFIX.length);
    if (!ALLOWED_KEYS.has(envKey)) continue;
    if (!process.env[envKey] && row.value) {
      process.env[envKey] = row.value;
    }
  }
}

function syncUpdatesToDotEnv(updates: Record<string, string>): boolean {
  const envPath = path.resolve(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) return false;

  const raw = fs.readFileSync(envPath, "utf8");
  const eol = raw.includes("\r\n") ? "\r\n" : "\n";
  const lines = raw.split(/\r?\n/);
  const remaining = new Map(Object.entries(updates));

  const nextLines = lines.map((line) => {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line);
    if (!match) return line;
    const key = match[1];
    if (!remaining.has(key)) return line;
    const val = (remaining.get(key) ?? "").replace(/[\r\n]/g, "");
    remaining.delete(key);
    return `${key}=${val}`;
  });

  for (const [key, val] of remaining.entries()) {
    nextLines.push(`${key}=${val.replace(/[\r\n]/g, "")}`);
  }

  fs.writeFileSync(envPath, nextLines.join(eol), "utf8");
  return true;
}

export async function getMaskedIntegrationSettings(): Promise<
  Array<
    IntegrationFieldDef & {
      configured: boolean;
      value: string;
      maskedPreview: string;
    }
  >
> {
  await getDb();
  return INTEGRATION_FIELDS.map((field) => {
    const current = (process.env[field.key] || "").trim();
    return {
      ...field,
      configured: current.length > 0,
      value: field.isSecret ? "" : current,
      maskedPreview: field.isSecret ? maskSecret(current) : current,
    };
  });
}

export async function saveIntegrationValues(
  values: Record<string, string>,
  clearKeys: string[] = []
): Promise<{ updatedKeys: string[]; syncedEnvFile: boolean }> {
  const db = await getDb();
  const now = new Date().toISOString();
  const envUpdates: Record<string, string> = {};
  const updatedKeys: string[] = [];

  for (const key of clearKeys) {
    if (!ALLOWED_KEYS.has(key)) continue;
    await db.execute("DELETE FROM app_settings WHERE key = ?", [`${ENV_PREFIX}${key}`]);
    delete process.env[key];
    envUpdates[key] = "";
    updatedKeys.push(key);
  }

  for (const [key, rawValue] of Object.entries(values)) {
    if (!ALLOWED_KEYS.has(key)) continue;
    const trimmed = rawValue.trim();

    // Preserve existing secrets if left blank unless explicitly listed in clearKeys
    if (SECRET_KEYS.has(key) && trimmed === "") {
      continue;
    }

    if (trimmed === "") {
      await db.execute("DELETE FROM app_settings WHERE key = ?", [`${ENV_PREFIX}${key}`]);
      delete process.env[key];
      envUpdates[key] = "";
    } else {
      const dbKey = `${ENV_PREFIX}${key}`;
      const existing = await db.queryOne<{ key: string }>(
        "SELECT key FROM app_settings WHERE key = ?",
        [dbKey]
      );
      if (existing) {
        await db.execute("UPDATE app_settings SET value = ?, updated_at = ? WHERE key = ?", [
          trimmed,
          now,
          dbKey,
        ]);
      } else {
        await db.execute(
          "INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)",
          [dbKey, trimmed, now]
        );
      }
      process.env[key] = trimmed;
      envUpdates[key] = trimmed;
    }
    updatedKeys.push(key);
  }

  let syncedEnvFile = false;
  if (Object.keys(envUpdates).length > 0) {
    try {
      syncedEnvFile = syncUpdatesToDotEnv(envUpdates);
    } catch {
      syncedEnvFile = false;
    }
  }

  return { updatedKeys: Array.from(new Set(updatedKeys)), syncedEnvFile };
}
