import { describe, expect, it } from 'vitest';
import { normalizeAnalysis, normalizeCurrency, normalizeDate, parseAmount } from './normalize';
import { validateAnalysis } from './schema';

const meta = { fileName: 'plik.pdf', pages: 3 };

describe('normalizeAnalysis', () => {
  it('fixes formatting and overrides file metadata with known values', () => {
    const raw = {
      document: {
        fileName: 'zmyslony.pdf',
        pages: 99,
        language: 'pl-PL',
        type: 'Umowa',
        title: '  Umowa   serwisowa ',
        date: '12.03.2026',
      },
      summary: 'A jest. B jest. C jest. D jest. E jest. F jest. G jest.',
      keyPoints: ['a', 'A', 'b', 'c', 'd', 'e', 'f', 'g', 'h'],
      entities: { organizations: ['X sp. z o.o.', 'X sp. z o.o.'], people: [] },
      amounts: [{ value: '184 500,00', currency: 'zł', context: 'wdrożenie netto' }],
      dates: [
        { date: '2026-03-12', context: 'podpisanie' },
        { date: '2026-03-12', context: 'podpisanie' },
      ],
      keywords: ['crm', 'CRM', ''],
    };
    const normalized = normalizeAnalysis(raw, {
      ...meta,
      extraction: { pagesWithText: 2, pagesWithoutText: [3], truncated: false },
    });
    const result = validateAnalysis(normalized);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.document).toMatchObject({
      fileName: 'plik.pdf',
      pages: 3,
      language: 'pl',
      type: 'umowa',
      title: 'Umowa serwisowa',
      date: '2026-03-12',
    });
    expect(result.data.summary.split('. ')).toHaveLength(5);
    expect(result.data.keyPoints).toHaveLength(7);
    expect(result.data.entities.organizations).toEqual(['X sp. z o.o.']);
    expect(result.data.amounts).toEqual([
      { value: 184500, currency: 'PLN', context: 'wdrożenie netto' },
    ]);
    expect(result.data.dates).toHaveLength(1);
    expect(result.data.keywords).toEqual(['crm']);
    expect(result.data.extraction?.pagesWithoutText).toEqual([3]);
  });

  it('maps unknown document types to "inne" and "null"-like strings to null', () => {
    const normalized = normalizeAnalysis(
      { document: { type: 'list', title: 'null', date: 'brak', language: 'en' } },
      meta,
    ) as { document: { type: string; title: unknown; date: unknown } };
    expect(normalized.document.type).toBe('inne');
    expect(normalized.document.title).toBeNull();
    expect(normalized.document.date).toBeNull();
  });

  it('leaves non-objects untouched for the validator to reject', () => {
    expect(normalizeAnalysis('oops', meta)).toBe('oops');
  });
});

describe('parseAmount', () => {
  it.each([
    [12500, 12500],
    ['184 500,00', 184500],
    ['8,600.50', 8600.5],
    ['8.600', 8600],
    ['12300', 12300],
    ['1 250 000', 1250000],
    ['0,2', 0.2],
    ['abc', null],
  ])('%s → %s', (input, expected) => {
    expect(parseAmount(input)).toBe(expected);
  });
});

describe('normalizeCurrency / normalizeDate', () => {
  it('maps unambiguous currency aliases', () => {
    expect(normalizeCurrency('zł')).toBe('PLN');
    expect(normalizeCurrency('€')).toBe('EUR');
    expect(normalizeCurrency('usd')).toBe('USD');
    expect(normalizeCurrency(null)).toBeNull();
  });

  it('converts European date formats', () => {
    expect(normalizeDate('1.4.2026')).toBe('2026-04-01');
    expect(normalizeDate('2026-3-5')).toBe('2026-03-05');
    expect(normalizeDate('2026-03')).toBe('2026-03');
    expect(normalizeDate('wkrótce')).toBe('wkrótce');
  });
});
