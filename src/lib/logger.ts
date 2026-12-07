import { randomUUID } from "node:crypto";
import { getDb } from "./db";

export type LogLevel = "info" | "warn" | "error";

export async function logEvent(
  level: LogLevel,
  moduleName: string,
  message: string,
  meta?: Record<string, unknown>
): Promise<void> {
  const ts = new Date().toISOString();
  const line = `[${ts}] [${level.toUpperCase()}] [${moduleName}] ${message}`;
  if (level === "error") {
    console.error(line, meta ? JSON.stringify(meta) : "");
  } else if (level === "warn") {
    console.warn(line, meta ? JSON.stringify(meta) : "");
  } else {
    console.log(line, meta ? JSON.stringify(meta) : "");
  }

  try {
    const db = await getDb();
    await db.execute(
      `INSERT INTO system_logs (id, level, module, message, meta_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [randomUUID(), level, moduleName, message, meta ? JSON.stringify(meta) : null, ts]
    );
  } catch {
    // Avoid recursive crash if DB is not yet initialized
  }
}
