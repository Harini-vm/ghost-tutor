import { z } from "zod";
import { getDb } from "../db";
import type { QuizMode } from "./types";

export interface QuizResult {
  id: string;
  discId: string;
  score: number;
  total: number;
  mode: QuizMode;
  /** Epoch ms. */
  completedAt: number;
}

export const QuizResultSchema = z.object({
  id: z.string(),
  discId: z.string(),
  score: z.number().int().nonnegative(),
  total: z.number().int().positive(),
  mode: z.union([z.literal("whisper"), z.literal("ghost")]),
  completedAt: z.number(),
});

/** Appends one Quiz_Result to the `quizResults` store. */
export async function saveQuizResult(result: QuizResult): Promise<void> {
  const db = await getDb();
  await db.put("quizResults", result);
}

/** Returns a Disc's valid Quiz_Results, newest first. Records that fail validation are dropped. */
export async function listQuizResults(discId: string): Promise<QuizResult[]> {
  const db = await getDb();
  const records: unknown[] = await db.getAllFromIndex("quizResults", "discId", discId);
  const results: QuizResult[] = [];
  for (const record of records) {
    const parsed = QuizResultSchema.safeParse(record);
    if (parsed.success) results.push(parsed.data);
  }
  return results.sort((a, b) => b.completedAt - a.completedAt);
}

export interface BestScore {
  /** undefined when there are no results. */
  best: QuizResult | undefined;
  attempts: number;
}

/** Best result (highest score/total ratio, ties go to the most recent) and the number of attempts. */
export function summarizeResults(results: readonly QuizResult[]): BestScore {
  let best: QuizResult | undefined;
  for (const r of results) {
    if (!best) {
      best = r;
      continue;
    }
    // Cross-multiplied comparison of r.score/r.total vs best.score/best.total avoids float error.
    const diff = r.score * best.total - best.score * r.total;
    if (diff > 0 || (diff === 0 && r.completedAt > best.completedAt)) best = r;
  }
  return { best, attempts: results.length };
}
