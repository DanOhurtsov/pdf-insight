import { describe, expect, it } from 'vitest';
import { sampleAnalysis } from '../test/fixtures';
import { analysisSchema, validateAnalysis } from './schema';
import { isIsoDate } from './iso';

describe('analysisSchema', () => {
  it('accepts the example result from the brief', () => {
    expect(validateAnalysis(sampleAnalysis()).success).toBe(true);
  });

  it('accepts null/[] for missing information', () => {
    const value = sampleAnalysis();
    value.document.title = null;
    value.document.date = null;
    value.amounts = [];
    value.dates = [];
    value.keywords = [];
    value.entities = { organizations: [], people: [] };
    expect(validateAnalysis(value).success).toBe(true);
  });

  it('keeps unknown extra fields out but does not fail on them (fields may be added)', () => {
    const parsed = analysisSchema.parse({ ...sampleAnalysis(), extra: 1 });
    expect(parsed).not.toHaveProperty('extra');
  });

  it('accepts the optional extraction block', () => {
    const value = {
      ...sampleAnalysis(),
      extraction: { pagesWithText: 3, pagesWithoutText: [4], truncated: false },
    };
    expect(validateAnalysis(value).success).toBe(true);
  });

  it.each([
    ['document', (v: Record<string, unknown>) => delete v.document],
    ['summary', (v: Record<string, unknown>) => delete v.summary],
    ['keyPoints', (v: Record<string, unknown>) => delete v.keyPoints],
    ['entities', (v: Record<string, unknown>) => delete v.entities],
    ['amounts', (v: Record<string, unknown>) => delete v.amounts],
    ['dates', (v: Record<string, unknown>) => delete v.dates],
    ['keywords', (v: Record<string, unknown>) => delete v.keywords],
  ])('rejects a result without "%s"', (field, mutate) => {
    const value = sampleAnalysis() as unknown as Record<string, unknown>;
    mutate(value);
    const result = validateAnalysis(value);
    expect(result.success).toBe(false);
    if (!result.success) expect(result.issues.join('\n')).toContain(field);
  });

  it('rejects unsupported document types', () => {
    const value = sampleAnalysis() as unknown as { document: { type: string } };
    value.document.type = 'contract';
    expect(validateAnalysis(value).success).toBe(false);
  });

  it('requires ISO 639-1 language codes', () => {
    for (const language of ['pol', 'PL', 'polski', 'xx']) {
      const value = sampleAnalysis();
      value.document.language = language;
      expect(validateAnalysis(value).success, language).toBe(false);
    }
  });

  it('requires ISO 4217 currency codes', () => {
    for (const currency of ['zł', 'pln', 'EURO', 'ABC']) {
      const value = sampleAnalysis();
      value.amounts = [{ value: 1, currency, context: 'x' }];
      expect(validateAnalysis(value).success, currency).toBe(false);
    }
  });

  it('requires ISO 8601 dates', () => {
    for (const date of ['05.06.2026', '2026-13-01', '2026-02-30', 'marzec 2026']) {
      const value = sampleAnalysis();
      value.dates = [{ date, context: 'x' }];
      expect(validateAnalysis(value).success, date).toBe(false);
    }
  });

  it('enforces 3–5 sentences in the summary', () => {
    const tooShort = sampleAnalysis();
    tooShort.summary = 'Jedno zdanie. Drugie zdanie.';
    expect(validateAnalysis(tooShort).success).toBe(false);

    const tooLong = sampleAnalysis();
    tooLong.summary = 'A jest. B jest. C jest. D jest. E jest. F jest.';
    expect(validateAnalysis(tooLong).success).toBe(false);
  });

  it('enforces 3–7 key points', () => {
    const value = sampleAnalysis();
    value.keyPoints = ['a', 'b'];
    expect(validateAnalysis(value).success).toBe(false);
    value.keyPoints = ['1', '2', '3', '4', '5', '6', '7', '8'];
    expect(validateAnalysis(value).success).toBe(false);
  });

  it('rejects non-numeric amounts and empty strings', () => {
    const value = sampleAnalysis() as unknown as { amounts: unknown[]; keywords: string[] };
    value.amounts = [{ value: '12 500', currency: 'PLN', context: 'x' }];
    expect(validateAnalysis(value).success).toBe(false);
    const empty = sampleAnalysis();
    empty.keywords = [''];
    expect(validateAnalysis(empty).success).toBe(false);
  });
});

describe('isIsoDate', () => {
  it('accepts full and reduced-precision ISO 8601 dates', () => {
    expect(isIsoDate('2026-06-05')).toBe(true);
    expect(isIsoDate('2024-02-29')).toBe(true);
    expect(isIsoDate('2026-03')).toBe(true);
    expect(isIsoDate('2026')).toBe(true);
  });

  it('rejects impossible dates', () => {
    expect(isIsoDate('2025-02-29')).toBe(false);
    expect(isIsoDate('2026-00-10')).toBe(false);
  });
});
