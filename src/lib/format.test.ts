import { describe, expect, it } from 'vitest';
import { formatIsoDate, pluralPages } from './format';

describe('format helpers', () => {
  it('uses correct Polish plurals for pages', () => {
    expect([1, 2, 4, 5, 12, 13, 22, 25].map(pluralPages)).toEqual([
      'strona',
      'strony',
      'strony',
      'stron',
      'stron',
      'stron',
      'strony',
      'stron',
    ]);
  });

  it('formats full ISO dates for display only', () => {
    expect(formatIsoDate('2026-03-12')).toBe('12.03.2026');
    expect(formatIsoDate('2026-03')).toBe('2026-03');
  });
});
