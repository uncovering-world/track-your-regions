/**
 * The border card (#2135). Tel Dan's pin is in GADM's Lebanon, Wikidata names
 * Israel, whose Golan lies 84 m off and HaZafon 431 m; the Maiden Tower's pin
 * is in the Caspian Sea, 123 m off Azerbaijan's shore. The card says what was read, asks which country the
 * place is in, and records the pick with one button.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReviewQueueItem } from '../../../api/reviewQueue';

vi.mock('../../../api/curation', async (original) => ({
  ...await original<typeof import('../../../api/curation')>(),
  answerBorderCountries: vi.fn(),
}));

import { answerBorderCountries } from '../../../api/curation';
import { BorderCountriesCard } from './BorderCountriesCard';

const mockedAnswer = vi.mocked(answerBorderCountries);

const country = (id: number, name: string) => ({ id, name });
const ISRAEL = country(106, 'Israel');
const LEBANON = country(128, 'Lebanon');
const AZERBAIJAN = country(17, 'Azerbaijan');
const leaf = (id: number, name: string, metres: number) => ({ id, name, metres });

const item = (id: number, name: string, question: unknown) => ({
  id, external_id: null, name, kind_name: 'Archaeology', kind: 'border-countries', proposed: null,
  border_question: question, region_names: [], top_region_names: [],
} as unknown as ReviewQueueItem);

const TEL_DAN = item(15373, 'Dan', {
  reason: 'named', askedAt: '2026-12-09T08:00:00Z', worldViewId: 5,
  sources: [{ scheme: 'wikidata', externalId: 'Q1346856', countries: [ISRAEL] }],
  pin: { id: 601, name: 'Nabatiyeh', country: LEBANON },
  now: [{ id: 601, name: 'Nabatiyeh', country: LEBANON }, { id: 602, name: 'Golan', country: ISRAEL }],
  choices: [
    { country: ISRAEL, pinned: false, leaves: [leaf(602, 'Golan', 84), leaf(603, 'HaZafon', 431)] },
    { country: LEBANON, pinned: true, leaves: [leaf(601, 'Nabatiyeh', 0)] },
  ],
});

const MAIDEN_TOWER = item(1435, 'Maiden Tower', {
  reason: 'named', askedAt: '2026-12-09T08:00:00Z', worldViewId: 5,
  sources: [{ scheme: 'wikidata', externalId: 'Q842822', countries: [AZERBAIJAN] }],
  pin: { id: 701, name: 'Caspian Sea', country: null },
  now: [{ id: 701, name: 'Caspian Sea', country: null }],
  choices: [{ country: AZERBAIJAN, pinned: false, leaves: [leaf(702, 'Absheron', 123)] }],
});

function show(one: ReviewQueueItem, onSkip?: () => void) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <BorderCountriesCard item={one} onDone={vi.fn()} onSkip={onSkip} />
    </QueryClientProvider>,
  );
}

/** The cells of the row a label names, the last table's where two tables name it: the step's under the answer. */
const cells = (label: string) => within(screen.getAllByText(label).at(-1)!.closest('tr') as HTMLElement)
  .getAllByRole('cell').map((cell) => cell.textContent);
const answers = (question: string) => within(screen.getByRole('group', { name: question })).getAllByRole('button').map((b) => b.textContent);

function pick(field: string, option: RegExp | string) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: field }));
  fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: option }));
}

describe('a place by a border whose country is not settled', () => {
  beforeEach(() => {
    mockedAnswer.mockReset();
  });

  it('says what its source names, where its pin is and how far the border lies, and asks with the place\'s name', () => {
    show(TEL_DAN, vi.fn());
    expect(cells('Country')).toEqual(['Country', 'Israel', 'Wikidata ↗']);
    expect(cells('Its pin')).toEqual(['Its pin', 'In Lebanon', 'The map']);
    expect(cells('Border with Israel')).toEqual(['Border with Israel', '84 m from its pin', 'The map']);
    expect(screen.getByText(/Until you answer, it counts in Lebanon and Israel\./)).toBeTruthy();
    expect(answers('Which country is Dan in?')).toEqual(['Israel', 'Lebanon', 'Not sure']);
    expect(screen.queryByRole('button', { name: /^Save/ })).toBeNull();
  });

  it('records the pin\'s own country with one Save, once it is said how the curator knows', async () => {
    mockedAnswer.mockResolvedValue({ experienceId: 15373, countryIds: [128], regionIds: [] });
    show(TEL_DAN);
    fireEvent.click(screen.getByRole('button', { name: 'Lebanon' }));
    expect(cells('Countries').slice(1)).toEqual(['Lebanon, Israel', 'Lebanon']);
    expect(screen.queryByRole('combobox', { name: /region/ })).toBeNull();
    const save = screen.getByRole('button', { name: 'Save: Lebanon' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    pick('How do you know?', 'An official map shows it');
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(15373, { countryIds: [128], reasonCode: 'official-map' }));
  });

  it('asks which of Israel\'s regions near its pin Tel Dan stands in, and sends the one chosen', async () => {
    mockedAnswer.mockResolvedValue({ experienceId: 15373, countryIds: [106], regionIds: [603] });
    show(TEL_DAN, vi.fn());
    expect(screen.getByText(/Until you answer, it counts in Lebanon and Israel\./)).toBeTruthy();
    expect(cells('Border with Israel')[1]).toBe('84 m from its pin');
    expect(answers('Which country is Dan in?')).toEqual(['Israel', 'Lebanon', 'Not sure']);
    fireEvent.click(screen.getByRole('button', { name: 'Israel' }));
    expect(screen.getByText('Choose which of Israel’s regions near its pin it stands in.')).toBeTruthy();
    pick('Israel’s region', 'HaZafon · 431 m from its pin');
    expect(cells('Countries').slice(1)).toEqual(['Lebanon, Israel', 'Israel']);
    expect(cells('Regions').slice(1)).toEqual(['Nabatiyeh, Golan', 'HaZafon']);
    pick('How do you know?', 'I have been there');
    fireEvent.click(screen.getByRole('button', { name: 'Save: Israel, in HaZafon' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(15373, { countryIds: [106], regionIds: [603], reasonCode: 'been-there' }));
  });

  it('offers the Maiden Tower its one country, the sea being none', () => {
    show(MAIDEN_TOWER, vi.fn());
    expect(cells('Its pin')[1]).toBe('In the Caspian Sea');
    expect(cells('Azerbaijan’s shore')[1]).toBe('123 m from its pin');
    expect(screen.getByText(/Until you answer, it counts in no country\./)).toBeTruthy();
    expect(answers('Which country is Maiden Tower in?')).toEqual(['Azerbaijan', 'Not sure']);
  });

  it('moves on without writing on Not sure', () => {
    const onSkip = vi.fn();
    show(TEL_DAN, onSkip);
    fireEvent.click(screen.getByRole('button', { name: 'Not sure' }));
    expect(onSkip).toHaveBeenCalled();
    expect(mockedAnswer).not.toHaveBeenCalled();
  });
});
