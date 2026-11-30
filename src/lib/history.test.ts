import { beforeEach, describe, expect, it } from 'vitest';
import { sampleAnalysis } from '../test/fixtures';
import { HISTORY_KEY, HISTORY_LIMIT, addToHistory, clearHistory, loadHistory } from './history';

describe('history', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('stores the newest results first and caps the list', () => {
    for (let i = 0; i < HISTORY_LIMIT + 2; i++) {
      const result = sampleAnalysis();
      result.document.fileName = `plik-${String(i)}.pdf`;
      addToHistory(result, i);
    }
    const entries = loadHistory();
    expect(entries).toHaveLength(HISTORY_LIMIT);
    expect(entries[0]?.result.document.fileName).toBe(`plik-${String(HISTORY_LIMIT + 1)}.pdf`);
  });

  it('drops entries that no longer match the schema', () => {
    localStorage.setItem(
      HISTORY_KEY,
      JSON.stringify([
        { id: 'a', savedAt: 'x', durationMs: null, result: { summary: 'zepsute' } },
        { id: 'b', savedAt: 'x', durationMs: 5, result: sampleAnalysis() },
      ]),
    );
    expect(loadHistory().map((entry) => entry.id)).toEqual(['b']);
  });

  it('survives corrupted storage and can be cleared', () => {
    localStorage.setItem(HISTORY_KEY, '{not json');
    expect(loadHistory()).toEqual([]);
    addToHistory(sampleAnalysis(), null);
    clearHistory();
    expect(loadHistory()).toEqual([]);
  });
});
