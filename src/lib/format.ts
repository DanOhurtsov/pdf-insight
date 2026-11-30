import type { DocumentType } from './schema';

export const DOCUMENT_TYPE_LABELS: Record<DocumentType, string> = {
  faktura: 'Faktura',
  umowa: 'Umowa',
  oferta: 'Oferta',
  raport: 'Raport',
  inne: 'Inny dokument',
};

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

export function formatLanguage(code: string): string {
  try {
    const name = new Intl.DisplayNames(['pl'], { type: 'language' }).of(code);
    return name !== undefined && name !== code ? `${name} (${code})` : code;
  } catch {
    return code;
  }
}

export function formatAmount(value: number, currency: string | null): string {
  if (currency !== null) {
    try {
      return new Intl.NumberFormat('pl-PL', {
        style: 'currency',
        currency,
        maximumFractionDigits: 2,
      }).format(value);
    } catch {
      // Unknown to Intl — fall back to the plain number + code.
    }
  }
  const number = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 2 }).format(value);
  return currency === null ? number : `${number} ${currency}`;
}

/** Shows full ISO dates as DD.MM.RRRR; reduced-precision dates stay as-is. */
export function formatIsoDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return value;
  const [, year, month, day] = match;
  return `${day ?? ''}.${month ?? ''}.${year ?? ''}`;
}

export function formatPageList(pages: number[]): string {
  return pages.join(', ');
}

export function formatSeconds(ms: number): string {
  return `${(ms / 1000).toFixed(1).replace('.', ',')} s`;
}
