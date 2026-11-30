import type { Analysis } from '../lib/schema';

/** Synthetic, schema-valid result used across tests (not derived from any real document). */
export function sampleAnalysis(): Analysis {
  return {
    document: {
      fileName: 'umowa-serwisowa.pdf',
      pages: 4,
      language: 'pl',
      type: 'umowa',
      title: 'Umowa serwisowa',
      date: '2026-09-01',
    },
    summary:
      'Umowa określa zasady serwisu urządzeń biurowych. Wykonawca zapewnia reakcję w ciągu 8 godzin. Wynagrodzenie wynosi 12 500 zł netto miesięcznie.',
    keyPoints: ['Okres umowy 12 mies.', 'Reakcja serwisu do 8 h', 'Płatność w ciągu 14 dni'],
    entities: { organizations: ['Przykład sp. z o.o.', 'Serwis Test S.A.'], people: [] },
    amounts: [{ value: 12500, currency: 'PLN', context: 'wynagrodzenie miesięczne netto' }],
    dates: [{ date: '2026-10-01', context: 'termin płatności' }],
    keywords: ['serwis', 'SLA'],
  };
}
