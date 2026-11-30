import { DOCUMENT_TYPES, KEY_POINTS, MAX_KEYWORDS, SUMMARY_SENTENCES } from './schema';
import type { Extraction } from './schema';
import { splitSentences } from './sentences';

/**
 * Deterministic clean-up applied to raw LLM output before schema validation.
 * It only fixes formatting (types, codes, whitespace, duplicates, list caps);
 * it never invents values. Anything it cannot fix is left for the validator
 * to reject.
 */

export interface FileMetadata {
  fileName: string;
  pages: number;
  extraction?: Extraction;
}

type Json = Record<string, unknown>;

const CURRENCY_ALIASES: Record<string, string> = {
  ZŁ: 'PLN',
  ZL: 'PLN',
  ZŁOTY: 'PLN',
  ZŁOTYCH: 'PLN',
  '€': 'EUR',
  EURO: 'EUR',
  $: 'USD',
  US$: 'USD',
  '£': 'GBP',
  KČ: 'CZK',
  '₴': 'UAH',
  ГРН: 'UAH',
};

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function cleanString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.replace(/\s+/g, ' ').trim();
  if (trimmed.length === 0) return null;
  if (/^(null|none|brak|n\/a)$/i.test(trimmed)) return null;
  return trimmed;
}

function cleanStringList(value: unknown, limit?: number): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of value) {
    const cleaned = cleanString(item);
    if (cleaned === null) continue;
    const key = cleaned.toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
  }
  return limit === undefined ? result : result.slice(0, limit);
}

/** Parses "184 500,00", "8,600.50", "12300" etc. Returns null if ambiguous. */
export function parseAmount(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  let s = value.replace(/[\s\u00a0\u202f]/g, '').replace(/[^\d,.-]/g, '');
  if (!/\d/.test(s)) return null;
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  if (lastComma > -1 && lastDot > -1) {
    // The right-most separator is the decimal one.
    s = lastComma > lastDot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (lastComma > -1) {
    s = /,\d{1,2}$/.test(s) ? s.replace(',', '.') : s.replace(/,/g, '');
  } else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) {
    // "8.600" or "1.250.000" — dots used as thousands separators.
    s = s.replace(/\./g, '');
  }
  const parsed = Number(s);
  return Number.isFinite(parsed) ? parsed : null;
}

export function normalizeCurrency(value: unknown): string | null {
  const cleaned = cleanString(value);
  if (cleaned === null) return null;
  const upper = cleaned.toUpperCase().replace(/\.$/, '');
  return CURRENCY_ALIASES[upper] ?? upper;
}

/** Converts common European formats (DD.MM.YYYY, DD/MM/YYYY) to ISO 8601. */
export function normalizeDate(value: unknown): string | null {
  const cleaned = cleanString(value);
  if (cleaned === null) return null;
  const pad = (value: string) => value.padStart(2, '0');
  const iso = /^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?/.exec(cleaned);
  if (iso?.[1] !== undefined && iso[2] !== undefined) {
    const [, y, m, d] = iso;
    return d === undefined ? `${y}-${pad(m)}` : `${y}-${pad(m)}-${pad(d)}`;
  }
  const european = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(cleaned);
  if (european?.[1] !== undefined && european[2] !== undefined && european[3] !== undefined) {
    const [, d, m, y] = european;
    return `${y}-${pad(m)}-${pad(d)}`;
  }
  return cleaned;
}

function normalizeLanguage(value: unknown): string | null {
  const cleaned = cleanString(value);
  if (cleaned === null) return null;
  return cleaned.toLowerCase().split(/[-_]/)[0] ?? null;
}

function normalizeType(value: unknown): string {
  const cleaned = cleanString(value)?.toLowerCase();
  return DOCUMENT_TYPES.find((type) => type === cleaned) ?? 'inne';
}

function normalizeSummary(value: unknown): string | null {
  const cleaned = cleanString(value);
  if (cleaned === null) return null;
  const sentences = splitSentences(cleaned);
  if (sentences.length <= SUMMARY_SENTENCES.max) return cleaned;
  return sentences.slice(0, SUMMARY_SENTENCES.max).join(' ');
}

export function normalizeAnalysis(raw: unknown, meta: FileMetadata): unknown {
  if (!isRecord(raw)) return raw;
  const document = isRecord(raw.document) ? raw.document : {};
  const entities = isRecord(raw.entities) ? raw.entities : {};

  const amounts = Array.isArray(raw.amounts)
    ? raw.amounts.filter(isRecord).map((item) => ({
        value: parseAmount(item.value),
        currency: normalizeCurrency(item.currency),
        context: cleanString(item.context),
      }))
    : [];

  const seenDates = new Set<string>();
  const dates = Array.isArray(raw.dates)
    ? raw.dates
        .filter(isRecord)
        .map((item) => ({ date: normalizeDate(item.date), context: cleanString(item.context) }))
        .filter((item) => {
          const key = `${item.date ?? ''}|${item.context ?? ''}`.toLowerCase();
          if (seenDates.has(key)) return false;
          seenDates.add(key);
          return true;
        })
    : [];

  return {
    document: {
      fileName: meta.fileName,
      pages: meta.pages,
      language: normalizeLanguage(document.language),
      type: normalizeType(document.type),
      title: cleanString(document.title),
      date: normalizeDate(document.date),
    },
    summary: normalizeSummary(raw.summary),
    keyPoints: cleanStringList(raw.keyPoints, KEY_POINTS.max),
    entities: {
      organizations: cleanStringList(entities.organizations),
      people: cleanStringList(entities.people),
    },
    amounts,
    dates,
    keywords: cleanStringList(raw.keywords, MAX_KEYWORDS),
    ...(meta.extraction ? { extraction: meta.extraction } : {}),
  };
}
