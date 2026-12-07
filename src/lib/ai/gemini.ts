import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { getAppConfig } from "../config";
import { withRetry } from "../retry";

let cachedClient: GoogleGenAI | null = null;
let cachedApiKey = "";

export function isGeminiConfigured(): boolean {
  return Boolean(getAppConfig().geminiApiKey);
}

function getGeminiClient(): GoogleGenAI {
  const cfg = getAppConfig();
  if (!cfg.geminiApiKey) {
    throw new Error("GEMINI_API_KEY is not configured.");
  }
  if (!cachedClient || cachedApiKey !== cfg.geminiApiKey) {
    cachedClient = new GoogleGenAI({ apiKey: cfg.geminiApiKey });
    cachedApiKey = cfg.geminiApiKey;
  }
  return cachedClient;
}

export async function generateTextWithGemini(prompt: string): Promise<string> {
  const cfg = getAppConfig();
  const client = getGeminiClient();
  const primaryModel = cfg.geminiModel || "gemini-4-hydrogen";
  const modelsToTry = Array.from(new Set([primaryModel, "gemini-3.5-flash-lite"]));

  return withRetry(
    async () => {
      let lastErr: unknown;
      for (const model of modelsToTry) {
        try {
          const interaction = await client.interactions.create({
            model,
            input: prompt,
          });
          const text = interaction.output_text?.trim();
          if (!text) {
            throw new Error(`Gemini (${model}) returned empty output_text`);
          }
          return text;
        } catch (err) {
          lastErr = err;
        }
      }
      throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
    },
    { retries: 2, baseDelayMs: 800, label: "gemini_text" }
  );
}

export async function generateJsonWithGemini<T>(
  prompt: string,
  schema: z.ZodType<T>
): Promise<T> {
  const raw = await generateTextWithGemini(
    `${prompt}\n\nIMPORTANT: Return ONLY valid JSON matching the requested schema. Do not include markdown fences or extra commentary.`
  );
  const cleaned = raw
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  const parsed = JSON.parse(cleaned);
  return schema.parse(parsed);
}
