import { z } from 'zod';
import { analysisSchema } from './schema';

/** HTTP contract between the SPA and the API proxy (shared by both sides). */

export const MAX_REQUEST_TEXT_CHARS = 60_000;
export const MAX_REQUEST_BYTES = 256 * 1024;
export const MAX_PAGES = 2000;

export const analyzeRequestSchema = z
  .object({
    fileName: z.string().trim().min(1).max(255),
    pageCount: z.number().int().min(1).max(MAX_PAGES),
    pages: z
      .array(
        z.object({
          page: z.number().int().min(1).max(MAX_PAGES),
          text: z.string().min(1),
        }),
      )
      .min(1)
      .max(MAX_PAGES),
    pagesWithoutText: z.array(z.number().int().min(1).max(MAX_PAGES)).max(MAX_PAGES),
    truncated: z.boolean(),
  })
  .refine(
    (value) =>
      value.pages.reduce((sum, page) => sum + page.text.length, 0) <= MAX_REQUEST_TEXT_CHARS,
    { error: `Tekst dokumentu przekracza ${MAX_REQUEST_TEXT_CHARS} znaków` },
  );

export type AnalyzeRequest = z.infer<typeof analyzeRequestSchema>;

export const API_ERROR_CODES = [
  'bad_request',
  'payload_too_large',
  'forbidden_origin',
  'rate_limited',
  'invalid_ai_response',
  'ai_timeout',
  'ai_unavailable',
  'quota_exceeded',
  'not_found',
  'internal',
] as const;

export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

export const analyzeResponseSchema = z.object({
  result: analysisSchema,
  meta: z.object({
    model: z.string(),
    attempts: z.number().int().min(1),
    durationMs: z.number().min(0),
  }),
});

export type AnalyzeResponse = z.infer<typeof analyzeResponseSchema>;

export const apiErrorSchema = z.object({
  error: z.object({
    code: z.enum(API_ERROR_CODES),
    message: z.string(),
  }),
});
