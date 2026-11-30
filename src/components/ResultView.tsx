import { useEffect, useRef, useState } from 'react';
import { downloadJson, toJson } from '../lib/download';
import {
  DOCUMENT_TYPE_LABELS,
  formatAmount,
  formatIsoDate,
  formatLanguage,
  formatSeconds,
} from '../lib/format';
import type { Analysis } from '../lib/schema';
import { ExtractionNotice } from './ExtractionNotice';

interface ResultViewProps {
  result: Analysis;
  durationMs: number | null;
  lastIncludedPage?: number;
}

function EmptyValue() {
  return <span className="muted">brak danych w dokumencie</span>;
}

export function ResultView({ result, durationMs, lastIncludedPage }: ResultViewProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [exportError, setExportError] = useState<string | null>(null);
  const { document: doc, entities } = result;

  useEffect(() => {
    headingRef.current?.focus();
  }, [result]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(toJson(result));
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
  };

  const download = () => {
    try {
      downloadJson(result);
      setExportError(null);
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'Nie udało się pobrać pliku.');
    }
  };

  return (
    <section className="card result" aria-labelledby="result-heading">
      <header className="result__header">
        <p className="eyebrow">
          {DOCUMENT_TYPE_LABELS[doc.type]}
          {durationMs !== null && <> · analiza {formatSeconds(durationMs)}</>}
        </p>
        <h2 id="result-heading" ref={headingRef} tabIndex={-1} className="result__title">
          {doc.title ?? doc.fileName}
        </h2>
        <dl className="meta-grid">
          <div>
            <dt>Plik</dt>
            <dd className="break">{doc.fileName}</dd>
          </div>
          <div>
            <dt>Strony</dt>
            <dd>{doc.pages}</dd>
          </div>
          <div>
            <dt>Język</dt>
            <dd>{formatLanguage(doc.language)}</dd>
          </div>
          <div>
            <dt>Data dokumentu</dt>
            <dd>{doc.date !== null ? formatIsoDate(doc.date) : <EmptyValue />}</dd>
          </div>
        </dl>
        <div className="actions">
          <button type="button" className="button button--primary" onClick={download}>
            Pobierz JSON
          </button>
          <button type="button" className="button" onClick={() => void copy()}>
            {copyState === 'copied' ? 'Skopiowano' : 'Kopiuj JSON'}
          </button>
          <span className="visually-hidden" role="status">
            {copyState === 'copied'
              ? 'JSON skopiowany do schowka'
              : copyState === 'failed'
                ? 'Nie udało się skopiować JSON'
                : ''}
          </span>
        </div>
        {exportError !== null && (
          <p className="notice notice--error" role="alert">
            {exportError}
          </p>
        )}
      </header>

      {result.extraction && (
        <ExtractionNotice
          pageCount={doc.pages}
          pagesWithoutText={result.extraction.pagesWithoutText}
          truncated={result.extraction.truncated}
          lastIncludedPage={lastIncludedPage}
        />
      )}

      <div className="result__section">
        <h3>Podsumowanie</h3>
        <p className="summary" lang={doc.language}>
          {result.summary}
        </p>
      </div>

      <div className="result__section">
        <h3>Najważniejsze punkty</h3>
        <ul className="bullets" lang={doc.language}>
          {result.keyPoints.map((point) => (
            <li key={point}>{point}</li>
          ))}
        </ul>
      </div>

      <div className="result__grid">
        <div className="result__section">
          <h3>Organizacje</h3>
          {entities.organizations.length > 0 ? (
            <ul className="plain-list">
              {entities.organizations.map((name) => (
                <li key={name}>{name}</li>
              ))}
            </ul>
          ) : (
            <EmptyValue />
          )}
        </div>
        <div className="result__section">
          <h3>Osoby</h3>
          {entities.people.length > 0 ? (
            <ul className="plain-list">
              {entities.people.map((name) => (
                <li key={name}>{name}</li>
              ))}
            </ul>
          ) : (
            <EmptyValue />
          )}
        </div>
      </div>

      <div className="result__section">
        <h3>Kwoty</h3>
        {result.amounts.length > 0 ? (
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Tabela kwot">
            <table>
              <thead>
                <tr>
                  <th scope="col">Kwota</th>
                  <th scope="col">Kontekst</th>
                </tr>
              </thead>
              <tbody lang={doc.language}>
                {result.amounts.map((amount, index) => (
                  <tr key={`${String(amount.value)}-${amount.context}-${String(index)}`}>
                    <td className="num">{formatAmount(amount.value, amount.currency)}</td>
                    <td>{amount.context}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyValue />
        )}
      </div>

      <div className="result__section">
        <h3>Daty</h3>
        {result.dates.length > 0 ? (
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Tabela dat">
            <table>
              <thead>
                <tr>
                  <th scope="col">Data</th>
                  <th scope="col">Kontekst</th>
                </tr>
              </thead>
              <tbody lang={doc.language}>
                {result.dates.map((entry, index) => (
                  <tr key={`${entry.date}-${entry.context}-${String(index)}`}>
                    <td className="num">
                      <time dateTime={entry.date}>{formatIsoDate(entry.date)}</time>
                    </td>
                    <td>{entry.context}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyValue />
        )}
      </div>

      <div className="result__section">
        <h3>Słowa kluczowe</h3>
        {result.keywords.length > 0 ? (
          <ul className="chips" lang={doc.language}>
            {result.keywords.map((keyword) => (
              <li key={keyword} className="chip">
                {keyword}
              </li>
            ))}
          </ul>
        ) : (
          <EmptyValue />
        )}
      </div>

      <details className="json-panel">
        <summary>Podgląd JSON</summary>
        <pre tabIndex={0} aria-label="Wynik w formacie JSON">
          <code>{toJson(result)}</code>
        </pre>
      </details>
    </section>
  );
}
