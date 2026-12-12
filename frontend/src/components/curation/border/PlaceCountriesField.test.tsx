/**
 * The curate dialog's Countries field (#2135, mock M2), on the places of the
 * development catalogue: Victoria Falls, in Zambia by its pin and named
 * Zambian and Zimbabwean by UNESCO; the Cyprus Museum, its pin 245 m inside
 * GADM's Northern Cyprus, named Cypriot by Wikidata, a disputed line; Kourion,
 * placed by its outline, most of it in Akrotiri and Dhekelia; the Uffizi, in
 * Italy alone.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('../../../api/curation', async (original) => ({
  ...await original<typeof import('../../../api/curation')>(),
  fetchPlaceCountries: vi.fn(),
  answerBorderCountries: vi.fn(),
}));

import { answerBorderCountries, fetchPlaceCountries, type PlaceCountries } from '../../../api/curation';
import { PlaceCountriesField } from './PlaceCountriesField';

const mockedRead = vi.mocked(fetchPlaceCountries);
const mockedAnswer = vi.mocked(answerBorderCountries);

const country = (id: number, name: string) => ({ id, name });
const ZAMBIA = country(250, 'Zambia');
const ZIMBABWE = country(251, 'Zimbabwe');
const CYPRUS = country(55, 'Cyprus');
const NORTHERN_CYPRUS = country(260, 'Northern Cyprus');
const UNITED_KINGDOM = country(77, 'United Kingdom');
const ITALY = country(110, 'Italy');
const leaf = (id: number, name: string, metres: number) => ({ id, name, metres });

const read = (over: Partial<PlaceCountries>): PlaceCountries => ({
  worldViewId: 5, ground: 'pin', countries: [], pin: null, now: [], sources: [], choices: [],
  largest: null, disputed: false, stated: false, ...over,
});

const VICTORIA_FALLS = read({
  countries: [ZAMBIA, ZIMBABWE],
  sources: [{ scheme: 'whc-site', externalId: '509', countries: [ZAMBIA, ZIMBABWE] }],
  pin: { id: 801, name: 'Southern', country: ZAMBIA },
  now: [{ id: 801, name: 'Southern', country: ZAMBIA }, { id: 802, name: 'Matabeleland North', country: ZIMBABWE }],
  choices: [
    { country: ZAMBIA, pinned: true, leaves: [leaf(801, 'Southern', 0)] },
    { country: ZIMBABWE, pinned: false, leaves: [leaf(802, 'Matabeleland North', 80)] },
  ],
});

const CYPRUS_MUSEUM = read({
  countries: [CYPRUS, NORTHERN_CYPRUS],
  sources: [{ scheme: 'wikidata', externalId: 'Q1148462', countries: [CYPRUS] }],
  pin: { id: 901, name: 'Nicosia', country: NORTHERN_CYPRUS },
  now: [{ id: 901, name: 'Nicosia', country: NORTHERN_CYPRUS }, { id: 902, name: 'Nicosia', country: CYPRUS }],
  choices: [
    { country: CYPRUS, pinned: false, leaves: [leaf(902, 'Nicosia', 245), leaf(903, 'Larnaca', 17958)] },
    { country: NORTHERN_CYPRUS, pinned: true, leaves: [leaf(901, 'Nicosia', 0)] },
  ],
  disputed: true,
});

const KOURION = read({
  ground: 'outline',
  countries: [CYPRUS, UNITED_KINGDOM],
  sources: [{ scheme: 'wikidata', externalId: 'Q1785592', countries: [CYPRUS] }],
  largest: { id: 951, name: 'Akrotiri and Dhekelia', country: UNITED_KINGDOM },
});

const UFFIZI = read({
  countries: [ITALY],
  pin: { id: 1001, name: 'Toscana', country: ITALY },
  now: [{ id: 1001, name: 'Toscana', country: ITALY }],
  choices: [{ country: ITALY, pinned: true, leaves: [leaf(1001, 'Toscana', 0)] }],
});

function show(data: PlaceCountries, id = 6293) {
  mockedRead.mockResolvedValue(data);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <PlaceCountriesField experienceId={id} regionId={null} />
    </QueryClientProvider>,
  );
}

/** The menu's lines, each as its country and why it is offered, with whether it is ticked. */
function openMenu(): Array<[string, boolean]> {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Countries' }));
  return within(screen.getByRole('listbox')).getAllByRole('option')
    .map(option => [option.textContent ?? '', option.getAttribute('aria-selected') === 'true']);
}

/** The cells of the table's row a country names; the menu, kept in the page while it closes, names it too. */
const cells = (label: string) => within(screen.getAllByText(label).find(cell => cell.closest('tr'))!.closest('tr') as HTMLElement)
  .getAllByRole('cell').map(cell => cell.textContent);

function pick(field: string, option: RegExp | string) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: field }));
  fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: option }));
}

describe('the Countries field of a place by a border', () => {
  beforeEach(() => {
    mockedRead.mockReset();
    mockedAnswer.mockReset();
  });

  it('offers Victoria Falls Zambia and Zimbabwe, both ticked, each saying why', async () => {
    show(VICTORIA_FALLS, 824);
    expect(await screen.findByText('Its pin is in Zambia, and UNESCO names Zambia and Zimbabwe.')).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Countries' }).textContent).toBe('Zambia, Zimbabwe');
    expect(openMenu()).toEqual([
      ['ZambiaIts pin is in Zambia · UNESCO names it', true],
      ['ZimbabweUNESCO names it · 80 m from its pin', true],
    ]);
    // Nothing changed, so nothing to save.
    expect(screen.queryByRole('button', { name: /^Save/ })).toBeNull();
    expect(screen.queryByLabelText('This border is disputed')).toBeNull();
  });

  it('sets the Cyprus Museum to Cyprus, in Nicosia: one row per country, a region menu, a reason and one Save', async () => {
    mockedAnswer.mockResolvedValue({ experienceId: 6293, countryIds: [55], regionIds: [902] });
    show(CYPRUS_MUSEUM);
    expect(await screen.findByText(/Its pin is in Northern Cyprus, and Wikidata names Cyprus\./)).toBeTruthy();
    expect(screen.getByLabelText('This border is disputed')).toBeTruthy();
    openMenu();
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: /Northern Cyprus/ }));
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
    expect(cells('Northern Cyprus')).toEqual(['Northern Cyprus', 'In Nicosia', 'Not in it']);
    expect(cells('Cyprus')).toEqual(['Cyprus', 'In Nicosia', 'In Nicosia']);
    expect(screen.getByRole('combobox', { name: 'Cyprus’s region' }).textContent).toBe('Nicosia · 245 m from its pin');
    const save = screen.getByRole('button', { name: 'Save: Cyprus, in Nicosia' });
    // How the curator knows comes first.
    expect(save).toBeDisabled();
    pick('How do you know?', 'An official map shows it');
    fireEvent.click(save);
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(6293, { countryIds: [55], regionIds: [902], reasonCode: 'official-map' }));
  });

  it('records the region picked where a chosen country has several near its pin', async () => {
    mockedAnswer.mockResolvedValue({ experienceId: 6293, countryIds: [55], regionIds: [903] });
    show(CYPRUS_MUSEUM);
    await screen.findByText(/Its pin is in Northern Cyprus/);
    openMenu();
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: /Northern Cyprus/ }));
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
    pick('Cyprus’s region', /Larnaca/);
    expect(cells('Cyprus')).toEqual(['Cyprus', 'In Nicosia', 'In Larnaca']);
    pick('How do you know?', 'I have been there');
    fireEvent.click(screen.getByRole('button', { name: 'Save: Cyprus, in Larnaca' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(6293, { countryIds: [55], regionIds: [903], reasonCode: 'been-there' }));
  });

  it('shows Kourion, placed by its outline, read only, with OpenStreetMap credited', async () => {
    show(KOURION, 15160);
    expect(await screen.findByText(/Its outline places it, and most of it lies in Akrotiri and Dhekelia\./)).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Countries' })).toHaveValue('Cyprus, United Kingdom');
    expect(screen.getByRole('textbox', { name: 'Countries' })).toHaveAttribute('readonly');
    expect(screen.queryByRole('combobox', { name: 'Countries' })).toBeNull();
    expect(screen.getByRole('link', { name: '© OpenStreetMap contributors' })).toHaveAttribute('href', 'https://www.openstreetmap.org/copyright');
    expect(screen.getByLabelText('Why its countries are not set here')).toBeTruthy();
  });

  it('shows the Uffizi, one country offered and its pin in it, read only', async () => {
    show(UFFIZI, 4040);
    expect(await screen.findByText('Its pin is in Italy.')).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Countries' })).toHaveValue('Italy');
    expect(screen.queryByRole('combobox', { name: 'Countries' })).toBeNull();
    expect(screen.queryByRole('link', { name: '© OpenStreetMap contributors' })).toBeNull();
  });

  it('opens the menu where its pin lies in a region of no country: the Maiden Tower in the Caspian Sea', async () => {
    const azerbaijan = country(17, 'Azerbaijan');
    show(read({
      sources: [{ scheme: 'wikidata', externalId: 'Q842822', countries: [azerbaijan] }],
      pin: { id: 701, name: 'Caspian Sea', country: null },
      now: [{ id: 701, name: 'Caspian Sea', country: null }],
      choices: [{ country: azerbaijan, pinned: false, leaves: [leaf(702, 'Absheron', 123)] }],
    }), 1435);
    expect(await screen.findByText('Its pin is in the Caspian Sea, and Wikidata names Azerbaijan.')).toBeTruthy();
    expect(openMenu()).toEqual([['AzerbaijanWikidata names it · 123 m from its pin', false]]);
  });

  it('draws nothing where no base layer names its countries', async () => {
    show(read({ worldViewId: null, ground: 'none' }));
    await waitFor(() => expect(mockedRead).toHaveBeenCalled());
    expect(screen.queryByText('Countries')).toBeNull();
  });
});
