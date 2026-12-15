/**
 * An arrival's card shows the place itself (#2185), then a table of what it was
 * read as (#2703): the Dormition Cathedral in Kharkiv in its article's first
 * sentence, then "Kind | Towers · Bell tower | Wikidata", why the rule let it in
 * and where it stands, and the answers under the table, current first. The
 * reason opens into the kind's rule as tests (#2179): Turin Cathedral against
 * its run's lines and the kind's best-known places.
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
import { GatedCard } from './WaitingToPublish';
import { leadStaleTime } from './useArticleLead';
import type { GatedGroup } from './gatedGroup';

const mockedLead = vi.mocked(fetchArticleLead);
const mockedRule = vi.mocked(fetchKindRule);
const mockedFigures = vi.mocked(fetchAdmissionFigures);

/** Turin Cathedral as run 1054 read it, against that run's world bars and the kind's best-known places on dev. */
const TURIN: AdmissionFigures = {
  decision: { admitted: true, tier: 'world', reason: null },
  world: {
    tests: [
      { signal: 'editions', value: 33, line: 16, passed: true, best: { value: 141, name: 'Hagia Sophia (Istanbul)' } },
      { signal: 'readers', value: 89_050, line: 48_299, passed: true, best: { value: 6_390_319, name: 'Basilica and Expiatory Church of the Holy Family' } },
    ],
    named: { guide: true, guides: 2, atlas: null, atlasUrl: null, heritage: null, readersLine: 10_351, passed: true },
    year: '2025-11 to 2026-10',
  },
  nearby: { read: 'notNeeded', radiusKm: null, best: null, neighbours: null, tooFew: null, along: false, minimums: [], tests: [] },
  languages: [],
};

/** Neither tier read: no run read the world bars, and the surroundings kept nothing. */
const UNREAD: AdmissionFigures = {
  decision: { admitted: true, tier: null, reason: null },
  world: null,
  nearby: { read: 'unread', radiusKm: null, best: null, neighbours: null, tooFew: null, along: false, minimums: [], tests: [] },
  languages: [],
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
beforeEach(() => {
  mockedLead.mockReset();
  mockedRule.mockReset().mockResolvedValue({ keptOut: null, world: null, surroundings: null });
  mockedFigures.mockReset().mockResolvedValue(UNREAD);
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

  it('says the rule let Turin Cathedral in on its Wikipedia languages, with no figure, and opens the claim into its tests', async () => {
    mockedLead.mockResolvedValue(null);
    mockedFigures.mockResolvedValue(TURIN);
    renderCard(arrival({ name: 'Turin Cathedral', kind_id: 4, kind_name: 'Places of worship', kind_type: null }));

    expect(await screen.findByText('Known worldwide: written about in enough Wikipedia languages')).toBeInTheDocument();
    const why = factRow('Why it is in');
    expect(within(why).getByText('the kind’s rule')).toBeInTheDocument();
    expect(mockedFigures).toHaveBeenCalledWith(88);
    expect(within(why).getByRole('button', { name: 'Hide the rule’s tests' })).toHaveAttribute('aria-expanded', 'true');
    expect(within(why).getByText('Wikipedia languages: 33, line 16, passed. The best known of the kind, Hagia Sophia (Istanbul), has 141.'))
      .toBeInTheDocument();
    expect(within(why).getByText('Readers are counted from November 2025 to October 2026.')).toBeInTheDocument();
    expect(within(why).getByText('Fame nearby: not needed for this decision')).toBeInTheDocument();
  });

  it('ticks the guide that let in an arrival a mark let in, with the readers it opens', async () => {
    mockedLead.mockResolvedValue(null);
    mockedFigures.mockResolvedValue({ ...TURIN, world: {
      ...TURIN.world!,
      tests: [
        { signal: 'editions', value: 9, line: 16, passed: false, best: null },
        { signal: 'readers', value: 12_000, line: 48_299, passed: false, best: null },
      ],
    } });
    renderCard(arrival({
      name: 'Turin Cathedral', kind_id: 4, kind_name: 'Places of worship', kind_type: null,
      admission_whys: [{ kindId: 4, why: { code: 'admitted-by-a-mark', evidence: { editions: 9, readers: 12_000, guide: true, atlas: false, heritage: false } } }],
    }));

    const why = await screen.findByText('at least 10,351');
    const row = why.closest('tr') as HTMLElement;
    expect(within(row).getByText(/A Wikivoyage guide uses it/).parentElement).toHaveTextContent(/, yes$/);
    expect(within(row).getByRole('button', { name: '2 Wikivoyage editions, the Wikivoyage articles about Turin Cathedral' }))
      .toBeInTheDocument();
  });

  it("claims no other kind's door on an arrival another kind let in by a mark", async () => {
    mockedLead.mockResolvedValue(null);
    mockedFigures.mockResolvedValue(TURIN);
    renderCard(arrival({
      name: 'Turin Cathedral', kind_id: 4, kind_name: 'Places of worship', kind_type: null,
      admission_whys: [{ kindId: 6, why: { code: 'admitted-by-a-mark', evidence: { editions: 9, readers: 12_000, guide: true, atlas: false, heritage: false } } }],
    }));

    expect(await screen.findByText('Known worldwide: written about in enough Wikipedia languages')).toBeInTheDocument();
  });

  it('says a museum is in for its famous works, and an arrival nothing let in waits for a first look (#2184)', async () => {
    mockedLead.mockResolvedValue(null);
    mockedFigures.mockResolvedValue({ decision: { admitted: false, tier: null, reason: null }, world: null, nearby: null, languages: [] });
    const { unmount } = renderCard(arrival({ name: 'The Frick Collection', kind_id: 2, kind_name: 'Art Museums', kind_type: null, counted_works_total: 9 }));
    const works = await screen.findByText('In for the famous works it holds');
    expect(works.closest('tr')).toHaveTextContent(/^Why it is in/);
    unmount();

    // A church holds works too, but its kind's rule never weighs them.
    renderCard(arrival({ name: 'Church of Tenaún', kind_id: 4, kind_name: 'Places of worship', kind_type: null, counted_works_total: 2 }));
    expect(await screen.findByText('Held for a first look, as every new place of this kind is')).toBeInTheDocument();
    expect(screen.queryByText('In for the famous works it holds')).not.toBeInTheDocument();
  });

  it('says no reason while the figures failed to come, since their retry may say a world test let it in (#2184)', async () => {
    mockedLead.mockResolvedValue(null);
    mockedFigures.mockRejectedValue(new Error('503'));
    renderCard(arrival({ name: 'Turin Cathedral', kind_id: 4, kind_name: 'Places of worship', kind_type: null }));
    expect(await screen.findByText('The figures the rule read could not be loaded.')).toBeInTheDocument();
    expect(screen.queryByText('Held for a first look, as every new place of this kind is')).not.toBeInTheDocument();
  });

  it('says a figures read failed and asks again, the answers standing', async () => {
    mockedLead.mockResolvedValue(null);
    mockedFigures.mockRejectedValueOnce(new Error('503')).mockResolvedValue(TURIN);
    renderCard(arrival({ name: 'Turin Cathedral', kind_id: 4, kind_name: 'Places of worship', kind_type: null }));

    expect(await screen.findByText(/The figures the rule read could not be loaded\./)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Let it in' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('button', { name: 'Hide the rule’s tests' })).toBeInTheDocument();
  });

  it('claims nothing it cannot back where neither tier read the place', async () => {
    mockedLead.mockResolvedValue(null);
    renderCard(arrival({ name: 'Turin Cathedral', kind_id: 4, kind_name: 'Places of worship', kind_type: null, crowding: null }));

    await vi.waitFor(() => expect(mockedFigures).toHaveBeenCalled());
    expect(screen.queryByText('Why it is in')).toBeNull();
    expect(screen.queryByRole('button', { name: /the rule’s tests/ })).toBeNull();
  });

  it("shows the place in its article's first two sentences, credited, the article linked once from the head's links", async () => {
    mockedLead.mockResolvedValue({
      placeId: DORMITION.id, title: 'Dormition Cathedral, Kharkiv', url: ARTICLE,
      sentence: 'The Dormition Cathedral is an Orthodox cathedral in Kharkiv.',
      next: 'Its bell tower is 90 m high.',
    });
    renderCard(arrival());

    expect(await screen.findByText(
      'The Dormition Cathedral is an Orthodox cathedral in Kharkiv. Its bell tower is 90 m high.',
    )).toBeInTheDocument();
    // Wikipedia's text is CC BY-SA 4.0, and the credit says so beside it (#2187).
    expect(screen.getByText(/Text: Wikipedia/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'CC BY-SA 4.0' })).toHaveAttribute('href', 'https://creativecommons.org/licenses/by-sa/4.0/');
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
      sentence: 'The Dormition Cathedral is an Orthodox cathedral in Kharkiv.', next: null,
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
        sentence: 'The Dormition Cathedral is an Orthodox cathedral in Kharkiv.', next: null,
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

    const why = await screen.findByText('Known worldwide: written about in enough Wikipedia languages');
    const row = why.closest('tr') as HTMLElement;
    expect(await within(row).findByRole('button', { name: 'how Towers decides' })).toBeInTheDocument();
    expect(mockedRule).toHaveBeenCalledWith(7);
  });
});
