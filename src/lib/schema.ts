import { z } from 'zod';
import { ISO_4217, ISO_639_1, isIsoDate } from './iso';
import { countSentences } from './sentences';

/**
 * Result contract from section 04 of the brief. Every field from the brief is
 * kept; `extraction` is an optional, additive field describing what part of
 * the PDF was actually readable.
 */

export const DOCUMENT_TYPES = ['faktura', 'umowa', 'oferta', 'raport', 'inne'] as const;

export const SUMMARY_SENTENCES = { min: 3, max: 5 } as const;
export const KEY_POINTS = { min: 3, max: 7 } as const;
export const MAX_KEYWORDS = 15;

const text = (max: number) => z.string().trim().min(1, 'Wartość nie może być pusta').max(max);

const isoDate = z.string().refine(isIsoDate, 'Data musi być w formacie ISO 8601 (RRRR-MM-DD)');

const languageCode = z
  .string()
  .refine((value) => ISO_639_1.has(value), 'Język musi być kodem ISO 639-1 (np. "pl")');

const currencyCode = z
  .string()
  .refine((value) => ISO_4217.has(value), 'Waluta musi być kodem ISO 4217 (np. "PLN")');

export const documentInfoSchema = z.object({
  fileName: text(255),
  pages: z.number().int().min(1),
  language: languageCode,
  type: z.enum(DOCUMENT_TYPES),
  title: text(300).nullable(),
  date: isoDate.nullable(),
});

export const amountSchema = z.object({
  value: z.number(),
  currency: currencyCode.nullable(),
  context: text(300),
});

export const dateEntrySchema = z.object({
  date: isoDate,
  context: text(300),
});

export const extractionSchema = z.object({
  pagesWithText: z.number().int().min(0),
  pagesWithoutText: z.array(z.number().int().min(1)),
  truncated: z.boolean(),
});

export const analysisSchema = z.object({
  document: documentInfoSchema,
  summary: text(2000).refine((value) => {
    const count = countSentences(value);
    return count >= SUMMARY_SENTENCES.min && count <= SUMMARY_SENTENCES.max;
  }, `Podsumowanie musi mieć od ${SUMMARY_SENTENCES.min} do ${SUMMARY_SENTENCES.max} zdań`),
  keyPoints: z.array(text(400)).min(KEY_POINTS.min).max(KEY_POINTS.max),
  entities: z.object({
    organizations: z.array(text(200)),
    people: z.array(text(200)),
  }),
  amounts: z.array(amountSchema),
  dates: z.array(dateEntrySchema),
  keywords: z.array(text(80)).max(MAX_KEYWORDS),
  extraction: extractionSchema.optional(),
});

export type Analysis = z.infer<typeof analysisSchema>;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];
export type Extraction = z.infer<typeof extractionSchema>;

export type ValidationResult =
  { success: true; data: Analysis } | { success: false; issues: string[] };

/** Validates unknown input and returns human-readable issue paths on failure. */
export function validateAnalysis(input: unknown): ValidationResult {
  const parsed = analysisSchema.safeParse(input);
  if (parsed.success) return { success: true, data: parsed.data };
  return {
    success: false,
    issues: parsed.error.issues.map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join('.') : '(root)';
      return `${path}: ${issue.message}`;
    }),
  };
}

/**
 * JSON Schema handed to the LLM (structured output). `extraction`,
 * `fileName` and `pages` come from the file itself, so the model is not asked
 * for them. Facts (entities, amounts, dates) come before `summary` so the
 * model writes the summary after extracting them; the final result keeps the
 * field order of `analysisSchema` (built by `normalizeAnalysis`).
 */
export const modelOutputJsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['document', 'entities', 'amounts', 'dates', 'summary', 'keyPoints', 'keywords'],
  properties: {
    document: {
      type: 'object',
      additionalProperties: false,
      required: ['language', 'type', 'title', 'date'],
      properties: {
        language: { type: 'string', description: 'ISO 639-1 code of the document language' },
        type: { type: 'string', enum: [...DOCUMENT_TYPES] },
        title: { type: ['string', 'null'] },
        date: {
          type: ['string', 'null'],
          description: 'Main document date (signing/issue) as YYYY-MM-DD, or null',
        },
      },
    },
    entities: {
      type: 'object',
      additionalProperties: false,
      required: ['organizations', 'people'],
      properties: {
        organizations: { type: 'array', items: { type: 'string' } },
        people: { type: 'array', items: { type: 'string' } },
      },
    },
    amounts: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['value', 'currency', 'context'],
        properties: {
          value: { type: 'number' },
          currency: { type: ['string', 'null'], description: 'ISO 4217 code' },
          context: { type: 'string' },
        },
      },
    },
    dates: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['date', 'context'],
        properties: {
          date: { type: 'string', description: 'YYYY-MM-DD' },
          context: { type: 'string' },
        },
      },
    },
    summary: { type: 'string', description: '3-5 sentences in the document language' },
    keyPoints: { type: 'array', items: { type: 'string' }, minItems: 3, maxItems: 7 },
    keywords: { type: 'array', items: { type: 'string' }, maxItems: MAX_KEYWORDS },
  },
} as const;
