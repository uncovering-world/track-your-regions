/**
 * The card for two data sources that describe one place differently (#1246),
 * as a table (#2703), on Rila Monastery: UNESCO calls it "Rila Monastery",
 * Wikidata "Monastery of Saint John of Rila", each with its own photograph; the
 * points stand 8 m apart and only Wikidata has a subtitle, so neither is asked.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReviewQueueItem } from '../../api/reviewQueue';

vi.mock('../../api/curation', () => ({ chooseSourceViews: vi.fn(), suggestSourceViews: vi.fn(), editExperience: vi.fn() }));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ isAdmin: false }) }));
vi.mock('../shared/PointPreviewDialog', () => ({
  PointPreviewDialog: ({ open, name, pins, movedTo }: {
    open: boolean; name: string; movedTo?: unknown;
    pins?: readonly { label: string; action?: { label: string; onPick: () => void } }[];
  }) => (
    open
      ? (
        <div data-testid="the-map-dialog" data-name={name} data-pins={pins?.map(pin => pin.label).join(' | ')} data-moved={String(movedTo !== undefined)}>
          {pins?.map(pin => pin.action && (
            <button key={pin.label} onClick={pin.action.onPick}>{pin.action.label}: {pin.label}</button>
          ))}
        </div>
      )
      : null
  ),
}));

import { chooseSourceViews, editExperience, suggestSourceViews } from '../../api/curation';
import { AnswerBenchContext, type AnswerRow, type AnswerStage } from '../../hooks/useReviewAnswer';
import { SourcesCard } from './SourcesCard';

const mockedChoose = chooseSourceViews as unknown as ReturnType<typeof vi.fn>;
const mockedEdit = editExperience as unknown as ReturnType<typeof vi.fn>;
const mockedSuggest = suggestSourceViews as unknown as ReturnType<typeof vi.fn>;

const UNESCO = {
  kind_name: 'World Heritage Sites', source_name: 'UNESCO World Heritage Sites', latitude: null, longitude: null,
  external_id: '216', component: false, source_page: 'https://whc.unesco.org/en/list/216',
};
const WIKIDATA = {
  kind_name: 'Places of worship', source_name: 'Places of worship', latitude: null, longitude: null,
  external_id: 'Q207945', component: false, source_page: 'https://whc.unesco.org/en/list/216',
};

const RILA = {
  id: 450, external_id: '216', name: 'Rila Monastery', kind_id: 1, kind_name: 'World Heritage Sites',
  missing_since: null, source_membership: 'present', gone: false, kind: 'sources', proposed: null,
  source_views: [
    {
      field: 'name',
      views: [
        { ...UNESCO, membership_id: 379, value: 'Rila Monastery', image_url: null, image_credit: null, shown: true },
        { ...WIKIDATA, membership_id: 3045, value: 'Monastery of Saint John of Rila', image_url: null, image_credit: null, shown: false },
      ],
    },
    {
      field: 'imageUrl',
      views: [
        { ...UNESCO, membership_id: 379, value: null, image_url: 'http://commons.wikimedia.org/wiki/Special:FilePath/Klosterkirche%20des%20Rilaklosters.jpg', image_credit: null, shown: true },
        { ...WIKIDATA, membership_id: 3045, value: null, image_url: 'http://commons.wikimedia.org/wiki/Special:FilePath/Rila%20Monastery%2C%20August%202013.jpg', image_credit: { author: 'Raggatt2000', license: 'CC BY-SA 3.0' }, shown: false },
      ],
    },
  ],
  quiet_fields: [
    { field: 'subtitle', why: 'one_source', metres: null },
    { field: 'location', why: 'agree', metres: 8 },
  ],
} as unknown as ReviewQueueItem;

/**
 * The Statue of Liberty (#1975): the World Heritage list resolves its site to
 * Liberty Island, Public art reads the statue, and each links its own article.
 */
const LIBERTY = {
  ...RILA, id: 382, external_id: '307', name: 'Statue of Liberty',
  source_views: [{
    field: 'wikipediaUrl',
    views: [
      { ...UNESCO, external_id: '307', source_page: 'https://whc.unesco.org/en/list/307', membership_id: 327, value: 'https://en.wikipedia.org/wiki/Liberty_Island', image_url: null, image_credit: null, shown: true },
      { ...WIKIDATA, external_id: 'Q9202', source_page: 'https://whc.unesco.org/en/list/307', kind_name: 'Public art', source_name: 'Public art', membership_id: 542, value: 'https://en.wikipedia.org/wiki/Statue_of_Liberty', image_url: null, image_credit: null, shown: false },
    ],
  }],
  quiet_fields: [],
} as unknown as ReviewQueueItem;

/**
 * Component 1209-002 of the Tequila landscape (#2158), on dev 2026-10-30: the
 * World Heritage list's record names it "Zona nucleo 02, …" and gives its
 * point to the whole minute, written 20.6833305556; Archaeology reads
 * Guachimontones' item 2,377 m away.
 */
const GUACHIMONTONES = {
  ...RILA, id: 35451, external_id: 'part:7546', name: 'Zona nucleo 02, Zona arqueológica Los Guachimontones de Teuchitlán',
  part_of: {
    id: 33017, name: 'Agave Landscape and Ancient Industrial Facilities of Tequila', unesco_id: '1209',
    unesco_url: 'https://whc.unesco.org/en/list/1209', component_ref: '1209-002',
  },
  source_views: [{
    field: 'location',
    metres: 2377,
    views: [
      {
        ...UNESCO, external_id: '1209-002', component: true, source_page: 'https://whc.unesco.org/en/list/1209',
        membership_id: 119240, value: null, image_url: null, image_credit: null,
        latitude: 20.6833305556, longitude: -103.816666667, shown: true,
      },
      {
        ...WIKIDATA, kind_name: 'Archaeology', source_name: 'Archaeology', external_id: 'Q2989048', source_page: null,
        membership_id: 124564, value: null, image_url: null, image_credit: null,
        latitude: 20.6951491, longitude: -103.8357192, shown: false,
      },
    ],
  }],
  quiet_fields: [],
} as unknown as ReviewQueueItem;

function renderCard(onDone = vi.fn(), item = RILA) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SourcesCard item={item} onDone={onDone} />
    </QueryClientProvider>,
  );
  return onDone;
}

describe('a place two sources describe differently', () => {
  beforeEach(() => {
    mockedChoose.mockReset();
    mockedEdit.mockReset();
    mockedEdit.mockResolvedValue({});
    mockedSuggest.mockReset();
    mockedSuggest.mockResolvedValue({ configured: false, suggestions: [] });
  });

  const radio = (name: string | RegExp) => screen.getByRole('radio', { name });

  it("shows a column per source's record, readers' value tinted and chosen, and names what it does not ask (#2703)", () => {
    renderCard();

    expect(screen.getAllByRole('columnheader').map(head => head.textContent))
      .toEqual(['Field', 'UNESCO 216World Heritage Sites', 'Wikidata Q207945Places of worship']);
    expect(radio('Name: UNESCO World Heritage Sites')).toBeChecked();
    expect(radio('Name: Places of worship')).not.toBeChecked();
    expect(screen.getAllByText('readers see this')).toHaveLength(2);
    expect(screen.getByText('Location: 8 m apart, not asked. Only one source has: subtitle.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Keep what readers see' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Save my choices' })).toBeDisabled();
  });

  it("links each column's record: the item a Wikidata kind reads and the site's page (#2158)", () => {
    renderCard();

    expect(screen.getByRole('link', { name: 'Wikidata Q207945' })).toHaveAttribute('href', 'https://www.wikidata.org/wiki/Q207945');
    expect(screen.getByRole('link', { name: 'UNESCO 216' })).toHaveAttribute('href', 'https://whc.unesco.org/en/list/216');
  });

  it('heads one column by both kinds that read one item, and a pick of either value picks it (#2212)', async () => {
    // The Golden Gate in Vladimir on dev, 2026-11-01: the World Heritage list's
    // component calls it "The Golden Gate"; Monuments & memorials and Public art
    // read one item, Q775020, and both say "Golden Gate".
    const view = (over: object) => ({ value: null, image_url: null, image_credit: null, latitude: null, longitude: null, shown: false, ...over });
    const golden = {
      ...RILA, id: 11713, external_id: 'component:13771', name: 'Golden Gate',
      source_views: [{
        field: 'name',
        views: [
          view({ ...UNESCO, external_id: '633-002', component: true, membership_id: 501, value: 'The Golden Gate', shown: false }),
          view({ ...WIKIDATA, kind_name: 'Monuments & memorials', source_name: 'Monuments & memorials', external_id: 'Q775020', membership_id: 502, value: 'Golden Gate', shown: true }),
          view({ ...WIKIDATA, kind_name: 'Public art', source_name: 'Public art', external_id: 'Q775020', membership_id: 503, value: 'Golden Gate' }),
        ],
      }],
      quiet_fields: [],
    } as unknown as ReviewQueueItem;
    mockedChoose.mockResolvedValue({ changed: [] });
    renderCard(vi.fn(), golden);

    // Two columns, not three: the two kinds that read Q775020 head one, the item named once.
    expect(screen.getAllByRole('radio')).toHaveLength(2);
    expect(screen.getByText('Monuments & memorials, Public art')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Wikidata Q775020' })).toHaveLength(1);
    expect(radio('Name: Monuments & memorials and Public art')).toBeChecked();

    fireEvent.click(screen.getByRole('button', { name: 'Keep what readers see' }));
    await waitFor(() => expect(mockedChoose).toHaveBeenCalledWith(11713, [{ field: 'name', membershipId: 502 }]));
  });

  it('asks one value once, in one group of radios a fact holds, and keeps the other apart (#2212, #2703)', () => {
    // The Piazza del Duomo in Pisa: the World Heritage record and Squares &
    // streets' item link the Piazza dei Miracoli, Places of worship's the cathedral.
    const view = (over: object) => ({ value: null, image_url: null, image_credit: null, latitude: null, longitude: null, shown: false, ...over });
    const miracoli = 'https://en.wikipedia.org/wiki/Piazza_dei_Miracoli';
    const pisa = {
      ...RILA, id: 613, external_id: '395', name: 'Piazza del Duomo, Pisa',
      source_views: [{
        field: 'wikipediaUrl',
        views: [
          view({ ...UNESCO, external_id: '395', source_page: 'https://whc.unesco.org/en/list/395', membership_id: 601, value: miracoli, shown: true }),
          view({ ...WIKIDATA, external_id: 'Q1754247', membership_id: 602, value: 'https://en.wikipedia.org/wiki/Pisa_Cathedral' }),
          view({ ...WIKIDATA, kind_name: 'Squares & streets', source_name: 'Squares & streets', external_id: 'Q750245', membership_id: 603, value: miracoli }),
        ],
      }],
      quiet_fields: [],
    } as unknown as ReviewQueueItem;
    renderCard(vi.fn(), pisa);

    expect(screen.getAllByRole('columnheader')).toHaveLength(4);
    // Two values, two radios, one native group: the arrow keys move between them.
    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(2);
    expect(new Set(radios.map(one => one.getAttribute('name'))).size).toBe(1);
    const miracoliRadio = radio('Wikipedia article: UNESCO World Heritage Sites and Squares & streets');
    expect(miracoliRadio).toBeChecked();
    // The record that holds the same value points to the one asked, with no radio of its own.
    expect(screen.getByText('the same as UNESCO World Heritage Sites')).toBeInTheDocument();
    fireEvent.click(radio('Wikipedia article: Places of worship'));
    expect(miracoliRadio).not.toBeChecked();
    expect(radio('Wikipedia article: Places of worship')).toBeChecked();
  });

  it("names a component's record as the list's, linked to the table of the property's parts (#2158, #2183)", () => {
    renderCard(vi.fn(), GUACHIMONTONES);

    const property = screen.getByRole('link', { name: 'Agave Landscape and Ancient Industrial Facilities of Tequila' });
    expect(property).toHaveAttribute('href', 'https://whc.unesco.org/en/list/1209');
    expect(screen.getByRole('link', { name: 'UNESCO component 1209-002' })).toHaveAttribute('href', 'https://whc.unesco.org/en/list/1209/maps/');
    expect(screen.getByRole('link', { name: 'Wikidata Q2989048' })).toHaveAttribute('href', 'https://www.wikidata.org/wiki/Q2989048');
  });

  it('says how far apart the points stand and which one is given only to the whole minute (#2158)', () => {
    renderCard(vi.fn(), GUACHIMONTONES);

    expect(screen.getByText('2.4 km apart')).toBeTruthy();
    const rough = screen.getAllByText(/^given only to the whole minute: anywhere in a cell of about 1\.7 × 1\.9 km$/);
    expect(rough).toHaveLength(1);
    expect(rough[0].closest('label')?.textContent).toContain('20.68333, -103.81667');
  });

  it("shows each source's point on one map, labelled with the source and never as a move (#2202)", () => {
    renderCard(vi.fn(), GUACHIMONTONES);
    fireEvent.click(screen.getByRole('button', { name: 'both on the map' }));

    const dialog = screen.getByTestId('the-map-dialog');
    expect(dialog.dataset.name).toBe('Zona nucleo 02, Zona arqueológica Los Guachimontones de Teuchitlán: where each source puts it');
    expect(dialog.dataset.pins).toBe('UNESCO World Heritage Sites · readers see | Archaeology');
    expect(dialog.dataset.moved).toBe('false');
  });

  it("answers the point from the map: a pin's keep is that source's choice, sent with the other choices as they stand", async () => {
    // Rila asked about its name and its point: Wikidata's name picked first, then
    // Wikidata's point kept from the map, the pin readers do not see yet, and one
    // call carries both.
    const twoFields = {
      ...RILA,
      source_views: [RILA.source_views![0], {
        field: 'location',
        metres: 8,
        views: [
          { ...UNESCO, membership_id: 379, value: null, image_url: null, image_credit: null, latitude: 42.1333, longitude: 23.3400, shown: true },
          { ...WIKIDATA, membership_id: 3045, value: null, image_url: null, image_credit: null, latitude: 42.1334, longitude: 23.3401, shown: false },
        ],
      }],
      quiet_fields: [],
    } as unknown as ReviewQueueItem;
    mockedChoose.mockResolvedValue({ changed: ['name', 'location'] });
    const onDone = renderCard(vi.fn(), twoFields);
    fireEvent.click(radio('Name: Places of worship'));
    fireEvent.click(screen.getByRole('button', { name: 'both on the map' }));
    fireEvent.click(screen.getByRole('button', { name: 'keep this point: Places of worship' }));

    await waitFor(() => expect(mockedChoose).toHaveBeenCalledWith(450, [
      { field: 'name', membershipId: 3045 },
      { field: 'location', membershipId: 3045 },
    ]));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith('Rila Monastery: now shows name, where it is from the source you chose'));
    expect(screen.queryByTestId('the-map-dialog')).toBeNull();
  });

  it('counts the points where more than two sources place the place', () => {
    const field = GUACHIMONTONES.source_views![0];
    const three = {
      ...GUACHIMONTONES,
      source_views: [{
        ...field,
        views: [...field.views, {
          ...WIKIDATA, kind_name: 'Monuments & memorials', source_name: 'Monuments & memorials', external_id: 'Q2989048',
          source_page: null, membership_id: 130001, value: null, image_url: null, image_credit: null,
          latitude: 20.69, longitude: -103.83, shown: false,
        }],
      }],
    } as unknown as ReviewQueueItem;
    renderCard(vi.fn(), three);
    fireEvent.click(screen.getByRole('button', { name: 'all 3 on the map' }));

    expect(screen.getByTestId('the-map-dialog').dataset.pins)
      .toBe('UNESCO World Heritage Sites · readers see | Archaeology | Monuments & memorials');
  });

  it("saves Wikidata's name and keeps UNESCO's picture", async () => {
    mockedChoose.mockResolvedValue({ experienceId: 450, fields: ['name', 'imageUrl'], changed: ['name'] });
    const onDone = renderCard();

    fireEvent.click(radio('Name: Places of worship'));
    fireEvent.click(screen.getByRole('button', { name: 'Save my choices' }));

    await waitFor(() => expect(mockedChoose).toHaveBeenCalledWith(450, [
      { field: 'name', membershipId: 3045 }, { field: 'imageUrl', membershipId: 379 },
    ]));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(
      'Rila Monastery: now shows name from the source you chose',
    ));
  });

  const ARTICLE = 'Name: the title of its English Wikipedia article';
  const TITLED = { ...RILA, article_name: 'Rila monastery complex' } as ReviewQueueItem;

  it("offers the title of its English article beside the sources' names, and saves it with the other choices (#3476)", async () => {
    mockedChoose.mockResolvedValue({ experienceId: 450, fields: ['name', 'imageUrl'], changed: ['imageUrl'] });
    const onDone = renderCard(vi.fn(), TITLED);

    fireEvent.click(radio('Name: Places of worship'));
    fireEvent.click(radio(ARTICLE));
    expect(radio('Name: Places of worship')).not.toBeChecked();
    fireEvent.click(radio('Picture: Places of worship'));
    fireEvent.click(screen.getByRole('button', { name: 'Save my choices' }));

    await waitFor(() => expect(mockedChoose).toHaveBeenCalledWith(450, [
      { field: 'name', membershipId: null }, { field: 'imageUrl', membershipId: 3045 },
    ]));
    expect(mockedEdit).toHaveBeenCalledWith(450, { name: 'Rila monastery complex' });
    expect(mockedEdit.mock.invocationCallOrder[0]).toBeLessThan(mockedChoose.mock.invocationCallOrder[0]);
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(
      'Named “Rila monastery complex”, now shows picture from the source you chose',
    ));
  });

  it('writes no name when a source’s name is picked after the title, or what readers see is kept', async () => {
    mockedChoose.mockResolvedValue({ experienceId: 450, fields: [], changed: [] });
    renderCard(vi.fn(), TITLED);
    fireEvent.click(radio(ARTICLE));
    fireEvent.click(radio('Name: Places of worship'));
    expect(radio(ARTICLE)).not.toBeChecked();
    fireEvent.click(radio(ARTICLE));
    fireEvent.click(screen.getByRole('button', { name: 'Keep what readers see' }));
    await waitFor(() => expect(mockedChoose).toHaveBeenCalledWith(450, [
      { field: 'name', membershipId: 379 }, { field: 'imageUrl', membershipId: 379 },
    ]));
    expect(mockedEdit).not.toHaveBeenCalled();
  });

  it('says the name is written where the choice after it is refused', async () => {
    mockedChoose.mockRejectedValue(new Error('Another curator answered this place a moment ago.'));
    const onDone = renderCard(vi.fn(), TITLED);
    fireEvent.click(radio(ARTICLE));
    fireEvent.click(screen.getByRole('button', { name: 'Save my choices' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Not saved. Another curator answered this place a moment ago.');
    expect(onDone).toHaveBeenCalledWith('Named “Rila monastery complex”');
  });

  it('keeps the name written when the choices are saved again after a refusal', async () => {
    mockedChoose.mockRejectedValueOnce(new Error('Try again in a moment.'));
    const client = new QueryClient();
    const drawn = (item: ReviewQueueItem) => (
      <QueryClientProvider client={client}><SourcesCard item={item} onDone={vi.fn()} /></QueryClientProvider>
    );
    const { rerender } = render(drawn(TITLED));
    fireEvent.click(radio('Name: Places of worship'));
    fireEvent.click(radio(ARTICLE));
    fireEvent.click(radio('Picture: Places of worship'));
    fireEvent.click(screen.getByRole('button', { name: 'Save my choices' }));
    await screen.findByRole('alert');

    // The place read again: its name is the title, which no source gives.
    rerender(drawn({
      ...TITLED, name: 'Rila monastery complex',
      source_views: TITLED.source_views!.map(field => (field.field === 'name'
        ? { ...field, views: field.views.map(view => ({ ...view, shown: false })) } : field)),
    }));
    expect(radio('Name: UNESCO World Heritage Sites')).not.toBeChecked();
    expect(radio('Name: Places of worship')).not.toBeChecked();
    mockedChoose.mockResolvedValue({ experienceId: 450, fields: ['name', 'imageUrl'], changed: ['imageUrl'] });
    fireEvent.click(screen.getByRole('button', { name: 'Save my choices' }));
    await waitFor(() => expect(mockedChoose).toHaveBeenLastCalledWith(450, [
      { field: 'name', membershipId: null }, { field: 'imageUrl', membershipId: 3045 },
    ]));
    expect(mockedEdit).toHaveBeenCalledTimes(1);
  });

  it('does not choose another title read again in place of the one picked', () => {
    const client = new QueryClient();
    const drawn = (item: ReviewQueueItem) => (
      <QueryClientProvider client={client}><SourcesCard item={item} onDone={vi.fn()} /></QueryClientProvider>
    );
    const { rerender } = render(drawn(TITLED));
    fireEvent.click(radio(ARTICLE));
    expect(radio(ARTICLE)).toBeChecked();
    rerender(drawn({ ...TITLED, article_name: 'Rila monastic complex' }));
    expect(radio(ARTICLE)).not.toBeChecked();
    expect(radio('Name: UNESCO World Heritage Sites')).toBeChecked();
  });

  it('offers no title a source already gives, and none where the name is not asked', () => {
    renderCard(vi.fn(), { ...RILA, article_name: 'Rila Monastery' } as ReviewQueueItem);
    expect(screen.queryByRole('radio', { name: ARTICLE })).toBeNull();
    renderCard(vi.fn(), { ...LIBERTY, article_name: 'Liberty Enlightening the World' } as ReviewQueueItem);
    expect(screen.queryByRole('radio', { name: ARTICLE })).toBeNull();
  });

  it("marks the value Jev is sure of as suggested, with no figure, and chooses nothing for the curator", async () => {
    mockedSuggest.mockResolvedValue({ configured: true, suggestions: [
      { field: 'name', membershipId: 3045, confidence: 0.96 },
      { field: 'imageUrl', membershipId: 3045, confidence: 0.6 },
    ] });
    renderCard();

    expect(await screen.findAllByText('suggested')).toHaveLength(1);
    expect(screen.queryByText(/%/)).toBeNull();
    expect(radio('Name: Places of worship')).not.toBeChecked();
  });

  it('offers the article each source links, by its title, linked to read it (#1975)', async () => {
    mockedChoose.mockResolvedValue({ experienceId: 382, fields: ['wikipediaUrl'], changed: ['wikipediaUrl'] });
    renderCard(vi.fn(), LIBERTY);

    expect(screen.getByText('Wikipedia article')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Statue of Liberty' })).toHaveAttribute('href', 'https://en.wikipedia.org/wiki/Statue_of_Liberty');
    expect(screen.getByRole('link', { name: 'Liberty Island' })).toBeTruthy();

    fireEvent.click(radio('Wikipedia article: Public art'));
    fireEvent.click(screen.getByRole('button', { name: 'Save my choices' }));
    await waitFor(() => expect(mockedChoose).toHaveBeenCalledWith(382, [{ field: 'wikipediaUrl', membershipId: 542 }]));
  });
});

describe('an answer on the sources card (#2718)', () => {
  beforeEach(() => {
    mockedChoose.mockReset();
    mockedSuggest.mockReset();
    mockedSuggest.mockResolvedValue({ configured: false, suggestions: [] });
  });

  it('works on the button pressed at once, and holds the other answer until it lands', async () => {
    let land: (value: unknown) => void = () => {};
    mockedChoose.mockReturnValue(new Promise(resolve => { land = resolve; }));
    renderCard();
    fireEvent.click(screen.getByRole('radio', { name: 'Name: Places of worship' }));
    const save = screen.getByRole('button', { name: 'Save my choices' });
    fireEvent.click(save);
    expect(save.getAttribute('aria-busy')).toBe('true');
    expect(screen.getByRole('button', { name: 'Keep what readers see' })).toBeDisabled();
    land({ changed: ['name'] });
    await waitFor(() => expect(save.getAttribute('aria-busy')).toBeNull());
  });

  it('says on the card why an answer was not saved, and tells nothing as done', async () => {
    mockedChoose.mockRejectedValue(new Error('Another curator answered this place a moment ago.'));
    const onDone = renderCard();
    fireEvent.click(screen.getByRole('button', { name: 'Keep what readers see' }));
    expect((await screen.findByRole('alert')).textContent)
      .toBe('Not saved. Another curator answered this place a moment ago.');
    expect(onDone).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Keep what readers see' })).toBeEnabled();
  });

  it('steps the card aside on the review page under the answer given', async () => {
    mockedChoose.mockResolvedValue({ changed: [] });
    const stepAside = vi.fn((row: AnswerRow, said: string) => ({ id: 1, row, said, saved: false, savedMark: null }));
    const stage: AnswerStage = {
      stepAside, saved: vi.fn(), refused: vi.fn(), refusalFor: () => null, clearRefusal: vi.fn(),
    };
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AnswerBenchContext.Provider value={{ row: { key: 'sources:450', id: 450, name: 'Rila Monastery' }, stage }}>
          <SourcesCard item={RILA} onDone={vi.fn()} />
        </AnswerBenchContext.Provider>
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Keep what readers see' }));
    await waitFor(() => expect(stepAside).toHaveBeenCalledWith(expect.objectContaining({ id: 450 }), 'Kept what readers see'));
  });
});
