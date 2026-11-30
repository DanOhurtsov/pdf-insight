/**
 * Lightweight sentence splitter used to enforce the "3–5 sentences" rule for
 * summaries. Handles common Polish/English abbreviations so that strings like
 * "ul. Portowa" or "sp. z o.o. zawarła" are not counted as sentence breaks.
 */

const ABBREVIATIONS = new Set([
  // Polish
  'al',
  'art',
  'dr',
  'ds',
  'godz',
  'im',
  'inż',
  'itd',
  'itp',
  'lit',
  'mgr',
  'mies',
  'min',
  'mln',
  'mld',
  'nr',
  'np',
  'ok',
  'pkt',
  'poz',
  'prof',
  'sp',
  'św',
  'tel',
  'tj',
  'tys',
  'tzn',
  'tzw',
  'ul',
  'ust',
  'wg',
  'zał',
  'zob',
  'pl',
  // English
  'e.g',
  'i.e',
  'etc',
  'vs',
  'mr',
  'mrs',
  'ms',
  'no',
  'inc',
  'ltd',
  'co',
  'corp',
  'st',
  'approx',
]);

// Candidate boundary: terminal punctuation (optionally followed by closing
// quotes/brackets), whitespace, then something that can start a sentence.
const BOUNDARY = /[.!?…]+["'”»)\]]*\s+(?=["„«(]?[\p{Lu}\d])/gu;

function isAbbreviationBefore(text: string, punctuationIndex: number): boolean {
  if (text[punctuationIndex] !== '.') return false;
  const before = text.slice(0, punctuationIndex);
  const word = /([\p{L}.]+)$/u.exec(before)?.[1] ?? '';
  const normalized = word.toLowerCase().replace(/^\.+/, '');
  if (normalized.length === 0) return false;
  // Initials ("A. Kowalczyk") and dotted forms ("o.o", "m.in") are abbreviations.
  // Lowercase single letters are not: Polish "2026 r." often ends a sentence.
  if (/^\p{Lu}$/u.test(word)) return true;
  if (normalized.includes('.')) return true;
  return ABBREVIATIONS.has(normalized);
}

export function splitSentences(text: string): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length === 0) return [];
  const sentences: string[] = [];
  let start = 0;
  for (const match of clean.matchAll(BOUNDARY)) {
    const index = match.index;
    if (isAbbreviationBefore(clean, index)) continue;
    const end = index + match[0].trimEnd().length;
    const sentence = clean.slice(start, end).trim();
    if (sentence.length > 0) sentences.push(sentence);
    start = index + match[0].length;
  }
  const rest = clean.slice(start).trim();
  if (rest.length > 0) sentences.push(rest);
  return sentences;
}

export function countSentences(text: string): number {
  return splitSentences(text).length;
}
