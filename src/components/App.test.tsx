import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { sampleAnalysis } from '../test/fixtures';
import { App } from './App';
import { ResultView } from './ResultView';

describe('App', () => {
  it('shows the empty state with a keyboard-accessible file picker and AI notice', async () => {
    render(<App />);
    expect(screen.getByRole('heading', { level: 1, name: 'PDF Insight' })).toBeInTheDocument();
    const button = screen.getByRole('button', { name: 'Wybierz plik PDF' });
    await userEvent.tab(); // skip link
    await userEvent.tab();
    expect(button).toHaveFocus();
    expect(screen.getByText(/zewnętrznego dostawcy AI/)).toBeInTheDocument();
  });

  it('rejects non-PDF files with a Polish message', async () => {
    render(<App />);
    const input = screen.getByTestId('file-input');
    const file = new File(['hello'], 'notatki.txt', { type: 'text/plain' });
    await userEvent.upload(input, file, { applyAccept: false });
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText(/nie jest dokumentem PDF/)).toBeInTheDocument();
  });

  it('rejects files that only pretend to be PDFs', async () => {
    render(<App />);
    const input = screen.getByTestId('file-input');
    const file = new File(['not a pdf'], 'faktura.pdf', { type: 'application/pdf' });
    await userEvent.upload(input, file);
    expect(await screen.findByText(/zawartość nie jest dokumentem PDF/)).toBeInTheDocument();
  });
});

describe('ResultView', () => {
  it('renders the summary, structured data and raw JSON', () => {
    const result = {
      ...sampleAnalysis(),
      extraction: { pagesWithText: 3, pagesWithoutText: [4], truncated: false },
    };
    render(<ResultView result={result} durationMs={8200} />);
    expect(screen.getByRole('heading', { name: 'Umowa serwisowa', level: 2 })).toHaveFocus();
    expect(screen.getByText(result.summary)).toBeInTheDocument();
    expect(screen.getByText(/12\s500,00\szł/)).toBeInTheDocument();
    expect(screen.getByText(/nie zawiera/)).toHaveTextContent('Strona 4 z 4 nie zawiera');
    expect(screen.getByRole('button', { name: 'Pobierz JSON' })).toBeEnabled();
    expect(screen.getByText('Podgląd JSON')).toBeInTheDocument();
  });
});
