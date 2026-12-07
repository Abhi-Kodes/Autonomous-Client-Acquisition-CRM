import { ensureAdminSeeded } from "../src/lib/auth";
import { getDb } from "../src/lib/db";

async function main() {
  const db = await getDb();
  const { hasUsers } = await ensureAdminSeeded();

  const tables = [
    "users",
    "app_settings",
    "campaigns",
    "leads",
    "outreach_emails",
    "email_conversations",
    "suppression_list",
    "notifications",
    "daily_reports",
    "system_logs",
  ];

  const counts: Record<string, number> = {};
  for (const table of tables) {
    const row = await db.queryOne<{ cnt: number | string }>(
      `SELECT COUNT(*) AS cnt FROM ${table}`
    );
    counts[table] = Number(row?.cnt ?? 0);
  }

  console.log(`Database initialized (${db.dialect}). Owner account exists: ${hasUsers}`);
  console.table(counts);
  await db.close();
}

main().catch((err) => {
  console.error("Database initialization failed:", err);
  process.exit(1);
});
