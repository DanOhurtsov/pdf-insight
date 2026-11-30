import { DOCUMENT_TYPE_LABELS } from '../lib/format';
import type { HistoryEntry } from '../lib/history';

interface HistoryListProps {
  entries: HistoryEntry[];
  onOpen: (entry: HistoryEntry) => void;
  onClear: () => void;
}

const dateFormat = new Intl.DateTimeFormat('pl-PL', { dateStyle: 'short', timeStyle: 'short' });

export function HistoryList({ entries, onOpen, onClear }: HistoryListProps) {
  if (entries.length === 0) return null;
  return (
    <section className="card history" aria-labelledby="history-heading">
      <div className="history__header">
        <h2 id="history-heading" className="history__title">
          Ostatnie analizy
        </h2>
        <button type="button" className="button button--small" onClick={onClear}>
          Wyczyść historię
        </button>
      </div>
      <p className="muted history__note">Zapisane tylko w tej przeglądarce.</p>
      <ul className="history__list">
        {entries.map((entry) => (
          <li key={entry.id}>
            <button
              type="button"
              className="history__item"
              onClick={() => {
                onOpen(entry);
              }}
            >
              <span className="history__name">
                {entry.result.document.title ?? entry.result.document.fileName}
              </span>
              <span className="muted history__meta">
                {DOCUMENT_TYPE_LABELS[entry.result.document.type]} ·{' '}
                {entry.result.document.fileName} · {dateFormat.format(new Date(entry.savedAt))}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
