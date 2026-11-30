import { formatPageList } from '../lib/format';

interface ExtractionNoticeProps {
  pageCount: number;
  pagesWithoutText: number[];
  truncated: boolean;
  lastIncludedPage?: number;
}

/** Warns when only part of the document could be read or sent for analysis. */
export function ExtractionNotice({
  pageCount,
  pagesWithoutText,
  truncated,
  lastIncludedPage,
}: ExtractionNoticeProps) {
  if (pagesWithoutText.length === 0 && !truncated) return null;
  return (
    <div className="notice notice--warning" role="note">
      <strong className="notice__title">Część dokumentu nie została przeanalizowana</strong>
      <ul className="notice__list">
        {pagesWithoutText.length > 0 && (
          <li>
            {pagesWithoutText.length === 1 ? 'Strona ' : 'Strony '}
            <strong>{formatPageList(pagesWithoutText)}</strong> z {pageCount}{' '}
            {pagesWithoutText.length === 1 ? 'nie zawiera' : 'nie zawierają'} warstwy tekstowej
            (prawdopodobnie skan lub obraz).{' '}
            {pagesWithoutText.length === 1 ? 'Jej treść nie jest' : 'Ich treść nie jest'}{' '}
            uwzględniona w wyniku.
          </li>
        )}
        {truncated && (
          <li>
            Dokument jest bardzo długi — przeanalizowano tekst do strony{' '}
            {lastIncludedPage ?? 'ostatniej mieszczącej się w limicie'}.
          </li>
        )}
      </ul>
    </div>
  );
}
