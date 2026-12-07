import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { getAppConfig } from "./config";
import { DEFAULT_TARGET_CATEGORIES } from "./types";

export interface DbClient {
  dialect: "sqlite" | "postgres";
  queryAll<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  queryOne<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | null>;
  execute(sql: string, params?: unknown[]): Promise<{ changes: number }>;
  close(): Promise<void>;
}

function toPostgresParams(sql: string): string {
  let idx = 0;
  return sql.replace(/\?/g, () => `$${++idx}`);
}

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'owner',
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS campaigns (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    categories_json TEXT NOT NULL,
    locations_json TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    max_leads_per_run INTEGER NOT NULL DEFAULT 15,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS leads (
    id TEXT PRIMARY KEY,
    external_place_id TEXT UNIQUE,
    business_name TEXT NOT NULL,
    business_category TEXT NOT NULL,
    owner_name TEXT,
    city TEXT,
    state TEXT,
    country TEXT,
    address TEXT,
    public_phone TEXT,
    public_email TEXT,
    official_website_url TEXT,
    website_status TEXT NOT NULL DEFAULT 'needs_verification',
    website_verification_json TEXT,
    instagram_url TEXT,
    facebook_url TEXT,
    google_business_url TEXT,
    business_services_json TEXT NOT NULL DEFAULT '[]',
    website_need_reason TEXT,
    recommended_features_json TEXT NOT NULL DEFAULT '[]',
    source_urls_json TEXT NOT NULL DEFAULT '[]',
    discovery_source TEXT NOT NULL,
    google_rating REAL,
    google_review_count INTEGER,
    lead_score INTEGER NOT NULL DEFAULT 0,
    priority_tier TEXT NOT NULL DEFAULT 'do_not_contact',
    score_breakdown_json TEXT,
    outreach_status TEXT NOT NULL DEFAULT 'discovered',
    is_hot INTEGER NOT NULL DEFAULT 0,
    ai_summary TEXT,
    requested_features_json TEXT NOT NULL DEFAULT '[]',
    suggested_reply TEXT,
    last_reply_classification TEXT,
    researched_at TEXT,
    last_contacted_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS outreach_emails (
    id TEXT PRIMARY KEY,
    lead_id TEXT NOT NULL,
    to_email TEXT NOT NULL,
    subject TEXT NOT NULL,
    body_text TEXT NOT NULL,
    body_html TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending_approval',
    provider TEXT,
    provider_message_id TEXT,
    provider_thread_id TEXT,
    unsubscribe_token TEXT UNIQUE NOT NULL,
    error_message TEXT,
    retry_count INTEGER NOT NULL DEFAULT 0,
    approved_at TEXT,
    sent_at TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS email_conversations (
    id TEXT PRIMARY KEY,
    lead_id TEXT NOT NULL,
    outreach_email_id TEXT,
    direction TEXT NOT NULL,
    from_email TEXT NOT NULL,
    to_email TEXT NOT NULL,
    subject TEXT NOT NULL,
    body_text TEXT NOT NULL,
    provider_message_id TEXT UNIQUE,
    provider_thread_id TEXT,
    classification TEXT,
    ai_summary TEXT,
    received_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS suppression_list (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    domain TEXT,
    reason TEXT NOT NULL,
    source_lead_id TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    lead_id TEXT,
    type TEXT NOT NULL,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    channels_sent_json TEXT NOT NULL DEFAULT '[]',
    is_read INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS daily_reports (
    id TEXT PRIMARY KEY,
    report_date TEXT UNIQUE NOT NULL,
    leads_discovered INTEGER NOT NULL DEFAULT 0,
    no_website_found INTEGER NOT NULL DEFAULT 0,
    outdated_website_found INTEGER NOT NULL DEFAULT 0,
    high_priority_count INTEGER NOT NULL DEFAULT 0,
    emails_drafted INTEGER NOT NULL DEFAULT 0,
    emails_sent INTEGER NOT NULL DEFAULT 0,
    emails_failed INTEGER NOT NULL DEFAULT 0,
    replies_received INTEGER NOT NULL DEFAULT 0,
    hot_leads_detected INTEGER NOT NULL DEFAULT 0,
    unsubscribes INTEGER NOT NULL DEFAULT 0,
    summary_markdown TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS system_logs (
    id TEXT PRIMARY KEY,
    level TEXT NOT NULL,
    module TEXT NOT NULL,
    message TEXT NOT NULL,
    meta_json TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_leads_website_status ON leads(website_status)`,
  `CREATE INDEX IF NOT EXISTS idx_leads_priority_tier ON leads(priority_tier)`,
  `CREATE INDEX IF NOT EXISTS idx_leads_outreach_status ON leads(outreach_status)`,
  `CREATE INDEX IF NOT EXISTS idx_leads_is_hot ON leads(is_hot)`,
  `CREATE INDEX IF NOT EXISTS idx_leads_email ON leads(public_email)`,
  `CREATE INDEX IF NOT EXISTS idx_outreach_lead_id ON outreach_emails(lead_id)`,
  `CREATE INDEX IF NOT EXISTS idx_outreach_status ON outreach_emails(status)`,
  `CREATE INDEX IF NOT EXISTS idx_suppression_domain ON suppression_list(domain)`,
];

let dbPromise: Promise<DbClient> | null = null;

async function createSqliteClient(dbPath: string): Promise<DbClient> {
  const { DatabaseSync } = await import("node:sqlite");
  if (dbPath !== ":memory:") {
    const dir = path.dirname(path.resolve(dbPath));
    fs.mkdirSync(dir, { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");

  return {
    dialect: "sqlite",
    async queryAll<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
      const stmt = db.prepare(sql);
      return stmt.all(...(params as never[])) as T[];
    },
    async queryOne<T = Record<string, unknown>>(
      sql: string,
      params: unknown[] = []
    ): Promise<T | null> {
      const stmt = db.prepare(sql);
      const row = stmt.get(...(params as never[]));
      return (row as T) ?? null;
    },
    async execute(sql: string, params: unknown[] = []): Promise<{ changes: number }> {
      const stmt = db.prepare(sql);
      const res = stmt.run(...(params as never[]));
      return { changes: Number(res.changes ?? 0) };
    },
    async close(): Promise<void> {
      db.close();
    },
  };
}

async function createPostgresClient(connectionString: string): Promise<DbClient> {
  const { Pool } = await import("pg");
  const pool = new Pool({
    connectionString,
    ssl: connectionString.includes("localhost") || connectionString.includes("127.0.0.1")
      ? undefined
      : { rejectUnauthorized: false },
  });

  return {
    dialect: "postgres",
    async queryAll<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
      const res = await pool.query(toPostgresParams(sql), params);
      return res.rows as T[];
    },
    async queryOne<T = Record<string, unknown>>(
      sql: string,
      params: unknown[] = []
    ): Promise<T | null> {
      const res = await pool.query(toPostgresParams(sql), params);
      return (res.rows[0] as T) ?? null;
    },
    async execute(sql: string, params: unknown[] = []): Promise<{ changes: number }> {
      const res = await pool.query(toPostgresParams(sql), params);
      return { changes: res.rowCount ?? 0 };
    },
    async close(): Promise<void> {
      await pool.end();
    },
  };
}

async function seedDefaults(client: DbClient): Promise<void> {
  const cfg = getAppConfig();
  const now = new Date().toISOString();

  const defaults: Array<[string, string]> = [
    ["outreach_mode", cfg.outreachMode],
    ["daily_email_limit", String(cfg.dailyEmailLimit)],
    ["cron_morning", cfg.cronMorning],
    ["cron_afternoon", cfg.cronAfternoon],
    ["cron_evening", cfg.cronEvening],
    ["cron_tz", cfg.cronTz],
  ];

  for (const [key, value] of defaults) {
    const existing = await client.queryOne<{ key: string }>(
      "SELECT key FROM app_settings WHERE key = ?",
      [key]
    );
    if (!existing) {
      await client.execute(
        "INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)",
        [key, value, now]
      );
    }
  }

  const campaignCount = await client.queryOne<{ cnt: number | string }>(
    "SELECT COUNT(*) AS cnt FROM campaigns"
  );
  if (Number(campaignCount?.cnt ?? 0) === 0) {
    await client.execute(
      `INSERT INTO campaigns (id, name, categories_json, locations_json, is_active, max_leads_per_run, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        randomUUID(),
        "Default Local Business Discovery Campaign",
        JSON.stringify([...DEFAULT_TARGET_CATEGORIES]),
        JSON.stringify([
          { city: "Bengaluru", state: "Karnataka", country: "India" },
          { city: "Mumbai", state: "Maharashtra", country: "India" },
          { city: "Delhi", state: "Delhi", country: "India" },
        ]),
        1,
        15,
        now,
        now,
      ]
    );
  }
}

export async function getDb(): Promise<DbClient> {
  if (dbPromise) return dbPromise;
  dbPromise = (async () => {
    const cfg = getAppConfig();
    const client =
      cfg.databaseUrl && cfg.databaseUrl.startsWith("postgres")
        ? await createPostgresClient(cfg.databaseUrl)
        : await createSqliteClient(cfg.sqlitePath);

    for (const stmt of SCHEMA_STATEMENTS) {
      await client.execute(stmt);
    }
    await seedDefaults(client);

    const envRows = await client.queryAll<{ key: string; value: string }>(
      "SELECT key, value FROM app_settings WHERE key LIKE ?",
      ["env:%"]
    );
    for (const row of envRows) {
      const envKey = row.key.slice(4);
      if (envKey && row.value && !process.env[envKey]) {
        process.env[envKey] = row.value;
      }
    }

    return client;
  })();
  return dbPromise;
}

export function resetDbForTests(): void {
  dbPromise = null;
}

export async function getSetting(key: string, fallback = ""): Promise<string> {
  const db = await getDb();
  const row = await db.queryOne<{ value: string }>(
    "SELECT value FROM app_settings WHERE key = ?",
    [key]
  );
  return row?.value ?? fallback;
}

export async function setSetting(key: string, value: string): Promise<void> {
  const db = await getDb();
  const now = new Date().toISOString();
  const existing = await db.queryOne<{ key: string }>(
    "SELECT key FROM app_settings WHERE key = ?",
    [key]
  );
  if (existing) {
    await db.execute("UPDATE app_settings SET value = ?, updated_at = ? WHERE key = ?", [
      value,
      now,
      key,
    ]);
  } else {
    await db.execute("INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)", [
      key,
      value,
      now,
    ]);
  }
}

export async function exportDatabaseBackup(): Promise<Record<string, unknown>> {
  const db = await getDb();
  const tables = [
    "app_settings",
    "campaigns",
    "leads",
    "outreach_emails",
    "email_conversations",
    "suppression_list",
    "notifications",
    "daily_reports",
  ];
  const data: Record<string, unknown[]> = {};
  for (const table of tables) {
    data[table] = await db.queryAll(`SELECT * FROM ${table}`);
  }
  return {
    exportedAt: new Date().toISOString(),
    dialect: db.dialect,
    version: "1.0.0",
    data,
  };
}
