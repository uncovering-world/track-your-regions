/**
 * An arrival's card shows the place itself (#2185), then a table of what it was
 * read as (#2703): the Dormition Cathedral in Kharkiv in its article's first
 * sentence, then "Kind | Towers · Bell tower | Wikidata", why the rule let it in
 * and where it stands, and the answers under the table, current first. What the
 * rule weighed folds below them (#2650): Turin Cathedral against its run's bars
 * and the kind's median.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReviewQueueItem } from '../../api/reviewQueue';

vi.mock('../../api/articleLeads', () => ({ fetchArticleLead: vi.fn() }));
vi.mock('../../api/kindRule', () => ({ fetchKindRule: vi.fn() }));
vi.mock('../../api/admissionFigures', () => ({ fetchAdmissionFigures: vi.fn() }));

import { fetchArticleLead } from '../../api/articleLeads';
import { fetchKindRule } from '../../api/kindRule';
import { fetchAdmissionFigures, type AdmissionFigures } from '../../api/admissionFigures';
import { GatedCard, leadStaleTime } from './WaitingToPublish';
import type { GatedGroup } from './gatedGroup';

const mockedLead = vi.mocked(fetchArticleLead);
const mockedRule = vi.mocked(fetchKindRule);
const mockedFigures = vi.mocked(fetchAdmissionFigures);

/** Turin Cathedral as run 1054 read it, against that run's world bars and the kind's median; the item is the fixture's own. */
const TURIN: AdmissionFigures = {
  place: { editions: 33, readers: 89_050, guide: true, atlas: null, heritage: null },
  bars: { editions: 16, readers: 48_299, guidedReaders: 10_351, year: '2025-11 to 2026-10' },
  median: { editions: 9, readers: 11_076, places: 8_687 },
  world: null, nearby: null, languages: [],
  item: 'Q9870002', wikipediaUrl: 'https://en.wikipedia.org/wiki/Turin_Cathedral',
};

const DORMITION = { id: 47120, external_id: 'Q4129512', name: 'Dormition Cathedral, Kharkiv' };
const ARTICLE = 'https://en.wikipedia.org/wiki/Dormition_Cathedral,_Kharkiv';

function arrival(over: Partial<ReviewQueueItem> = {}): ReviewQueueItem {
  return {
    ...DORMITION, kind_id: 7, kind_name: 'Towers', kind_type: 'bell-tower', membership_id: 88,
    missing_since: null, source_membership: 'present', gone: false,
    kind: 'arrival', proposed: null, wikipedia_url: ARTICLE,
    object_description: 'cathedral in Kharkiv, Ukraine',
    pending_locations: 0, pending_treasures: 0, pending_points: [], pending_works: [],
    ...over,
  };
}

let client: QueryClient;

function renderCard(item: ReviewQueueItem, reuse?: QueryClient) {
  const sections: GatedGroup[] = [{ ...DORMITION, membershipId: item.membership_id ?? null, arrival: item }];
  client = reuse ?? new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <GatedCard sections={sections} onDone={() => {}} />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

/** A row of the card's own table, the first one on the card. */
const factRow = (label: string) => within(screen.getAllByRole('table')[0]).getByText(label).closest('tr') as HTMLElement;
/** The table the fold opens, under the card's own. */
async function foldTable() {
  await vi.waitFor(() => expect(screen.getAllByRole('table')).toHaveLength(2));
  return screen.getAllByRole('table')[1];
}

beforeEach(() => {
  mockedLead.mockReset();
  mockedRule.mockReset().mockResolvedValue({ keptOut: null, world: null, surroundings: null });
  mockedFigures.mockReset().mockResolvedValue({ ...TURIN, bars: null, median: null });
});

describe("an arrival's card is a table of what it was read as, its answers under it (#2185, #2650, #2703)", () => {
  it('shows the place, the table, then the answers current first, and the day it arrived', async () => {
    mockedLead.mockResolvedValue(null);
    renderCard(arrival({ latitude: 49.9921, longitude: 36.2307, first_asked_at: '2026-11-03T10:00:00Z' }));

    expect(screen.queryByRole('heading', { name: 'Is this a tower?' })).toBeNull();
    expect(within(factRow('Kind')).getByText('Towers · Bell tower')).toBeInTheDocument();
    expect(within(factRow('Kind')).getByRole('link', { name: 'Wikidata' }))
      .toHaveAttribute('href', 'https://www.wikidata.org/wiki/Q4129512#P31');
    expect(factRow('Location').textContent).toContain('49.9921, 36.2307');
    const place = screen.getByRole('heading', { name: 'Dormition Cathedral, Kharkiv' });
    const keep = screen.getByRole('button', { name: 'Keep it out' });
    expect(place.compareDocumentPosition(keep) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const answers = keep.parentElement!;
    expect(within(answers).getAllByRole('button').map(button => button.textContent)).toEqual(['Keep it out', 'Let it in', 'Another kind']);
    expect(screen.getByText(/^Arrived (3 Nov 2026|Nov 3, 2026)\. Nobody but a curator sees it until it is let in\.$/)).toBeInTheDocument();
    expect(screen.queryByText(/run \d/i)).toBeNull();
    expect(mockedLead).toHaveBeenCalledWith(DORMITION.id);
  });

  it("says the rule let Turin Cathedral in over the bars, and folds its figures against the bar and the kind's median", async () => {
    mockedLead.mockResolvedValue(null);
    mockedFigures.mockResolvedValue(TURIN);
    renderCard(arrival({ name: 'Turin Cathedral', kind_id: 4, kind_name: 'Places of worship', kind_type: null }));

    expect(await screen.findByText('Over the world tier’s bars')).toBeInTheDocument();
    expect(within(factRow('Why it is in')).getByText('the kind’s rule')).toBeInTheDocument();
    expect(mockedFigures).toHaveBeenCalledWith(88);

    const fold = screen.getByRole('button', { name: 'What we read about it, and where' });
    expect(fold).toHaveAttribute('aria-expanded', 'false');
    fold.click();
    const table = await foldTable();
    const rows = within(table).getAllByRole('row').map((row) => row.textContent);
    expect(rows[0]).toMatch(/^FieldTurin CathedralThe barKind’s median.*Read from$/);
    expect(rows[1]).toBe('Wikipedia editions33169Wikipedia ↗');
    expect(rows[2]).toBe('Readers a year89,05048,29911,076Page views ↗');
    expect(within(table).getByRole('link', { name: 'Wikipedia ↗' }))
      .toHaveAttribute('href', 'https://www.wikidata.org/wiki/Q9870002#sitelinks-wikipedia');
    expect(screen.getByText('The bars are those of the run that judged it. Readers are counted from November 2025 to October 2026.')).toBeInTheDocument();
  });

  it('folds the marks and the readers bar they open on an arrival a mark let in', async () => {
    mockedLead.mockResolvedValue(null);
    mockedFigures.mockResolvedValue({ ...TURIN, place: { editions: 9, readers: 12_000, guide: true, atlas: false, heritage: false } });
    renderCard(arrival({
      name: 'Turin Cathedral', kind_id: 4, kind_name: 'Places of worship', kind_type: null,
      admission_whys: [{ kindId: 4, why: { code: 'admitted-by-a-mark', evidence: { editions: 9, readers: 12_000, guide: true, atlas: false, heritage: false } } }],
    }));

    fireEvent.click(await screen.findByRole('button', { name: 'What we read about it, and where' }));
    const rows = within(await foldTable()).getAllByRole('row').map((row) => row.textContent);
    expect(rows).toContain('Readers a year, where a guide uses it12,00010,351Page views ↗');
    expect(rows).toContain('A travel guide uses itYesWikivoyage ↗');
  });

  it("folds no marks, and claims no other kind's door, on an arrival another kind let in by a mark", async () => {
    mockedLead.mockResolvedValue(null);
    mockedFigures.mockResolvedValue(TURIN);
    renderCard(arrival({
      name: 'Turin Cathedral', kind_id: 4, kind_name: 'Places of worship', kind_type: null,
      admission_whys: [{ kindId: 6, why: { code: 'admitted-by-a-mark', evidence: { editions: 9, readers: 12_000, guide: true, atlas: false, heritage: false } } }],
    }));

    expect(await screen.findByText('Over the world tier’s bars')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'What we read about it, and where' }));
    const rows = within(await foldTable()).getAllByRole('row').map((row) => row.textContent);
    expect(rows).toHaveLength(3);
  });

  it('says a figures read failed and asks again, the answers standing', async () => {
    mockedLead.mockResolvedValue(null);
    mockedFigures.mockRejectedValueOnce(new Error('503')).mockResolvedValue(TURIN);
    renderCard(arrival({ name: 'Turin Cathedral', kind_id: 4, kind_name: 'Places of worship', kind_type: null }));

    expect(await screen.findByText(/The figures the rule read could not be loaded\./)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Let it in' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('button', { name: 'What we read about it, and where' })).toBeInTheDocument();
  });

  it('shows a dash for a bar no run read, and claims nothing it cannot back', async () => {
    mockedLead.mockResolvedValue(null);
    renderCard(arrival({ name: 'Turin Cathedral', kind_id: 4, kind_name: 'Places of worship', kind_type: null }));

    const fold = await screen.findByRole('button', { name: 'What we read about it, and where' });
    expect(screen.queryByText('Why it is in')).toBeNull();
    fold.click();
    const rows = within(await foldTable()).getAllByRole('row').map((row) => row.textContent);
    expect(rows[1]).toBe('Wikipedia editions33——Wikipedia ↗');
  });

  it("shows the place in its article's first sentence, the article linked once from the head's links", async () => {
    mockedLead.mockResolvedValue({
      placeId: DORMITION.id, title: 'Dormition Cathedral, Kharkiv', url: ARTICLE,
      sentence: 'The Dormition Cathedral is an Orthodox cathedral in Kharkiv, with a 90 m bell tower.',
    });
    renderCard(arrival());

    expect(await screen.findByText(/The Dormition Cathedral is an Orthodox cathedral in Kharkiv/)).toBeInTheDocument();
    // The article is linked once, and the source's description gives way to the sentence.
    expect(screen.getAllByRole('link', { name: 'Wikipedia' })).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Wikipedia' })).toHaveAttribute('href', ARTICLE);
    expect(screen.queryByText('cathedral in Kharkiv, Ukraine')).toBeNull();
  });

  it("keeps the source's description where no article's sentence was read", async () => {
    mockedLead.mockResolvedValue(null);
    renderCard(arrival());

    expect(await screen.findByText('cathedral in Kharkiv, Ukraine')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Wikipedia' })).toHaveAttribute('href', ARTICLE);
  });

  it('reads the sentence again once the place names another article', async () => {
    mockedLead.mockResolvedValue(null);
    const { rerender } = renderCard(arrival());
    await vi.waitFor(() => expect(mockedLead).toHaveBeenCalledTimes(1));
    rerender(
      <QueryClientProvider client={client}>
        <GatedCard sections={[{ ...DORMITION, membershipId: 88, arrival: arrival({ wikipedia_url: `${ARTICLE}_(church)` }) }]}
          onDone={() => {}} />
      </QueryClientProvider>,
    );
    await vi.waitFor(() => expect(mockedLead).toHaveBeenCalledTimes(2));
  });

  it("drops a sentence and its link once the place's article is cleared", async () => {
    mockedLead.mockResolvedValue({
      placeId: DORMITION.id, title: 'Dormition Cathedral, Kharkiv', url: ARTICLE,
      sentence: 'The Dormition Cathedral is an Orthodox cathedral in Kharkiv.',
    });
    const { rerender } = renderCard(arrival());
    expect(await screen.findByText(/The Dormition Cathedral is an Orthodox cathedral/)).toBeInTheDocument();

    rerender(
      <MemoryRouter>
        <QueryClientProvider client={client}>
          <GatedCard sections={[{ ...DORMITION, membershipId: 88, arrival: arrival({ wikipedia_url: null }) }]} onDone={() => {}} />
        </QueryClientProvider>
      </MemoryRouter>,
    );
    expect(screen.queryByText(/The Dormition Cathedral is an Orthodox cathedral/)).toBeNull();
    expect(screen.queryByRole('link', { name: 'Wikipedia' })).toBeNull();
    expect(screen.getByText('cathedral in Kharkiv, Ukraine')).toBeInTheDocument();
  });

  it('keeps a sentence for good, and asks again a minute after Wikipedia gave none', () => {
    expect(leadStaleTime({ state: { data: { sentence: 'The Dormition Cathedral is a cathedral.' } } })).toBe(Infinity);
    expect(leadStaleTime({ state: { data: null } })).toBe(60_000);
  });

  it('shows the sentence when the card opens again a minute after Wikipedia gave none', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      mockedLead.mockResolvedValueOnce(null);
      const first = renderCard(arrival());
      const kept = client;
      // The empty answer is in the cache before the card closes.
      await vi.waitFor(() => expect(kept.getQueryCache().findAll({ queryKey: ['curation', 'articleLead'] })[0]?.state.status)
        .toBe('success'));
      first.unmount();

      vi.setSystemTime(Date.now() + 61_000);
      mockedLead.mockResolvedValueOnce({
        placeId: DORMITION.id, title: 'Dormition Cathedral, Kharkiv', url: ARTICLE,
        sentence: 'The Dormition Cathedral is an Orthodox cathedral in Kharkiv.',
      });
      renderCard(arrival(), kept);
      expect(await screen.findByText(/The Dormition Cathedral is an Orthodox cathedral/)).toBeInTheDocument();
      expect(mockedLead).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('asks for no sentence for a place with no article', () => {
    renderCard(arrival({ wikipedia_url: null }));
    expect(mockedLead).not.toHaveBeenCalled();
  });

  it('keeps it out of a square or street with "Not a square or street" first among the reasons', async () => {
    mockedLead.mockResolvedValue(null);
    renderCard(arrival({
      id: 51004, name: 'Boulevard Périphérique', kind_id: 9, kind_name: 'Squares & streets', kind_type: 'street',
    }));
    fireEvent.click(screen.getByRole('button', { name: 'Keep it out' }));
    expect(within(screen.getByRole('menu')).getAllByRole('menuitem')[0]).toHaveTextContent('Not a square or street');
  });

  it('names an art museum by its kind alone, which files no types', async () => {
    mockedLead.mockResolvedValue(null);
    renderCard(arrival({
      id: 4012, name: 'Buckingham Palace', kind_id: 2, kind_name: 'Art Museums', kind_type: null,
    }));
    expect(within(factRow('Kind')).getByText('Art Museums')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Keep it out' }));
    expect(screen.getByRole('menuitem', { name: 'Not an art museum' })).toBeInTheDocument();
  });

  it("credits a point another kind's place already holds to the catalogue, not to this record", () => {
    mockedLead.mockResolvedValue(null);
    renderCard(arrival({ latitude: 49.9921, longitude: 36.2307, seen_in: ['Places of worship'] }));

    expect(within(factRow('Location')).getByText('the catalogue')).toBeInTheDocument();
    expect(within(factRow('Location')).queryByRole('link', { name: 'Wikidata' })).toBeNull();
  });

  it('links the places of its type it was measured against, and says how it stands among them', async () => {
    mockedLead.mockResolvedValue(null);
    renderCard(arrival({
      crowding: {
        limit: 10, radiusKm: 10, around: 3, shadowed: false, outrankedBy: null,
        measured: true, betterKnown: 0, measuringRun: null, measurable: true,
      },
    } as Partial<ReviewQueueItem>));

    const why = factRow('Why it is in');
    expect(within(why).getByRole('link', { name: /^3 .* within 10 km$/ })).toBeInTheDocument();
    expect(within(why).getByText(/^No better-known .* stands within 10 km of it\.$/)).toBeInTheDocument();
  });

  it('counts no neighbours for a place no run has measured yet, and says so', async () => {
    mockedLead.mockResolvedValue(null);
    renderCard(arrival({
      crowding: {
        limit: 10, radiusKm: 10, around: 0, shadowed: false, outrankedBy: null,
        measured: false, betterKnown: 0, measuringRun: null, measurable: true,
      },
    } as Partial<ReviewQueueItem>));

    const why = factRow('Why it is in');
    expect(within(why).queryByRole('link', { name: /within 10 km/ })).toBeNull();
    expect(within(why).getByText(/^Not measured yet/)).toBeInTheDocument();
  });

  it("puts the kind's rule behind ⓘ beside where the reason was read", async () => {
    mockedLead.mockResolvedValue(null);
    mockedRule.mockResolvedValue({ keptOut: [{ why: { code: 'not-this-kind', evidence: { label: 'lighthouse' } }, unless: null, unlessTypes: [] }], world: null, surroundings: null });
    mockedFigures.mockResolvedValue(TURIN);
    renderCard(arrival());

    const why = await screen.findByText('Over the world tier’s bars');
    const row = why.closest('tr') as HTMLElement;
    expect(await within(row).findByRole('button', { name: 'how Towers decides' })).toBeInTheDocument();
    expect(mockedRule).toHaveBeenCalledWith(7);
  });
});
