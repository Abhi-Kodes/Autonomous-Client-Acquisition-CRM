import { getDb } from "../src/lib/db";
import { runMorningPipeline } from "../src/lib/pipeline/jobs";

async function main() {
  const db = await getDb();
  console.log("Running Morning Discovery & Website Verification pipeline...");
  const result = await runMorningPipeline({
    category: "Interior designers",
    city: "Bengaluru",
    state: "Karnataka",
    country: "India",
    limit: 6,
  });
  console.log("Discovery result:", JSON.stringify(result, null, 2));

  const row = await db.queryOne<{ cnt: number | string }>(
    "SELECT COUNT(*) AS cnt FROM leads"
  );
  console.log(`Total leads in SQL (${db.dialect}): ${Number(row?.cnt ?? 0)}`);
  await db.close();
}

main().catch((err) => {
  console.error("Discovery run failed:", err);
  process.exit(1);
});
