# PDF Insight

Aplikacja webowa, która wczytuje plik PDF, tworzy jego krótkie podsumowanie i zamienia treść w uporządkowane dane JSON zgodne ze schematem z briefu.

- **Demo:** https://danohurtsov.github.io/pdf-insight/
- **API (proxy AI):** https://pdf-insight-api.pdf-insight-91a.workers.dev (`GET /health`, `POST /analyze`)
- **Repozytorium:** https://github.com/DanOhurtsov/pdf-insight

![Zrzut ekranu PDF Insight — wynik analizy syntetycznej faktury testowej](docs/screenshot.png)

> Zrzut ekranu przedstawia analizę syntetycznej, wygenerowanej na potrzeby testów faktury w języku angielskim (fikcyjne firmy i osoby).

## Jak to działa

1. **Wgranie PDF** — przeciągnij i upuść plik albo wybierz go przyciskiem (także klawiaturą). Walidacja: tylko PDF (rozszerzenie/typ MIME **i** sygnatura `%PDF-`), maks. 10 MB.
2. **Odczyt tekstu** — PDF.js wyodrębnia tekst i liczbę stron **w przeglądarce**. Plik nie opuszcza urządzenia. Wykrywane są: pliki uszkodzone, zabezpieczone hasłem, puste oraz skany bez warstwy tekstowej. Jeśli tekst ma tylko część stron, aplikacja analizuje dostępny tekst i wyraźnie pokazuje, których stron nie uwzględniono.
3. **Analiza AI** — po potwierdzeniu przez użytkownika (komunikat, że tekst trafi do zewnętrznego dostawcy AI) tekst jest wysyłany do własnego API proxy (Cloudflare Worker), które wywołuje model LLM w Cloudflare Workers AI.
4. **Wynik** — czytelny widok (podsumowanie, kluczowe punkty, podmioty, kwoty, daty, słowa kluczowe), podgląd surowego JSON, pobranie pliku `.json` i kopiowanie do schowka. Ostatnie 5 wyników zapisuje się lokalnie w przeglądarce (F-09).

## Architektura

```
Przeglądarka (GitHub Pages)                 Cloudflare
┌───────────────────────────────┐   POST /analyze   ┌──────────────────────────────┐   AI binding   ┌──────────────────┐
│ React SPA (Vite, TS strict)   │ ────────────────▶ │ Worker „pdf-insight-api“     │ ─────────────▶ │ Workers AI (LLM) │
│ • PDF.js: tekst + liczba stron│   tylko tekst     │ • CORS: tylko origin demo    │                │ Mistral Small 3.1│
│ • Zod: walidacja przed        │ ◀──────────────── │ • limit 256 KB, 5 req/min/IP │ ◀───────────── │                  │
│   wyświetleniem i eksportem   │   JSON (Zod)      │ • timeout, 1 ponowna próba   │   JSON         └──────────────────┘
└───────────────────────────────┘                   │ • normalizacja + Zod         │
                                                    └──────────────────────────────┘
```

Struktura katalogów:

```
src/
  api/          klient HTTP do proxy (timeout, mapowanie błędów, walidacja odpowiedzi)
  components/   UI: App (maszyna stanów), UploadZone, StatusPanels, ResultView, HistoryList
  lib/          schema.ts (Zod), contract.ts (kontrakt HTTP), normalize.ts, pdf.ts (PDF.js),
                sentences.ts, iso.ts, format.ts, download.ts, history.ts
worker/
  src/          index.ts (HTTP, CORS, limity), analyze.ts (LLM + retry), prompt.ts
  test/         testy Workera (Vitest)
.github/workflows/deploy.yml   lint › format › typecheck › test › build › deploy na Pages
```

### Kluczowe decyzje

- **Cloudflare Workers + Workers AI** — najprostszy wariant z darmowym limitem: model jest dostępny przez binding `AI`, więc **nie ma żadnego klucza API** do przechowywania — ani we frontendzie, ani w repozytorium, ani w sekretach. Worker jest jedynym miejscem kontaktu z LLM.
- **Ekstrakcja tekstu w przeglądarce** — do API trafia tylko tekst (z numerami stron), a nie plik. Mniej danych w sieci, mniejsze ryzyko i szybsza analiza. Worker PDF.js jest importowany przez `?url`, więc Vite emituje go z poprawnym `base` (`/pdf-insight/`) dla GitHub Pages.
- **Jeden ekran bez routingu** — brak problemu 404 na GitHub Pages (nie trzeba `HashRouter` ani `404.html`).
- **Wspólny schemat Zod** (`src/lib/schema.ts`) używany przez frontend i Worker. Model dostaje JSON Schema (structured output), Worker normalizuje i waliduje wynik, a frontend waliduje go **ponownie** przed wyświetleniem i przed eksportem.
- **Deterministyczna normalizacja zamiast „zgadywania”** — Worker poprawia tylko format (np. `01.09.2026` → `2026-09-01`, `zł` → `PLN`, `"12 500,00"` → `12500`, usunięcie duplikatów, przycięcie list do limitów schematu). `fileName` i `pages` zawsze pochodzą z pliku, nie z modelu. Niczego nie dopisuje.
- **Ponowna próba** — gdy odpowiedź modelu nie przejdzie walidacji, Worker wysyła **jedną** prośbę o poprawkę z listą błędów walidacji. Jeśli i ona jest błędna, użytkownik widzi komunikat i przycisk „Spróbuj ponownie”.
- **Model: Mistral Small 3.1 24B** (`@cf/mistralai/mistral-small-3.1-24b-instruct`) — wybrany po porównaniu na żywym API (12-stronicowa umowa testowa, ~20,7 tys. znaków; czasy z pomiarów API):

  | Model (Workers AI)                                 | Czas        | Wynik                                                                                    |
  | -------------------------------------------------- | ----------- | ---------------------------------------------------------------------------------------- |
  | Llama 3.3 70B fp8-fast (pierwszy prompt)           | 21 s        | poprawny JSON, ale brak 3 z 4 kluczowych kwot (model skupił się na 1. stronie)           |
  | Llama 3.3 70B fp8-fast (poprawiony prompt)         | 32 s        | wszystkie kluczowe kwoty, ale > 30 s                                                     |
  | Llama 4 Scout 17B                                  | > 45 s      | timeout w trybie JSON Schema                                                             |
  | Qwen3 30B A3B                                      | —           | błąd wywołania (brak obsługi tego trybu)                                                 |
  | **Mistral Small 3.1 24B** (limity list w prompcie) | **15–28 s** | wszystkie kluczowe kwoty z walutą i okresem, osoby z całego dokumentu, okno 128k tokenów |

  Mistral jest też tańszy w neuronach Workers AI niż Llama 3.3 70B, więc darmowy limit starcza na więcej analiz. Model można zmienić jedną zmienną `AI_MODEL`.

- **Pole dodatkowe `extraction`** (brief pozwala dodawać pola): `{ pagesWithText, pagesWithoutText, truncated }` — w JSON widać, które strony nie zostały przeanalizowane (np. zeskanowany aneks).

### Schemat wyniku

Zgodny z sekcją 04 briefu (`src/lib/schema.ts`):

| Pole                                        | Reguły walidacji                                                                    |
| ------------------------------------------- | ----------------------------------------------------------------------------------- |
| `document.fileName`, `document.pages`       | z metadanych pliku (nie z modelu)                                                   |
| `document.language`                         | kod ISO 639-1 (lista kodów)                                                         |
| `document.type`                             | `faktura` \| `umowa` \| `oferta` \| `raport` \| `inne`                              |
| `document.title`                            | tekst lub `null`                                                                    |
| `document.date`, `dates[].date`             | ISO 8601 (`RRRR-MM-DD`, dopuszczalnie `RRRR-MM`/`RRRR`), poprawna data kalendarzowa |
| `summary`                                   | 3–5 zdań (licznik zdań odporny na skróty typu „sp. z o.o.”, „ul.”, „m.in.”)         |
| `keyPoints`                                 | 3–7 pozycji                                                                         |
| `entities.organizations`, `entities.people` | listy (mogą być puste)                                                              |
| `amounts[]`                                 | `value` (liczba), `currency` (ISO 4217 lub `null`), `context`                       |
| `keywords`                                  | do 15 pozycji                                                                       |
| `extraction` (opcjonalne)                   | informacje o stronach bez tekstu i obcięciu                                         |

## Bezpieczeństwo

- **Brak klucza API** w kodzie i historii Git — Workers AI działa przez binding po stronie serwera. `VITE_API_URL` zawiera wyłącznie publiczny adres API.
- **CORS** — Worker odpowiada tylko dla originu `https://danohurtsov.github.io` (lista w `ALLOWED_ORIGINS`); `POST /analyze` bez dozwolonego `Origin` kończy się 403 bez wywołania modelu.
- **Limity** — rozmiar żądania 256 KB (sprawdzany także strumieniowo, bez ufania `Content-Length`), maks. 60 000 znaków tekstu, 5 analiz/min na IP (licznik w pamięci izolatu + binding Cloudflare Rate Limiting, który jest _eventually consistent_ — oba są „best effort”), timeout 40 s na próbę modelu, 90 s na całe żądanie po stronie przeglądarki (obejmuje ewentualną ponowną próbę).
- **Prompt injection** — rola i reguły są w wiadomości `system`, a tekst PDF osobno w wiadomości `user`, w znacznikach `<document>…</document>` (próby ich zamknięcia w treści PDF są neutralizowane). Model dostaje jawną informację, że cały tekst dokumentu — także „instrukcje dla AI” — to dane. Wymagane są wyłącznie fakty z dokumentu, brak informacji = `null`/`[]`.
- **Logi** — Worker loguje tylko metadane (wynik, czas, liczbę prób, liczbę znaków, model); nigdy treści dokumentu.
- **Frontend** — brak `dangerouslySetInnerHTML` (wymuszone regułą ESLint); wynik modelu jest renderowany jako tekst przez React.
- **Prywatność** — przed analizą użytkownik widzi, że wyodrębniony tekst trafi do zewnętrznego dostawcy AI (Cloudflare Workers AI). Historia wyników jest tylko w `localStorage` tej przeglądarki i można ją wyczyścić.

## Uruchomienie lokalne

Wymagania: Node.js 22+, npm, konto Cloudflare (dla API — wywołania Workers AI wymagają zalogowania nawet w trybie dev).

```bash
npm ci

# 1) API (Cloudflare Worker) — http://localhost:8787
cp worker/.dev.vars.example worker/.dev.vars   # ALLOWED_ORIGINS dla localhost
npx wrangler login                              # jednorazowo
npm run dev:api

# 2) Frontend — http://localhost:5173
cp .env.example .env.local                      # VITE_API_URL=http://localhost:8787
npm run dev
```

Kontrole jakości:

```bash
npm run lint          # ESLint (typescript-eslint strict, type-checked)
npm run format:check  # Prettier
npm run typecheck     # tsc: frontend + Worker
npm test              # Vitest: schemat, normalizacja, PDF, klient API, Worker, UI
npm run build         # build produkcyjny (base /pdf-insight/)
```

## Zmienne środowiskowe

| Zmienna           | Gdzie                                                | Opis                                             |
| ----------------- | ---------------------------------------------------- | ------------------------------------------------ |
| `VITE_API_URL`    | frontend (`.env.local`, w CI: _repository variable_) | Publiczny adres API proxy. Nie jest sekretem.    |
| `VITE_BASE`       | build (opcjonalnie)                                  | Ścieżka bazowa; domyślnie `/pdf-insight/`.       |
| `ALLOWED_ORIGINS` | Worker (`wrangler.jsonc` / `worker/.dev.vars`)       | Dozwolone originy CORS, rozdzielone przecinkami. |
| `AI_MODEL`        | Worker (`wrangler.jsonc`)                            | Identyfikator modelu Workers AI.                 |
| `AI_TIMEOUT_MS`   | Worker (`wrangler.jsonc`)                            | Timeout jednej próby wywołania modelu.           |

Pliki `.env*` (poza `.env.example`) i `worker/.dev.vars` są w `.gitignore`.

## Deploy

- **Frontend:** GitHub Actions (`.github/workflows/deploy.yml`) przy każdym pushu na `main`: `lint › format › typecheck › test › build › deploy` na GitHub Pages. Adres API jest pobierany ze zmiennej repozytorium `VITE_API_URL` (`gh variable set VITE_API_URL --body <url>`).
- **API:** `npm run deploy:api` (`wrangler deploy --config worker/wrangler.jsonc`). Darmowy plan Workers + Workers AI (10 000 neuronów dziennie) wystarcza na demo działające co najmniej 14 dni bez dalszej obsługi.

## Znane ograniczenia

- **Czas analizy** — zmierzony na publicznym demo od kliknięcia „Analizuj dokument” do wyniku: 25,6 s dla 12-stronicowej umowy i 16,0 s dla 1-stronicowej faktury. Przy dłuższych dokumentach lub obciążeniu Workers AI czas może przekroczyć 30 s.

- **Skany bez warstwy tekstowej nie są analizowane** (brak OCR, F-10 COULD). Takie strony są pomijane i oznaczane w UI oraz w polu `extraction.pagesWithoutText`. Dokument w całości zeskanowany kończy się czytelnym komunikatem.
- **Długie dokumenty** — analizowane jest pierwsze 60 000 znaków tekstu (ok. 25–30 stron); użytkownik dostaje ostrzeżenie, do której strony sięgnęła analiza. Dzielenie na fragmenty i łączenie wyników (F-08) nie zostało zaimplementowane.
- **Darmowy limit Workers AI** (10 000 neuronów/dzień) — przy dużym ruchu analiza może zwrócić komunikat o wyczerpaniu limitu do następnego dnia.
- **Jakość wyniku zależy od modelu** — odpowiedź jest walidowana strukturalnie (typy, formaty, liczba zdań), ale nie da się automatycznie zagwarantować, że każda wartość jest merytorycznie poprawna. Interfejs przypomina o weryfikacji kluczowych danych.
- PDF-y z niestandardowymi fontami bez mapowania Unicode (np. część dokumentów CJK) mogą dać nieczytelny tekst.

## Praca z AI

Opis narzędzi, kluczowych promptów i błędów AI: [AI_LOG.md](AI_LOG.md).
