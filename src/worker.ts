import { getDb } from "./lib/db";
import { logEvent } from "./lib/logger";
import { startAutonomousScheduler } from "./lib/scheduler/cron";

async function main() {
  await getDb();
  const scheduler = await startAutonomousScheduler();
  console.log("Autonomous Client Acquisition Worker running. Press Ctrl+C to stop.");

  const shutdown = async () => {
    scheduler.stop();
    await logEvent("info", "worker", "Worker shutting down gracefully");
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("Worker startup failed:", err);
  process.exit(1);
});
