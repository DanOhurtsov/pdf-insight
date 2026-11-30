import { validateAnalysis } from './schema';
import type { Analysis } from './schema';

export function toJson(result: Analysis): string {
  return `${JSON.stringify(result, null, 2)}\n`;
}

/** "Umowa 7/2025.pdf" → "Umowa-7-2025.insight.json" */
export function jsonFileName(pdfName: string): string {
  const base = pdfName
    .replace(/\.pdf$/i, '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w.-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${base.length > 0 ? base : 'dokument'}.insight.json`;
}

/** Re-validates before export so a downloaded file is always schema-compliant. */
export function downloadJson(result: Analysis): void {
  const validation = validateAnalysis(result);
  if (!validation.success) {
    throw new Error('Wynik nie jest zgodny ze schematem — eksport zablokowany.');
  }
  const blob = new Blob([toJson(validation.data)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = jsonFileName(validation.data.document.fileName);
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}
