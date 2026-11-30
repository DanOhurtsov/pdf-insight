/**
 * In-browser PDF reading with PDF.js. Only the extracted text (never the file)
 * leaves the browser.
 */

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
/** Upper bound for text sent to the API (also enforced server-side). */
export const MAX_TEXT_CHARS = 60_000;
/** A page with fewer non-whitespace characters is treated as having no text layer. */
export const MIN_PAGE_CHARS = 20;

export type PdfErrorCode =
  'not-pdf' | 'too-large' | 'empty-file' | 'password' | 'corrupted' | 'no-text' | 'unknown';

export class PdfError extends Error {
  readonly code: PdfErrorCode;

  constructor(code: PdfErrorCode, message: string) {
    super(message);
    this.name = 'PdfError';
    this.code = code;
  }
}

export interface PageText {
  page: number;
  text: string;
}

export interface ExtractedPdf {
  fileName: string;
  fileSize: number;
  pageCount: number;
  /** Pages with a usable text layer, possibly cut to MAX_TEXT_CHARS. */
  pages: PageText[];
  pagesWithoutText: number[];
  /** True when some text was dropped to respect MAX_TEXT_CHARS. */
  truncated: boolean;
  /** Last page (1-based) whose text was (at least partially) included. */
  lastIncludedPage: number;
  charCount: number;
}

interface FileLike {
  name: string;
  size: number;
  type: string;
}

/** Cheap checks done before reading the file contents. */
export function checkFileBasics(file: FileLike): PdfError | null {
  const looksLikePdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  if (!looksLikePdf) {
    return new PdfError('not-pdf', 'Wybrany plik nie jest dokumentem PDF.');
  }
  if (file.size === 0) {
    return new PdfError('empty-file', 'Plik jest pusty (0 bajtów).');
  }
  if (file.size > MAX_FILE_BYTES) {
    return new PdfError('too-large', 'Plik jest za duży. Maksymalny rozmiar to 10 MB.');
  }
  return null;
}

/** Real PDFs start with "%PDF-" (spec allows it within the first 1024 bytes). */
export function hasPdfSignature(bytes: Uint8Array): boolean {
  const head = bytes.subarray(0, 1024);
  const signature = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-
  outer: for (let i = 0; i <= head.length - signature.length; i++) {
    for (let j = 0; j < signature.length; j++) {
      if (head[i + j] !== signature[j]) continue outer;
    }
    return true;
  }
  return false;
}

export function countVisibleChars(text: string): number {
  return text.replace(/\s/g, '').length;
}

/** Splits raw per-page text into readable pages, empty pages and a size-capped selection. */
export function selectPageText(
  rawPages: string[],
  maxChars = MAX_TEXT_CHARS,
): Pick<
  ExtractedPdf,
  'pages' | 'pagesWithoutText' | 'truncated' | 'lastIncludedPage' | 'charCount'
> {
  const pages: PageText[] = [];
  const pagesWithoutText: number[] = [];
  let charCount = 0;
  let truncated = false;
  let lastIncludedPage = 0;

  rawPages.forEach((raw, index) => {
    const page = index + 1;
    const text = raw
      .replace(/[ \t\u00a0]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    if (countVisibleChars(text) < MIN_PAGE_CHARS) {
      pagesWithoutText.push(page);
      return;
    }
    if (truncated) return;
    const remaining = maxChars - charCount;
    if (text.length > remaining) {
      truncated = true;
      if (remaining > 500) {
        pages.push({ page, text: text.slice(0, remaining) });
        charCount += remaining;
        lastIncludedPage = page;
      }
      return;
    }
    pages.push({ page, text });
    charCount += text.length;
    lastIncludedPage = page;
  });

  return { pages, pagesWithoutText, truncated, lastIncludedPage, charCount };
}

interface TextStreamReader {
  read(): Promise<{ done: boolean; value?: unknown }>;
  releaseLock?: () => void;
}

export interface PdfPageLike {
  streamTextContent(): { getReader(): TextStreamReader };
  cleanup?: () => unknown;
}

export interface PdfDocumentLike {
  numPages: number;
  getPage(pageNumber: number): Promise<PdfPageLike>;
}

function itemText(item: object): string {
  const str = 'str' in item && typeof item.str === 'string' ? item.str : '';
  const eol = 'hasEOL' in item && item.hasEOL === true ? '\n' : '';
  return str + eol;
}

/**
 * Reads a page's text items chunk by chunk with an explicit stream reader.
 * PDF.js `getTextContent()` iterates the stream with `for await`, which fails
 * in Safari because its ReadableStream has no `Symbol.asyncIterator`.
 */
export async function readTextItems(page: PdfPageLike): Promise<object[]> {
  const reader = page.streamTextContent().getReader();
  const items: object[] = [];
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (typeof value === 'object' && value !== null && 'items' in value) {
        const chunk: unknown = value.items;
        if (!Array.isArray(chunk)) continue;
        for (const item of chunk as unknown[]) {
          if (typeof item === 'object' && item !== null) items.push(item);
        }
      }
    }
  } finally {
    reader.releaseLock?.();
  }
  return items;
}

export async function readPageTexts(doc: PdfDocumentLike): Promise<string[]> {
  const texts: string[] = [];
  for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber++) {
    const page = await doc.getPage(pageNumber);
    const items = await readTextItems(page);
    texts.push(items.map(itemText).join(''));
    page.cleanup?.();
  }
  return texts;
}

function mapPdfJsError(error: unknown): PdfError {
  const name = error instanceof Error ? error.name : '';
  if (name === 'PasswordException') {
    return new PdfError(
      'password',
      'Plik jest zabezpieczony hasłem. Usuń zabezpieczenie i spróbuj ponownie.',
    );
  }
  if (
    name === 'InvalidPDFException' ||
    name === 'FormatError' ||
    name === 'UnknownErrorException'
  ) {
    return new PdfError('corrupted', 'Plik PDF jest uszkodzony lub ma nieprawidłową strukturę.');
  }
  return new PdfError('unknown', 'Nie udało się odczytać pliku PDF.');
}

export async function extractPdf(file: File): Promise<ExtractedPdf> {
  const basicError = checkFileBasics(file);
  if (basicError) throw basicError;

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!hasPdfSignature(bytes)) {
    throw new PdfError(
      'not-pdf',
      'Plik ma rozszerzenie PDF, ale jego zawartość nie jest dokumentem PDF.',
    );
  }

  const pdfjs = await import('pdfjs-dist');
  const { default: workerSrc } = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;

  const loadingTask = pdfjs.getDocument({ data: bytes });
  try {
    const doc = await loadingTask.promise.catch((error: unknown) => {
      throw mapPdfJsError(error);
    });
    const rawPages = await readPageTexts(doc).catch((error: unknown) => {
      throw mapPdfJsError(error);
    });
    const selection = selectPageText(rawPages);
    if (selection.pages.length === 0) {
      throw new PdfError(
        'no-text',
        'Dokument nie zawiera warstwy tekstowej (np. jest skanem) albo jest pusty. Analiza wymaga PDF z tekstem.',
      );
    }
    return {
      fileName: file.name,
      fileSize: file.size,
      pageCount: doc.numPages,
      ...selection,
    };
  } finally {
    void loadingTask.destroy();
  }
}
