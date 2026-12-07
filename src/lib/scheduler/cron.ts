import cron from "node-cron";
import { getAppConfig } from "../config";
import { getSetting } from "../db";
import { logEvent } from "../logger";
import {
  runAfternoonPipeline,
  runEveningPipeline,
  runMorningPipeline,
} from "../pipeline/jobs";

export async function startAutonomousScheduler() {
  const cfg = getAppConfig();
  const tz = await getSetting("cron_tz", cfg.cronTz);
  const morningExpr = await getSetting("cron_morning", cfg.cronMorning);
  const afternoonExpr = await getSetting("cron_afternoon", cfg.cronAfternoon);
  const eveningExpr = await getSetting("cron_evening", cfg.cronEvening);

  await logEvent("info", "scheduler", "Starting daily autonomous cron scheduler", {
    tz,
    morningExpr,
    afternoonExpr,
    eveningExpr,
  });

  const morningTask = cron.schedule(
    morningExpr,
    async () => {
      try {
        await runMorningPipeline();
      } catch (err) {
        await logEvent("error", "scheduler.morning", "Morning job failed", {
          error: err instanceof Error ? err.message : String(err),
        });
      }
    },
    { timezone: tz }
  );

  const afternoonTask = cron.schedule(
    afternoonExpr,
    async () => {
      try {
        await runAfternoonPipeline();
      } catch (err) {
        await logEvent("error", "scheduler.afternoon", "Afternoon job failed", {
          error: err instanceof Error ? err.message : String(err),
        });
      }
    },
    { timezone: tz }
  );

  const eveningTask = cron.schedule(
    eveningExpr,
    async () => {
      try {
        await runEveningPipeline();
      } catch (err) {
        await logEvent("error", "scheduler.evening", "Evening job failed", {
          error: err instanceof Error ? err.message : String(err),
        });
      }
    },
    { timezone: tz }
  );

  return {
    stop() {
      morningTask.stop();
      afternoonTask.stop();
      eveningTask.stop();
    },
  };
}
