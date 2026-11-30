import { z } from 'zod';
import { analysisSchema } from './schema';
import type { Analysis } from './schema';

/**
 * Recent results kept only in this browser (localStorage). Entries are
 * re-validated on load, so a corrupted or outdated entry is simply dropped.
 */

export const HISTORY_KEY = 'pdf-insight:history:v1';
export const HISTORY_LIMIT = 5;

const entrySchema = z.object({
  id: z.string(),
  savedAt: z.string(),
  durationMs: z.number().nullable(),
  result: analysisSchema,
});

export type HistoryEntry = z.infer<typeof entrySchema>;

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadHistory(): HistoryEntry[] {
  const raw = storage()?.getItem(HISTORY_KEY);
  if (raw === null || raw === undefined) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => entrySchema.safeParse(item))
      .filter((item) => item.success)
      .map((item) => item.data)
      .slice(0, HISTORY_LIMIT);
  } catch {
    return [];
  }
}

function persist(entries: HistoryEntry[]): void {
  try {
    storage()?.setItem(HISTORY_KEY, JSON.stringify(entries));
  } catch {
    // Quota exceeded or storage disabled — history is optional.
  }
}

export function addToHistory(result: Analysis, durationMs: number | null): HistoryEntry[] {
  const entry: HistoryEntry = {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    savedAt: new Date().toISOString(),
    durationMs,
    result,
  };
  const entries = [entry, ...loadHistory()].slice(0, HISTORY_LIMIT);
  persist(entries);
  return entries;
}

export function clearHistory(): void {
  try {
    storage()?.removeItem(HISTORY_KEY);
  } catch {
    // ignore
  }
}
