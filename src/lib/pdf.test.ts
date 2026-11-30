// @vitest-environment node
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { makePdf } from '../test/makePdf';
import {
  MAX_FILE_BYTES,
  checkFileBasics,
  hasPdfSignature,
  readPageTexts,
  selectPageText,
} from './pdf';
import type { PdfDocumentLike } from './pdf';

async function loadPages(bytes: Uint8Array): Promise<string[]> {
  const doc = await getDocument({ data: bytes }).promise;
  try {
    return await readPageTexts(doc);
  } finally {
    await doc.destroy();
  }
}

describe('checkFileBasics', () => {
  it('accepts PDFs up to 10 MB', () => {
    expect(checkFileBasics({ name: 'a.pdf', size: 1000, type: 'application/pdf' })).toBeNull();
    expect(checkFileBasics({ name: 'A.PDF', size: MAX_FILE_BYTES, type: '' })).toBeNull();
  });

  it('rejects other types, empty and oversized files', () => {
    expect(checkFileBasics({ name: 'a.docx', size: 10, type: 'application/msword' })?.code).toBe(
      'not-pdf',
    );
    expect(checkFileBasics({ name: 'a.pdf', size: 0, type: 'application/pdf' })?.code).toBe(
      'empty-file',
    );
    expect(
      checkFileBasics({ name: 'a.pdf', size: MAX_FILE_BYTES + 1, type: 'application/pdf' })?.code,
    ).toBe('too-large');
  });
});

describe('hasPdfSignature', () => {
  it('detects the %PDF- header', () => {
    expect(hasPdfSignature(makePdf(['x']))).toBe(true);
    expect(hasPdfSignature(new TextEncoder().encode('hello world'))).toBe(false);
  });
});

describe('selectPageText', () => {
  it('reports pages without a text layer', () => {
    const result = selectPageText([
      'Strona pierwsza z tekstem umowy.',
      '   ',
      'Trzecia strona tekstu.',
    ]);
    expect(result.pages.map((p) => p.page)).toEqual([1, 3]);
    expect(result.pagesWithoutText).toEqual([2]);
    expect(result.truncated).toBe(false);
  });

  it('truncates long documents and remembers the last included page', () => {
    const page = 'a'.repeat(800);
    const result = selectPageText([page, page, page], 1500);
    expect(result.truncated).toBe(true);
    expect(result.charCount).toBeLessThanOrEqual(1500);
    expect(result.lastIncludedPage).toBe(2);
  });
});

describe('PDF.js extraction on generated fixtures', () => {
  it('reads text per page and detects an empty (scan-like) page', async () => {
    const bytes = makePdf([
      'Service agreement no 1/2026\nSigned on 2026-01-15.',
      '',
      'Fee: 1000 EUR per month.',
    ]);
    const pages = await loadPages(bytes);
    expect(pages).toHaveLength(3);
    expect(pages[0]).toContain('Service agreement');
    const selection = selectPageText(pages);
    expect(selection.pagesWithoutText).toEqual([2]);
    expect(selection.pages.map((p) => p.page)).toEqual([1, 3]);
  });

  it('fails on corrupted bytes', async () => {
    const bytes = new TextEncoder().encode('%PDF-1.4\nthis is not really a pdf');
    await expect(getDocument({ data: bytes }).promise).rejects.toMatchObject({
      name: 'InvalidPDFException',
    });
  });
});

/**
 * Safari's ReadableStream has no Symbol.asyncIterator, so `for await` over a
 * PDF.js text stream throws there. Emulate that by removing the iterator.
 */
function streamWithoutAsyncIterator(chunks: unknown[]): ReadableStream {
  const stream = new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
  Object.defineProperty(stream, Symbol.asyncIterator, { value: undefined });
  return stream;
}

describe('readPageTexts with streams lacking Symbol.asyncIterator (Safari)', () => {
  it('reads every chunk via getReader() and detects empty pages', async () => {
    const pages: unknown[][] = [
      [
        { items: [{ str: 'Umowa serwisowa', hasEOL: true }], styles: {}, lang: 'pl' },
        { items: [{ str: 'Strona pierwsza z treścią.', hasEOL: false }], styles: {}, lang: null },
      ],
      [{ items: [], styles: {}, lang: null }],
      [{ items: [{ type: 'beginMarkedContent' }, { str: 'Trzecia strona tekstu.' }] }],
    ];
    const streams: ReadableStream[] = [];
    const doc: PdfDocumentLike = {
      numPages: pages.length,
      getPage: (pageNumber) => {
        const stream = streamWithoutAsyncIterator(pages[pageNumber - 1] ?? []);
        streams.push(stream);
        return Promise.resolve({ streamTextContent: () => stream });
      },
    };

    // Guard: the old `for await` path really fails on such a stream.
    const probe = streamWithoutAsyncIterator([]) as unknown as AsyncIterable<unknown>;
    const iterateWithForAwait = async () => {
      const seen: unknown[] = [];
      for await (const chunk of probe) seen.push(chunk);
      return seen;
    };
    await expect(iterateWithForAwait()).rejects.toThrow(TypeError);

    const texts = await readPageTexts(doc);
    expect(texts).toEqual([
      'Umowa serwisowa\nStrona pierwsza z treścią.',
      '',
      'Trzecia strona tekstu.',
    ]);
    expect(selectPageText(texts).pagesWithoutText).toEqual([2]);
    expect(streams.every((stream) => !stream.locked)).toBe(true);
  });
});
