import type { AnalyzeRequest } from '../../src/lib/contract';
import { normalizeAnalysis } from '../../src/lib/normalize';
import { modelOutputJsonSchema, validateAnalysis } from '../../src/lib/schema';
import type { Analysis } from '../../src/lib/schema';
import { SYSTEM_PROMPT, buildRepairMessage, buildUserMessage } from './prompt';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/** Minimal surface of the LLM provider, injectable for tests. */
export type ModelRunner = (messages: ChatMessage[], signal: AbortSignal) => Promise<unknown>;

export class AnalysisError extends Error {
  readonly code: 'invalid_ai_response' | 'ai_timeout' | 'ai_unavailable' | 'quota_exceeded';
  readonly attempts: number;

  constructor(code: AnalysisError['code'], message: string, attempts: number) {
    super(message);
    this.name = 'AnalysisError';
    this.code = code;
    this.attempts = attempts;
  }
}

export interface AnalyzeOptions {
  runModel: ModelRunner;
  attemptTimeoutMs: number;
  /** Total number of model calls (1 initial + retries after an invalid answer). */
  maxAttempts?: number;
}

/** Extracts the JSON object from a provider response (object, string, or fenced string). */
export function parseModelOutput(output: unknown): unknown {
  const response =
    typeof output === 'object' && output !== null && 'response' in output
      ? output.response
      : output;
  if (typeof response !== 'string') return response;
  const trimmed = response.trim();
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start === -1 || end <= start) throw new SyntaxError('No JSON object in model output');
  const parsed: unknown = JSON.parse(trimmed.slice(start, end + 1));
  return parsed;
}

async function withTimeout<T>(run: (signal: AbortSignal) => Promise<T>, ms: number): Promise<T> {
  const controller = new AbortController();
  const timeout = new Promise<never>((_, reject) => {
    controller.signal.addEventListener('abort', () => {
      reject(new DOMException('Model call timed out', 'TimeoutError'));
    });
  });
  const timer = setTimeout(() => {
    controller.abort();
  }, ms);
  try {
    return await Promise.race([run(controller.signal), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

function classifyProviderError(error: unknown, attempts: number): AnalysisError {
  if (error instanceof DOMException && error.name === 'TimeoutError') {
    return new AnalysisError(
      'ai_timeout',
      'Model AI nie odpowiedział w wymaganym czasie.',
      attempts,
    );
  }
  const message = error instanceof Error ? error.message : '';
  if (/4006|neurons|quota|daily free allocation/i.test(message)) {
    return new AnalysisError(
      'quota_exceeded',
      'Wyczerpano dzienny limit darmowego API AI. Spróbuj ponownie jutro.',
      attempts,
    );
  }
  return new AnalysisError('ai_unavailable', 'Usługa AI jest chwilowo niedostępna.', attempts);
}

export async function analyzeDocument(
  request: AnalyzeRequest,
  options: AnalyzeOptions,
): Promise<{ result: Analysis; attempts: number }> {
  const maxAttempts = options.maxAttempts ?? 2;
  const messages: ChatMessage[] = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: buildUserMessage(request) },
  ];
  const meta = {
    fileName: request.fileName,
    pages: request.pageCount,
    extraction: {
      pagesWithText: request.pages.length,
      pagesWithoutText: request.pagesWithoutText,
      truncated: request.truncated,
    },
  };

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let output: unknown;
    try {
      output = await withTimeout(
        (signal) => options.runModel(messages, signal),
        options.attemptTimeoutMs,
      );
    } catch (error) {
      throw classifyProviderError(error, attempt);
    }

    let issues: string[];
    let rawText: string;
    try {
      const parsed = parseModelOutput(output);
      rawText = JSON.stringify(parsed);
      const validation = validateAnalysis(normalizeAnalysis(parsed, meta));
      if (validation.success) return { result: validation.data, attempts: attempt };
      issues = validation.issues;
    } catch {
      issues = ['The answer was not a valid JSON object.'];
      rawText = typeof output === 'string' ? output.slice(0, 4000) : '';
    }

    // Ask for a corrected answer once, keeping the original context.
    messages.push({ role: 'assistant', content: rawText });
    messages.push({ role: 'user', content: buildRepairMessage(issues) });
  }

  throw new AnalysisError(
    'invalid_ai_response',
    'Model AI zwrócił odpowiedź niezgodną ze schematem.',
    maxAttempts,
  );
}

/**
 * Narrow view of the Workers AI binding. The generated `Ai` type is a large
 * per-model overload set; this keeps the call site typed without casts.
 */
export interface AiBinding {
  run(model: string, inputs: Record<string, unknown>): Promise<unknown>;
}

export function createWorkersAiRunner(ai: AiBinding, model: string): ModelRunner {
  return async (messages) =>
    ai.run(model, {
      messages,
      response_format: { type: 'json_schema', json_schema: modelOutputJsonSchema },
      max_tokens: 2500,
      temperature: 0.1,
    });
}
