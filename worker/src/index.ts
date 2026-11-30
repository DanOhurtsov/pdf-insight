import { MAX_REQUEST_BYTES, analyzeRequestSchema } from '../../src/lib/contract';
import type { AnalyzeResponse, ApiErrorCode } from '../../src/lib/contract';
import { AnalysisError, analyzeDocument, createWorkersAiRunner } from './analyze';
import type { AiBinding, ModelRunner } from './analyze';
import { WindowLimiter } from './rateLimit';

/**
 * PDF Insight API proxy (Cloudflare Worker).
 * - POST /analyze  → validated LLM analysis of extracted PDF text
 * - GET  /health   → liveness probe
 * Document text and secrets are never logged.
 */

interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface Env {
  AI: AiBinding;
  RATE_LIMITER?: RateLimiter;
  /** Comma-separated list of exact origins allowed to call the API. */
  ALLOWED_ORIGINS: string;
  AI_MODEL: string;
  /**
   * Model with a larger context window, used for texts longer than
   * LONG_TEXT_CHARS (the default model's 24k-token window is too small for them).
   */
  AI_MODEL_LONG?: string;
  /** Per-attempt model timeout in milliseconds (string, from vars). */
  AI_TIMEOUT_MS?: string;
}

export interface Dependencies {
  runModel?: ModelRunner;
  now?: () => number;
  limiter?: WindowLimiter;
}

/** 5 analyses per minute per IP, mirrored by the RATE_LIMITER binding. */
const isolateLimiter = new WindowLimiter(5, 60_000);

const DEFAULT_TIMEOUT_MS = 40_000;

/**
 * ~40k characters of Polish text is ~15k tokens: with the system prompt and
 * the output cap it stays well inside a 24k-token context window.
 */
export const LONG_TEXT_CHARS = 40_000;

export function selectModel(env: Env, chars: number): string {
  const long = env.AI_MODEL_LONG?.trim();
  return chars > LONG_TEXT_CHARS && long ? long : env.AI_MODEL;
}

const ERROR_STATUS: Record<ApiErrorCode, number> = {
  bad_request: 400,
  forbidden_origin: 403,
  not_found: 404,
  payload_too_large: 413,
  rate_limited: 429,
  internal: 500,
  invalid_ai_response: 502,
  ai_unavailable: 503,
  quota_exceeded: 503,
  ai_timeout: 504,
};

function allowedOrigin(request: Request, env: Env): string | null {
  const origin = request.headers.get('Origin');
  if (origin === null) return null;
  const allowed = env.ALLOWED_ORIGINS.split(',')
    .map((value) => value.trim())
    .filter((value) => value.length > 0);
  return allowed.includes(origin) ? origin : null;
}

function baseHeaders(origin: string | null): Headers {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    Vary: 'Origin',
  });
  if (origin !== null) headers.set('Access-Control-Allow-Origin', origin);
  return headers;
}

function json(body: unknown, status: number, origin: string | null, extra?: HeadersInit): Response {
  const headers = baseHeaders(origin);
  if (extra) {
    new Headers(extra).forEach((value, key) => {
      headers.set(key, value);
    });
  }
  return new Response(JSON.stringify(body), { status, headers });
}

function errorResponse(
  code: ApiErrorCode,
  message: string,
  origin: string | null,
  extra?: HeadersInit,
): Response {
  return json({ error: { code, message } }, ERROR_STATUS[code], origin, extra);
}

/** Reads the body while enforcing a byte limit, even without Content-Length. */
async function readBodyLimited(request: Request, limit: number): Promise<string | null> {
  const declared = Number(request.headers.get('Content-Length') ?? '0');
  if (Number.isFinite(declared) && declared > limit) return null;
  if (request.body === null) return '';
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const chunk: ReadableStreamReadResult<unknown> = await reader.read();
    if (chunk.done) break;
    const value = chunk.value;
    if (!(value instanceof Uint8Array)) {
      await reader.cancel();
      return null;
    }
    received += value.byteLength;
    if (received > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const merged = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(merged);
}

function log(entry: Record<string, string | number | boolean>): void {
  console.info(JSON.stringify({ service: 'pdf-insight-api', ...entry }));
}

async function handleAnalyze(
  request: Request,
  env: Env,
  origin: string,
  deps: Dependencies,
): Promise<Response> {
  const now = deps.now ?? Date.now;
  const started = now();

  const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
  const limiter = deps.limiter ?? isolateLimiter;
  const allowed =
    limiter.allow(ip, started) &&
    (env.RATE_LIMITER === undefined || (await env.RATE_LIMITER.limit({ key: ip })).success);
  if (!allowed) {
    log({ event: 'analyze', outcome: 'rate_limited' });
    return errorResponse(
      'rate_limited',
      'Zbyt wiele żądań. Odczekaj minutę i spróbuj ponownie.',
      origin,
      { 'Retry-After': '60' },
    );
  }

  const contentType = request.headers.get('Content-Type') ?? '';
  if (!contentType.toLowerCase().startsWith('application/json')) {
    return errorResponse('bad_request', 'Nieprawidłowy typ treści żądania.', origin);
  }

  const body = await readBodyLimited(request, MAX_REQUEST_BYTES);
  if (body === null) {
    return errorResponse('payload_too_large', 'Tekst dokumentu jest zbyt duży do analizy.', origin);
  }

  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    return errorResponse('bad_request', 'Nieprawidłowy format żądania.', origin);
  }
  const parsed = analyzeRequestSchema.safeParse(payload);
  if (!parsed.success) {
    return errorResponse('bad_request', 'Nieprawidłowe dane żądania.', origin);
  }

  const chars = parsed.data.pages.reduce((sum, page) => sum + page.text.length, 0);
  const model = selectModel(env, chars);
  const runModel = deps.runModel ?? createWorkersAiRunner(env.AI, model);
  const timeout = Number(env.AI_TIMEOUT_MS ?? DEFAULT_TIMEOUT_MS);

  try {
    const { result, attempts, attemptMs } = await analyzeDocument(parsed.data, {
      runModel,
      attemptTimeoutMs: Number.isFinite(timeout) && timeout > 0 ? timeout : DEFAULT_TIMEOUT_MS,
      now,
    });
    const durationMs = now() - started;
    log({
      event: 'analyze',
      outcome: 'ok',
      attempts,
      attemptMs: attemptMs.join(','),
      durationMs,
      chars,
      model,
    });
    const response: AnalyzeResponse = {
      result,
      meta: { model, attempts, durationMs },
    };
    return json(response, 200, origin);
  } catch (error) {
    const durationMs = now() - started;
    if (error instanceof AnalysisError) {
      log({
        event: 'analyze',
        outcome: error.code,
        attempts: error.attempts,
        attemptMs: error.attemptMs.join(','),
        durationMs,
        chars,
        model,
      });
      return errorResponse(error.code, error.message, origin);
    }
    log({ event: 'analyze', outcome: 'internal', durationMs, chars });
    return errorResponse('internal', 'Wystąpił nieoczekiwany błąd serwera.', origin);
  }
}

export async function handleRequest(
  request: Request,
  env: Env,
  deps: Dependencies = {},
): Promise<Response> {
  const url = new URL(request.url);
  const origin = allowedOrigin(request, env);

  if (request.method === 'OPTIONS') {
    if (origin === null) return new Response(null, { status: 403, headers: { Vary: 'Origin' } });
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Max-Age': '86400',
        Vary: 'Origin',
      },
    });
  }

  if (url.pathname === '/health' && request.method === 'GET') {
    return json({ ok: true }, 200, origin);
  }

  if (url.pathname === '/analyze') {
    if (request.method !== 'POST') {
      return errorResponse('bad_request', 'Dozwolona metoda: POST.', origin, { Allow: 'POST' });
    }
    if (origin === null) {
      return errorResponse('forbidden_origin', 'Niedozwolone źródło żądania.', null);
    }
    return handleAnalyze(request, env, origin, deps);
  }

  return errorResponse('not_found', 'Nie znaleziono.', origin);
}

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return handleRequest(request, env);
  },
} satisfies ExportedHandler<Env>;
