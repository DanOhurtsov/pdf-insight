import { describe, expect, it } from 'vitest';
import { countSentences, splitSentences } from './sentences';

describe('splitSentences', () => {
  it('splits simple sentences', () => {
    expect(splitSentences('Pierwsze zdanie. Drugie zdanie! Trzecie?')).toEqual([
      'Pierwsze zdanie.',
      'Drugie zdanie!',
      'Trzecie?',
    ]);
  });

  it('does not split on Polish abbreviations and initials', () => {
    const text =
      'Umowę zawarto z firmą Przykład sp. z o.o. zarejestrowaną przy ul. Portowej 1. Podpisał ją A. Nowak, m.in. w imieniu zarządu.';
    expect(countSentences(text)).toBe(2);
  });

  it('treats "r." followed by a capital letter as the end of a sentence', () => {
    expect(countSentences('Umowę zawarto 12 marca 2026 r. Obowiązuje 24 miesiące.')).toBe(2);
  });

  it('does not split inside dates and decimal numbers', () => {
    expect(countSentences('Termin to 05.06.2026 i kwota 1.5 mln zł. Koniec.')).toBe(2);
  });

  it('handles empty input', () => {
    expect(countSentences('   ')).toBe(0);
  });

  it('works for English text', () => {
    expect(countSentences('This is a report. It covers Q1, e.g. sales. Revenue grew.')).toBe(3);
  });
});
