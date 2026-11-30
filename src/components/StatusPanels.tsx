import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { formatBytes } from '../lib/format';
import type { ExtractedPdf } from '../lib/pdf';
import { ExtractionNotice } from './ExtractionNotice';

function useFocusOnMount<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return ref;
}

export function ReadyPanel({
  doc,
  onAnalyze,
  onReset,
}: {
  doc: ExtractedPdf;
  onAnalyze: () => void;
  onReset: () => void;
}) {
  const headingRef = useFocusOnMount<HTMLHeadingElement>();
  const readablePages = doc.pageCount - doc.pagesWithoutText.length;
  return (
    <section className="card" aria-labelledby="ready-heading">
      <p className="eyebrow">Krok 2 · Tekst odczytany</p>
      <h2 id="ready-heading" ref={headingRef} tabIndex={-1} className="break">
        {doc.fileName}
      </h2>
      <p className="muted">
        {formatBytes(doc.fileSize)} · {doc.pageCount} {doc.pageCount === 1 ? 'strona' : 'stron(y)'}{' '}
        · tekst na {readablePages} z {doc.pageCount} · {doc.charCount.toLocaleString('pl-PL')}{' '}
        znaków
      </p>
      <ExtractionNotice
        pageCount={doc.pageCount}
        pagesWithoutText={doc.pagesWithoutText}
        truncated={doc.truncated}
        lastIncludedPage={doc.lastIncludedPage}
      />
      <div className="notice notice--info" id="ai-consent">
        <strong className="notice__title">Zanim rozpoczniesz analizę</strong>
        Wyodrębniony tekst dokumentu (nie sam plik) zostanie wysłany do zewnętrznego dostawcy AI —
        Cloudflare Workers AI — w celu wygenerowania podsumowania. Aplikacja nie zapisuje treści
        dokumentu na serwerze. Nie wysyłaj dokumentów, których nie możesz udostępnić.
      </div>
      <div className="actions">
        <button
          type="button"
          className="button button--primary button--large"
          onClick={onAnalyze}
          aria-describedby="ai-consent"
        >
          Analizuj dokument
        </button>
        <button type="button" className="button" onClick={onReset}>
          Wybierz inny plik
        </button>
      </div>
    </section>
  );
}

export function ProgressPanel({
  title,
  detail,
  startedAt,
  onCancel,
}: {
  title: string;
  detail: string;
  startedAt?: number;
  onCancel?: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (startedAt === undefined) return;
    const id = setInterval(() => {
      setNow(Date.now());
    }, 250);
    return () => {
      clearInterval(id);
    };
  }, [startedAt]);
  const elapsed = startedAt === undefined ? null : Math.max(0, (now - startedAt) / 1000);

  return (
    <section className="card progress" aria-busy="true" aria-labelledby="progress-heading">
      <div className="spinner" aria-hidden="true" />
      <div>
        <h2 id="progress-heading" className="progress__title">
          {title}
        </h2>
        <p className="muted">{detail}</p>
        {elapsed !== null && (
          <p className="progress__timer" aria-hidden="true">
            {elapsed.toFixed(0)} s
          </p>
        )}
      </div>
      {onCancel && (
        <button type="button" className="button" onClick={onCancel}>
          Anuluj
        </button>
      )}
    </section>
  );
}

export function ErrorPanel({
  title,
  message,
  children,
}: {
  title: string;
  message: string;
  children: ReactNode;
}) {
  const headingRef = useFocusOnMount<HTMLHeadingElement>();
  return (
    <section className="card card--error" role="alert" aria-labelledby="error-heading">
      <h2 id="error-heading" ref={headingRef} tabIndex={-1}>
        {title}
      </h2>
      <p>{message}</p>
      <div className="actions">{children}</div>
    </section>
  );
}
