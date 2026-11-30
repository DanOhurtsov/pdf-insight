import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, requestAnalysis } from '../api/analyze';
import { PdfError, extractPdf } from '../lib/pdf';
import { addToHistory, clearHistory, loadHistory } from '../lib/history';
import type { HistoryEntry } from '../lib/history';
import type { ExtractedPdf } from '../lib/pdf';
import type { Analysis } from '../lib/schema';
import { HistoryList } from './HistoryList';
import { ResultView } from './ResultView';
import { ErrorPanel, ProgressPanel, ReadyPanel } from './StatusPanels';
import { UploadZone } from './UploadZone';

type AppState =
  | { status: 'idle' }
  | { status: 'reading'; fileName: string }
  | { status: 'ready'; doc: ExtractedPdf }
  | { status: 'analyzing'; doc: ExtractedPdf; startedAt: number }
  | { status: 'result'; doc?: ExtractedPdf; result: Analysis; durationMs: number | null }
  | { status: 'error'; title: string; message: string; doc?: ExtractedPdf };

const STEPS = ['Wgranie PDF', 'Odczyt tekstu', 'Analiza AI', 'Wynik'] as const;

function currentStep(state: AppState): number {
  switch (state.status) {
    case 'idle':
      return 0;
    case 'reading':
      return 1;
    case 'ready':
    case 'analyzing':
      return 2;
    case 'result':
      return 3;
    case 'error':
      return state.doc ? 2 : 0;
  }
}

export function App() {
  const [state, setState] = useState<AppState>({ status: 'idle' });
  const [history, setHistory] = useState<HistoryEntry[]>(() => loadHistory());
  const abortRef = useRef<AbortController | null>(null);

  // Dropping a file outside the drop zone must not navigate away from the app.
  useEffect(() => {
    const prevent = (event: DragEvent) => {
      event.preventDefault();
    };
    window.addEventListener('dragover', prevent);
    window.addEventListener('drop', prevent);
    return () => {
      window.removeEventListener('dragover', prevent);
      window.removeEventListener('drop', prevent);
    };
  }, []);

  const handleFile = useCallback(async (file: File) => {
    abortRef.current?.abort();
    setState({ status: 'reading', fileName: file.name });
    try {
      const doc = await extractPdf(file);
      setState({ status: 'ready', doc });
    } catch (error) {
      setState({
        status: 'error',
        title: 'Nie można odczytać pliku',
        message: error instanceof PdfError ? error.message : 'Nie udało się odczytać pliku PDF.',
      });
    }
  }, []);

  const analyze = useCallback(async (doc: ExtractedPdf) => {
    const controller = new AbortController();
    abortRef.current = controller;
    const startedAt = Date.now();
    setState({ status: 'analyzing', doc, startedAt });
    try {
      const response = await requestAnalysis(doc, { signal: controller.signal });
      if (controller.signal.aborted) return;
      const durationMs = Date.now() - startedAt;
      setState({ status: 'result', doc, result: response.result, durationMs });
      setHistory(addToHistory(response.result, durationMs));
    } catch (error) {
      if (controller.signal.aborted) return;
      setState({
        status: 'error',
        title: 'Analiza nie powiodła się',
        message:
          error instanceof ApiError
            ? error.message
            : 'Wystąpił nieoczekiwany błąd podczas analizy.',
        doc,
      });
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  }, []);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    setState({ status: 'idle' });
  }, []);

  const openHistory = useCallback((entry: HistoryEntry) => {
    abortRef.current?.abort();
    setState({ status: 'result', result: entry.result, durationMs: entry.durationMs });
  }, []);

  const removeHistory = useCallback(() => {
    clearHistory();
    setHistory([]);
  }, []);

  const cancel = useCallback(() => {
    if (state.status !== 'analyzing') return;
    abortRef.current?.abort();
    setState({ status: 'ready', doc: state.doc });
  }, [state]);

  const step = currentStep(state);
  const busy = state.status === 'reading' || state.status === 'analyzing';

  return (
    <div className="app">
      <a className="skip-link" href="#main">
        Przejdź do treści
      </a>
      <header className="app__header">
        <h1 className="app__title">PDF Insight</h1>
        <p className="app__subtitle">
          Wgraj dokument PDF, a otrzymasz krótkie podsumowanie i uporządkowane dane w formacie JSON.
        </p>
        <ol className="steps" aria-label="Etapy">
          {STEPS.map((label, index) => (
            <li
              key={label}
              className={`steps__item${index === step ? ' steps__item--current' : ''}${index < step ? ' steps__item--done' : ''}`}
              aria-current={index === step ? 'step' : undefined}
            >
              <span className="steps__number" aria-hidden="true">
                {index + 1}
              </span>
              {label}
            </li>
          ))}
        </ol>
      </header>

      <main id="main" className="app__main">
        <div className="visually-hidden" role="status" aria-live="polite">
          {state.status === 'reading' && 'Odczytywanie tekstu z pliku PDF.'}
          {state.status === 'analyzing' && 'Trwa analiza dokumentu.'}
          {state.status === 'result' && 'Analiza zakończona. Wynik jest gotowy.'}
        </div>

        {state.status === 'idle' && (
          <>
            <UploadZone onFile={(file) => void handleFile(file)} />
            <p className="privacy-note">
              Plik jest odczytywany lokalnie w Twojej przeglądarce. Do analizy, po Twoim
              potwierdzeniu, wysyłany jest wyłącznie wyodrębniony tekst — trafia on do zewnętrznego
              dostawcy AI (Cloudflare Workers AI).
            </p>
            <HistoryList entries={history} onOpen={openHistory} onClear={removeHistory} />
          </>
        )}

        {state.status === 'reading' && (
          <ProgressPanel
            title="Odczytywanie tekstu…"
            detail={`Wyodrębnianie tekstu z pliku ${state.fileName} w przeglądarce.`}
          />
        )}

        {state.status === 'ready' && (
          <ReadyPanel doc={state.doc} onAnalyze={() => void analyze(state.doc)} onReset={reset} />
        )}

        {state.status === 'analyzing' && (
          <ProgressPanel
            title="Analiza AI w toku…"
            detail="Model tworzy podsumowanie i wyodrębnia dane. Zwykle trwa to kilkanaście sekund."
            startedAt={state.startedAt}
            onCancel={cancel}
          />
        )}

        {state.status === 'error' && (
          <ErrorPanel title={state.title} message={state.message}>
            {state.doc && (
              <button
                type="button"
                className="button button--primary"
                onClick={() => {
                  if (state.doc) void analyze(state.doc);
                }}
              >
                Spróbuj ponownie
              </button>
            )}
            {state.doc && (
              <button type="button" className="button" onClick={reset}>
                Wybierz inny plik
              </button>
            )}
          </ErrorPanel>
        )}

        {state.status === 'error' && !state.doc && (
          <UploadZone onFile={(file) => void handleFile(file)} compact />
        )}

        {state.status === 'result' && (
          <>
            <ResultView
              result={state.result}
              durationMs={state.durationMs}
              lastIncludedPage={state.doc?.lastIncludedPage}
            />
            <UploadZone onFile={(file) => void handleFile(file)} disabled={busy} compact />
            <HistoryList entries={history} onOpen={openHistory} onClear={removeHistory} />
          </>
        )}
      </main>

      <footer className="app__footer">
        <p>
          Wynik generuje model AI na podstawie tekstu dokumentu — zweryfikuj kluczowe dane przed ich
          użyciem.
        </p>
      </footer>
    </div>
  );
}
