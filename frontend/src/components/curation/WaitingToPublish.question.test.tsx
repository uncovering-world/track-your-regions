/**
 * An arrival's card shows the place itself and asks the kind's question
 * (#2185): the Dormition Cathedral in Kharkiv in its article's first sentence,
 * then "Is this a tower?" with the three answers in the question's words right
 * under it, and what the rule read folded below them (#2650): Turin Cathedral
 * against its run's bars and the kind's median.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReviewQueueItem } from '../../api/reviewQueue';

vi.mock('../../api/articleLeads', () => ({ fetchArticleLead: vi.fn() }));
vi.mock('../../api/kindNeighbours', () => ({ fetchKindNeighbours: vi.fn() }));
vi.mock('../../api/kindRule', () => ({ fetchKindRule: vi.fn() }));
vi.mock('../../api/admissionFigures', () => ({ fetchAdmissionFigures: vi.fn() }));

import { fetchArticleLead } from '../../api/articleLeads';
import { fetchKindNeighbours } from '../../api/kindNeighbours';
import { fetchKindRule } from '../../api/kindRule';
import { fetchAdmissionFigures, type AdmissionFigures } from '../../api/admissionFigures';
import { GatedCard, leadStaleTime } from './WaitingToPublish';
import { queryKeys } from '../../api/queryKeys';
import type { GatedGroup } from './gatedGroup';

const mockedLead = vi.mocked(fetchArticleLead);
const mockedNeighbours = vi.mocked(fetchKindNeighbours);
const mockedRule = vi.mocked(fetchKindRule);
const mockedFigures = vi.mocked(fetchAdmissionFigures);

/** Turin Cathedral as run 1054 read it, against that run's world bars and the kind's median; the item is the fixture's own. */
const TURIN: AdmissionFigures = {
  place: { editions: 33, readers: 89_050, guide: true, atlas: null, heritage: null },
  bars: { editions: 16, readers: 48_299, guidedReaders: 10_351, year: '2025-11 to 2026-10' },
  median: { editions: 9, readers: 11_076, places: 8_687 },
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
    <QueryClientProvider client={client}>
      <GatedCard sections={sections} onDone={() => {}} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockedLead.mockReset();
  mockedNeighbours.mockReset().mockResolvedValue({ kept: null, refused: null });
  mockedRule.mockReset().mockResolvedValue({ keptOut: null, world: null, surroundings: null });
  mockedFigures.mockReset().mockResolvedValue({ ...TURIN, bars: null, median: null });
});

describe("an arrival's card asks its kind's question, its answers right under it (#2185, #2650)", () => {
  it('asks "Is this a tower?" under the place, with nothing between the question and its answers', async () => {
    mockedLead.mockResolvedValue(null);
    renderCard(arrival());

    const question = screen.getByRole('heading', { name: 'Is this a tower?' });
    const place = screen.getByText('Dormition Cathedral, Kharkiv');
    expect(place.compareDocumentPosition(question) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const keep = screen.getByRole('button', { name: 'Keep' });
    expect(question.nextElementSibling).toContainElement(keep);
    // The object's line and the kind's neighbours come after the answers.
    const object = screen.getByText(/Nobody has passed this yet/);
    expect(keep.compareDocumentPosition(object) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(mockedLead).toHaveBeenCalledWith(DORMITION.id);
  });

  it("claims the rule let Turin Cathedral in over the bars, and folds its figures against the bar and the kind's median", async () => {
    mockedLead.mockResolvedValue(null);
    mockedFigures.mockResolvedValue(TURIN);
    renderCard(arrival({ name: 'Turin Cathedral', kind_id: 4, kind_name: 'Places of worship', kind_type: null }));

    const claim = await screen.findByText('The rule lets it in: it is over the world tier’s bars.');
    const question = screen.getByRole('heading', { name: /place of worship/ });
    expect(claim.compareDocumentPosition(question) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(mockedFigures).toHaveBeenCalledWith(88);

    const fold = screen.getByRole('button', { name: 'What we read about it, and where' });
    expect(fold).toHaveAttribute('aria-expanded', 'false');
    fold.click();
    const table = await screen.findByRole('table');
    const rows = within(table).getAllByRole('row').map((row) => row.textContent);
    expect(rows[0]).toMatch(/^WhatTurin CathedralThe barKind’s median.*Source$/);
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
    const rows = within(await screen.findByRole('table')).getAllByRole('row').map((row) => row.textContent);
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

    expect(await screen.findByText('The rule lets it in: it is over the world tier’s bars.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'What we read about it, and where' }));
    const rows = within(await screen.findByRole('table')).getAllByRole('row').map((row) => row.textContent);
    expect(rows).toHaveLength(3);
  });

  it('says a figures read failed and asks again, the answers standing', async () => {
    mockedLead.mockResolvedValue(null);
    mockedFigures.mockRejectedValueOnce(new Error('503')).mockResolvedValue(TURIN);
    renderCard(arrival({ name: 'Turin Cathedral', kind_id: 4, kind_name: 'Places of worship', kind_type: null }));

    expect(await screen.findByText(/The figures the rule read could not be loaded\./)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Keep' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('button', { name: 'What we read about it, and where' })).toBeInTheDocument();
  });

  it('shows a dash for a bar no run read, and claims nothing it cannot back', async () => {
    mockedLead.mockResolvedValue(null);
    renderCard(arrival({ name: 'Turin Cathedral', kind_id: 4, kind_name: 'Places of worship', kind_type: null }));

    const fold = await screen.findByRole('button', { name: 'What we read about it, and where' });
    expect(screen.queryByText(/The rule lets it in/)).toBeNull();
    fold.click();
    const rows = within(await screen.findByRole('table')).getAllByRole('row').map((row) => row.textContent);
    expect(rows[1]).toBe('Wikipedia editions33——Wikipedia ↗');
  });

  it("shows the place in its article's first sentence, the article named by its title", async () => {
    mockedLead.mockResolvedValue({
      placeId: DORMITION.id, title: 'Dormition Cathedral, Kharkiv', url: ARTICLE,
      sentence: 'The Dormition Cathedral is an Orthodox cathedral in Kharkiv, with a 90 m bell tower.',
    });
    renderCard(arrival());

    expect(await screen.findByText(/The Dormition Cathedral is an Orthodox cathedral in Kharkiv/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Dormition Cathedral, Kharkiv ↗' })).toHaveAttribute('href', ARTICLE);
    // The article is linked once, by its title, and the source's description gives way to the sentence.
    expect(screen.queryByRole('link', { name: 'Wikipedia' })).toBeNull();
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
      <QueryClientProvider client={client}>
        <GatedCard sections={[{ ...DORMITION, membershipId: 88, arrival: arrival({ wikipedia_url: null }) }]} onDone={() => {}} />
      </QueryClientProvider>,
    );
    expect(screen.queryByText(/The Dormition Cathedral is an Orthodox cathedral/)).toBeNull();
    expect(screen.queryByRole('link', { name: 'Dormition Cathedral, Kharkiv ↗' })).toBeNull();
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

  it('says its type and answers Keep, Not a tower or Another kind', async () => {
    mockedLead.mockResolvedValue(null);
    renderCard(arrival());

    expect(screen.getByText('Type: Bell tower')).toBeInTheDocument();
    const answers = screen.getAllByRole('button').map(button => button.textContent);
    expect(answers).toEqual(expect.arrayContaining(['Keep', 'Not a tower', 'Another kind…']));
  });

  it('asks a square or street, and a kind with no types says none', async () => {
    mockedLead.mockResolvedValue(null);
    renderCard(arrival({
      id: 51004, name: 'Boulevard Périphérique', kind_id: 9, kind_name: 'Squares & streets', kind_type: 'street',
    }));
    expect(screen.getByRole('heading', { name: 'Is this a square or street?' })).toBeInTheDocument();
    expect(within(screen.getByRole('heading', { name: 'Is this a square or street?' }).parentElement!)
      .getByRole('button', { name: 'Not a square or street' })).toBeInTheDocument();
  });

  it('asks an art museum, with no type line for a kind that files none', async () => {
    mockedLead.mockResolvedValue(null);
    renderCard(arrival({
      id: 4012, name: 'Buckingham Palace', kind_id: 2, kind_name: 'Art Museums', kind_type: null,
    }));
    expect(screen.getByRole('heading', { name: 'Is this an art museum?' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Not an art museum' })).toBeInTheDocument();
    expect(screen.queryByText(/^Type:/)).toBeNull();
  });

  it("shows a kept and a refused place of its kind and type, each opening its own card", async () => {
    mockedLead.mockResolvedValue(null);
    mockedNeighbours.mockResolvedValue({
      kept: { placeId: 40682, name: 'Pagoda of Fogong Temple', imageUrl: null, imageCredit: null },
      refused: { placeId: 15020, name: 'Mast of a radio station', imageUrl: null, imageCredit: null, why: { code: 'curator', evidence: {} }, answerReasonCode: null },
    });
    renderCard(arrival());

    const block = await screen.findByRole('region', { name: 'Towers in the catalogue' });
    expect(await within(block).findByText('— kept')).toBeInTheDocument();
    expect(within(block).getByText('— kept out by a curator')).toBeInTheDocument();
    expect(within(block).getByRole('button', { name: 'Curate Pagoda of Fogong Temple' })).toBeInTheDocument();
    expect(mockedNeighbours).toHaveBeenCalledWith(88);
  });

  it("says a refused neighbour's own reason, never \"not a tower\" for a refusal about its fame", async () => {
    mockedLead.mockResolvedValue(null);
    mockedNeighbours.mockResolvedValue({
      kept: null,
      refused: {
        placeId: 51230, name: 'Torre Scappi', imageUrl: null, imageCredit: null,
        why: { code: 'under-surroundings-editions', evidence: { editions: 1, floor: 2 } }, answerReasonCode: null,
      },
    });
    renderCard(arrival());

    const block = await screen.findByRole('region', { name: 'Towers in the catalogue' });
    expect(await within(block).findByText('— 1 Wikipedia edition, too few for its surroundings')).toBeInTheDocument();
    expect(within(block).queryByText(/not a tower/)).toBeNull();
  });

  it('says a hand-written refusal once, with no second "kept out"', async () => {
    mockedLead.mockResolvedValue(null);
    mockedNeighbours.mockResolvedValue({
      kept: null,
      refused: { placeId: 51231, name: 'Old Water Tower', imageUrl: null, imageCredit: null, why: { code: 'editorial', evidence: { note: 'a water tank, not a tower to visit' } }, answerReasonCode: null },
    });
    renderCard(arrival());

    const block = await screen.findByRole('region', { name: 'Towers in the catalogue' });
    expect(await within(block).findByText(/— kept out by hand: a water tank/i)).toBeInTheDocument();
    expect(within(block).queryByText(/kept out: kept out/i)).toBeNull();
  });

  it("keys the neighbours under the queue's key, so an answer or a closed card reads them again", () => {
    const queue = queryKeys.curation.reviewQueueAll;
    expect(queryKeys.curation.kindNeighbours(88).slice(0, queue.length)).toEqual([...queue]);
  });

  it("keeps the heading with the kind's rule behind ⓘ where no neighbour was answered yet", async () => {
    mockedLead.mockResolvedValue(null);
    mockedRule.mockResolvedValue({ keptOut: [{ why: { code: 'not-this-kind', evidence: { label: 'lighthouse' } }, unless: null, unlessTypes: [] }], world: null, surroundings: null });
    renderCard(arrival());

    const block = await screen.findByRole('region', { name: 'Towers in the catalogue' });
    expect(within(block).getByRole('button', { name: 'how Towers decides' })).toBeInTheDocument();
    expect(mockedRule).toHaveBeenCalledWith(7);
    expect(within(block).queryByText(/— kept/)).toBeNull();
  });

  it('draws no block for a kind with no types, no rule read and no answered neighbour', async () => {
    mockedLead.mockResolvedValue(null);
    renderCard(arrival({ id: 4012, name: 'Buckingham Palace', kind_id: 2, kind_name: 'Art Museums', kind_type: null }));
    await vi.waitFor(() => expect(mockedRule).toHaveBeenCalled());
    await vi.waitFor(() => expect(mockedNeighbours).toHaveBeenCalled());
    expect(screen.queryByRole('region', { name: 'Art Museums in the catalogue' })).toBeNull();
  });
});
