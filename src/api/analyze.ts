import { analyzeResponseSchema, apiErrorSchema } from '../lib/contract';
import type { AnalyzeRequest, AnalyzeResponse, ApiErrorCode } from '../lib/contract';
import type { ExtractedPdf } from '../lib/pdf';

export type ClientErrorCode = ApiErrorCode | 'network' | 'timeout' | 'config' | 'invalid_response';

export class ApiError extends Error {
  readonly code: ClientErrorCode;

  constructor(code: ClientErrorCode, message: string) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
  }
}

/** Whole-request timeout: covers the API's own retry after an invalid AI answer. */
export const REQUEST_TIMEOUT_MS = 70_000;

export function toAnalyzeRequest(doc: ExtractedPdf): AnalyzeRequest {
  return {
    fileName: doc.fileName,
    pageCount: doc.pageCount,
    pages: doc.pages,
    pagesWithoutText: doc.pagesWithoutText,
    truncated: doc.truncated,
  };
}

const STATUS_MESSAGES: Partial<Record<number, string>> = {
  413: 'Tekst dokumentu jest zbyt duży do analizy.',
  429: 'Zbyt wiele żądań. Odczekaj minutę i spróbuj ponownie.',
  502: 'Model AI zwrócił niepoprawną odpowiedź.',
  503: 'Usługa AI jest chwilowo niedostępna.',
  504: 'Analiza trwała zbyt długo.',
};

interface RequestOptions {
  signal?: AbortSignal;
  baseUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export async function requestAnalysis(
  doc: ExtractedPdf,
  options: RequestOptions = {},
): Promise<AnalyzeResponse> {
  const baseUrl = (options.baseUrl ?? import.meta.env.VITE_API_URL ?? '').replace(/\/+$/, '');
  if (baseUrl.length === 0) {
    throw new ApiError('config', 'Brak konfiguracji adresu API (VITE_API_URL).');
  }
  const fetchImpl = options.fetchImpl ?? fetch;

  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new DOMException('Request timed out', 'TimeoutError'));
  }, options.timeoutMs ?? REQUEST_TIMEOUT_MS);
  const abortFromCaller = () => {
    controller.abort();
  };
  options.signal?.addEventListener('abort', abortFromCaller, { once: true });

  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl}/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(toAnalyzeRequest(doc)),
      signal: controller.signal,
    });
  } catch (error) {
    const reason: unknown = controller.signal.reason;
    if (reason instanceof DOMException && reason.name === 'TimeoutError')
      throw new ApiError('timeout', 'Analiza trwała zbyt długo. Spróbuj ponownie.');
    if (options.signal?.aborted === true) throw error;
    throw new ApiError(
      'network',
      'Brak połączenia z serwerem analizy. Sprawdź połączenie z internetem i spróbuj ponownie.',
    );
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', abortFromCaller);
  }

  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    const parsedError = apiErrorSchema.safeParse(body);
    if (parsedError.success) {
      throw new ApiError(parsedError.data.error.code, parsedError.data.error.message);
    }
    throw new ApiError(
      'internal',
      STATUS_MESSAGES[response.status] ?? `Serwer zwrócił błąd (${response.status}).`,
    );
  }

  // Validate before anything is displayed or exported.
  const parsed = analyzeResponseSchema.safeParse(body);
  if (!parsed.success) {
    throw new ApiError(
      'invalid_response',
      'Odpowiedź serwera nie jest zgodna ze schematem wyniku.',
    );
  }
  return parsed.data;
}
