import { describe, expect, it, vi } from 'vitest';
import type { ExtractedPdf } from '../lib/pdf';
import { sampleAnalysis } from '../test/fixtures';
import { ApiError, requestAnalysis } from './analyze';

const doc: ExtractedPdf = {
  fileName: 'umowa-serwisowa.pdf',
  fileSize: 1234,
  pageCount: 4,
  pages: [{ page: 1, text: 'Treść' }],
  pagesWithoutText: [],
  truncated: false,
  lastIncludedPage: 1,
  charCount: 5,
};

function respond(status: number, body: unknown) {
  return vi.fn<typeof fetch>().mockResolvedValue(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
}

describe('requestAnalysis', () => {
  it('posts the extracted text and returns a validated result', async () => {
    const fetchImpl = respond(200, {
      result: sampleAnalysis(),
      meta: { model: 'm', attempts: 1, durationMs: 100 },
    });
    const response = await requestAnalysis(doc, { baseUrl: 'https://api.test/', fetchImpl });
    expect(response.result.document.type).toBe('umowa');
    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(url).toBe('https://api.test/analyze');
    expect(JSON.parse(typeof init?.body === 'string' ? init.body : '{}')).toMatchObject({
      fileName: doc.fileName,
      pageCount: 4,
    });
  });

  it('rejects a 200 response that does not match the schema', async () => {
    const broken = { ...sampleAnalysis(), summary: 'Za krótko.' };
    const fetchImpl = respond(200, {
      result: broken,
      meta: { model: 'm', attempts: 2, durationMs: 1 },
    });
    await expect(
      requestAnalysis(doc, { baseUrl: 'https://api.test', fetchImpl }),
    ).rejects.toMatchObject({ code: 'invalid_response' });
  });

  it('surfaces API error codes and Polish messages', async () => {
    const fetchImpl = respond(429, {
      error: { code: 'rate_limited', message: 'Zbyt wiele żądań.' },
    });
    const error = await requestAnalysis(doc, { baseUrl: 'https://api.test', fetchImpl }).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ code: 'rate_limited', message: 'Zbyt wiele żądań.' });
  });

  it('maps network failures to a retryable error', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(
      requestAnalysis(doc, { baseUrl: 'https://api.test', fetchImpl }),
    ).rejects.toMatchObject({ code: 'network' });
  });

  it('times out long requests', async () => {
    const fetchImpl = vi.fn<typeof fetch>(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('aborted', 'AbortError'));
          });
        }),
    );
    await expect(
      requestAnalysis(doc, { baseUrl: 'https://api.test', fetchImpl, timeoutMs: 20 }),
    ).rejects.toMatchObject({ code: 'timeout' });
  });

  it('requires VITE_API_URL', async () => {
    await expect(requestAnalysis(doc, { baseUrl: '' })).rejects.toMatchObject({ code: 'config' });
  });
});
