/**
 * The open card is in the address (#644): `/wv/5/r/6737-europe/e/1234-stonehenge`.
 *
 * The address is the source of truth for which card is open; the provider
 * derives the selection from it and writes it on a click. A card the region's
 * list does not hold — hidden, rejected, elsewhere, or simply not there — is
 * dropped from the address once the list has answered, in place and in
 * silence.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation, useNavigate, useNavigationType } from 'react-router';
import type { Experience } from '../api/experiences';
import { ApiError } from '../api/fetchUtils';

const { mockFetchByRegion, mockFetchOne, mockFetchPast } = vi.hoisted(() => ({
  mockFetchByRegion: vi.fn(), mockFetchOne: vi.fn(), mockFetchPast: vi.fn(),
}));
vi.mock('../api/experiences', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/experiences')>();
  return { ...actual, fetchExperiencesByRegion: mockFetchByRegion, fetchExperience: mockFetchOne, fetchPastRegionList: mockFetchPast };
});

import { ExperienceProvider, useExperienceContext } from './useExperienceContext';
import { forgetPastYear, showYear } from '../components/shared/pastYear';

const STONEHENGE = { id: 1234, name: 'Stonehenge', type: 'cultural', kind_name: 'World Heritage Sites' } as Experience;

function wrapperAt(entry: string, regionId: number | null = 6737) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return (
      <MemoryRouter initialEntries={[entry]}>
        <QueryClientProvider client={client}>
          <ExperienceProvider regionId={regionId} isExploring>{children}</ExperienceProvider>
        </QueryClientProvider>
      </MemoryRouter>
    );
  };
}

function useUnderTest() {
  const ctx = useExperienceContext();
  const location = useLocation();
  const navigate = useNavigate();
  return { ctx, back: () => { void navigate(-1); }, at: `${location.pathname}${location.search}`, type: useNavigationType() };
}

describe('the open card is in the address', () => {
  beforeEach(() => {
    mockFetchByRegion.mockReset();
    mockFetchByRegion.mockResolvedValue({ experiences: [STONEHENGE], total: 1, noLonger: [] });
    mockFetchOne.mockReset();
    mockFetchOne.mockRejectedValue(new ApiError('Experience not found', 404, 'Experience not found', undefined));
  });

  it('reads the open card from the address', () => {
    const { result } = renderHook(useUnderTest, { wrapper: wrapperAt('/wv/5/r/6737/e/1234') });
    expect(result.current.ctx.selectedExperienceId).toBe(1234);
  });

  it('opens a card by writing it into the address, pushed, with its slug', async () => {
    const { result } = renderHook(useUnderTest, { wrapper: wrapperAt('/wv/5/r/6737-europe') });
    await waitFor(() => expect(result.current.ctx.experiences).toHaveLength(1));

    act(() => { result.current.ctx.toggleSelectedExperience(1234); });

    await waitFor(() => expect(result.current.at).toBe('/wv/5/r/6737-europe/e/1234-stonehenge'));
    expect(result.current.type).toBe('PUSH');
    expect(result.current.ctx.selectedExperienceId).toBe(1234);
  });

  it('finds places by the same function while a card opens and the map moves', async () => {
    const { result } = renderHook(useUnderTest, { wrapper: wrapperAt('/wv/5/r/6737-europe') });
    await waitFor(() => expect(result.current.ctx.experiences).toHaveLength(1));
    const before = result.current.ctx.getExperienceById;
    act(() => { result.current.ctx.toggleSelectedExperience(1234); });
    await waitFor(() => expect(result.current.ctx.selectedExperienceId).toBe(1234));
    act(() => { result.current.ctx.setViewBounds({ west: -5, south: 50, east: 1, north: 53, zoom: 7 } as never); });
    expect(result.current.ctx.viewBounds).not.toBeNull();
    expect(result.current.ctx.getExperienceById).toBe(before);
  });

  it('takes the map to a place the address opened, and not to one the reader opened on it', async () => {
    const { result } = renderHook(useUnderTest, { wrapper: wrapperAt('/wv/5/r/6737-europe/e/1234') });
    await waitFor(() => expect(result.current.ctx.flyToExperienceId).toBe(1234));
    expect(result.current.ctx.fliesOnArrival).toBe(true);
    act(() => { result.current.ctx.clearFlyTo(); });

    act(() => { result.current.ctx.toggleSelectedExperience(1234); });
    await waitFor(() => expect(result.current.ctx.selectedExperienceId).toBeNull());
    act(() => { result.current.ctx.toggleSelectedExperience(1234); });
    await waitFor(() => expect(result.current.ctx.selectedExperienceId).toBe(1234));
    expect(result.current.ctx.flyToExperienceId).toBeNull();
  });

  it('takes it to the one part a link names', async () => {
    const { result } = renderHook(useUnderTest, { wrapper: wrapperAt('/wv/5/r/6737-europe/e/1234/p/77') });
    await waitFor(() => expect(result.current.ctx.flyToExperienceId).toBe(1234));
    expect(result.current.ctx.flyToPointId).toBe(77);
    // Closed before the map got there: its place is still open.
    act(() => { result.current.ctx.closePoint(); });
    await waitFor(() => expect(result.current.ctx.selectedPointId).toBeNull());
    expect(result.current.ctx.flyToPointId).toBeNull();
    expect(result.current.ctx.flyToExperienceId).toBe(1234);
  });

  it('takes it to a part Back opens again, and nowhere for one the reader opens', async () => {
    const { result } = renderHook(useUnderTest, { wrapper: wrapperAt('/wv/5/r/6737-europe/e/1234/p/77') });
    await waitFor(() => expect(result.current.ctx.flyToPointId).toBe(77));
    act(() => { result.current.ctx.clearFlyTo(); });
    act(() => { result.current.ctx.closePoint(); });
    await waitFor(() => expect(result.current.ctx.selectedPointId).toBeNull());
    expect(result.current.ctx.flyToExperienceId).toBeNull();
    act(() => { result.current.ctx.openPoint(1234, 78, 'Avebury'); });
    await waitFor(() => expect(result.current.ctx.selectedPointId).toBe(78));
    expect(result.current.ctx.flyToExperienceId).toBeNull();
    act(() => { result.current.back(); });
    await waitFor(() => expect(result.current.ctx.selectedPointId).toBeNull());
    act(() => { result.current.back(); });
    await waitFor(() => expect(result.current.ctx.flyToPointId).toBe(77));
  });

  it('takes the map nowhere once the place it was to go to is closed', async () => {
    const { result } = renderHook(useUnderTest, { wrapper: wrapperAt('/wv/5/r/6737-europe/e/1234') });
    await waitFor(() => expect(result.current.ctx.flyToExperienceId).toBe(1234));
    act(() => { result.current.ctx.toggleSelectedExperience(1234); });
    await waitFor(() => expect(result.current.ctx.selectedExperienceId).toBeNull());
    expect(result.current.ctx.flyToExperienceId).toBeNull();
  });

  it('closes a card by taking it out of the address, pushed', async () => {
    const { result } = renderHook(useUnderTest, { wrapper: wrapperAt('/wv/5/r/6737-europe/e/1234-stonehenge') });

    act(() => { result.current.ctx.toggleSelectedExperience(1234); });

    await waitFor(() => expect(result.current.at).toBe('/wv/5/r/6737-europe'));
    expect(result.current.type).toBe('PUSH');
    expect(result.current.ctx.selectedExperienceId).toBeNull();
  });

  it('brings the card\'s slug up to date in place once the list names it', async () => {
    // A deep link carries whatever slug it was made with — or none at all, the
    // shape the region's own canonicalisation leaves behind, since that write
    // knows the region's name and not the card's.
    const { result } = renderHook(useUnderTest, { wrapper: wrapperAt('/wv/5/r/6737-europe/e/1234') });

    await waitFor(() => expect(result.current.at).toBe('/wv/5/r/6737-europe/e/1234-stonehenge'));
    expect(result.current.type).toBe('REPLACE');
    expect(result.current.ctx.selectedExperienceId).toBe(1234);
  });

  it('keeps the region\'s slug while it corrects the card\'s', async () => {
    const { result } = renderHook(useUnderTest, { wrapper: wrapperAt('/wv/5/r/6737-europe/e/1234-old-name') });

    await waitFor(() => expect(result.current.at).toBe('/wv/5/r/6737-europe/e/1234-stonehenge'));
  });

  it("keeps a part dropped in the same commit as the card's slug is corrected dropped", async () => {
    // The part's card says a part the site does not hold is gone from an effect
    // of its own, which runs before the provider's: in the commit that brings
    // the list, the slug correction must not write back the part just dropped.
    const { result } = renderHook(() => {
      const under = useUnderTest();
      const listed = under.ctx.experiences.length > 0;
      const { dropPoint } = under.ctx;
      React.useEffect(() => { if (listed) dropPoint(); }, [listed, dropPoint]);
      return under;
    }, { wrapper: wrapperAt('/wv/5/r/6737-europe/e/1234/p/424242') });

    await waitFor(() => expect(result.current.at).toBe('/wv/5/r/6737-europe/e/1234-stonehenge'));
    expect(result.current.ctx.selectedPointId).toBeNull();
  });

  it('drops a part by its id only while its card is the one open', async () => {
    const { result } = renderHook(useUnderTest, { wrapper: wrapperAt('/wv/5/r/6737-europe/e/1234/p/424242') });
    await waitFor(() => expect(result.current.ctx.experiences.length).toBeGreaterThan(0));

    act(() => result.current.ctx.dropPoint(424241));
    expect(result.current.ctx.selectedPointId).toBe(424242);
    act(() => result.current.ctx.dropPoint(424242));
    expect(result.current.ctx.selectedPointId).toBeNull();
  });

  it('drops a card the region does not hold, once the list has answered', async () => {
    const { result } = renderHook(useUnderTest, { wrapper: wrapperAt('/wv/5/r/6737-europe/e/999-nowhere') });

    await waitFor(() => expect(result.current.at).toBe('/wv/5/r/6737-europe'));
    expect(result.current.type).toBe('REPLACE');
    expect(result.current.ctx.selectedExperienceId).toBeNull();
  });

  it('keeps a card its kind\'s section holds, and opens that section for it once (ADR-0217 decision 7)', async () => {
    // Search lands in Dublin with Nelson's Pillar in the address: no list of
    // today holds it, its kind's section does.
    const pillar = {
      id: 4500, name: "Nelson's Pillar", kind_id: 6, kind_name: 'Monuments & memorials',
      no_longer: { cause: 'place', ending: 'destroyed', until: null, tickable: true, kept_outside: false },
    };
    mockFetchByRegion.mockResolvedValue({ experiences: [STONEHENGE], total: 1, noLonger: [pillar] });
    const { result } = renderHook(useUnderTest, { wrapper: wrapperAt('/wv/5/r/6737-europe/e/4500') });

    await waitFor(() => expect(result.current.ctx.noLonger.open.has('6:no-longer')).toBe(true));
    await waitFor(() => expect(result.current.at).toBe("/wv/5/r/6737-europe/e/4500-nelson-s-pillar"));
    expect(result.current.ctx.selectedExperienceId).toBe(4500);
    expect(result.current.ctx.noLonger.shown.map(row => row.id)).toEqual([4500]);

    // Folded by the reader, it stays folded for the same card.
    act(() => { result.current.ctx.noLonger.toggle('6:no-longer'); });
    expect(result.current.ctx.noLonger.open.has('6:no-longer')).toBe(false);
  });

  it('moves the address of a place a merge folded to the surviving place\'s card, in place', async () => {
    // #1247: the by-id read follows the merge and answers with the survivor.
    mockFetchOne.mockResolvedValue({ id: 1234, name: 'Stonehenge' });
    const { result } = renderHook(useUnderTest, { wrapper: wrapperAt('/wv/5/r/6737-europe/e/4321-stonehenge-avebury') });

    await waitFor(() => expect(result.current.at).toBe('/wv/5/r/6737-europe/e/1234-stonehenge'));
    expect(result.current.type).toBe('REPLACE');
    expect(result.current.ctx.selectedExperienceId).toBe(1234);
    expect(mockFetchOne).toHaveBeenCalledWith(4321);
  });

  it("moves the address of a part to its site's card, opened at the part's pin, in place", async () => {
    // ADR-0100: a part is in no list; its by-id read names the site it belongs to.
    mockFetchOne.mockResolvedValue({
      id: 4400, name: 'Temple of Karnak', kinds: [], part_of: { id: 1234, name: 'Stonehenge', places: 3, kind_id: 1, regions: [] },
    });
    const { result } = renderHook(useUnderTest, { wrapper: wrapperAt('/wv/5/r/6737-europe/e/4400') });

    await waitFor(() => expect(result.current.at).toBe('/wv/5/r/6737-europe/e/1234-stonehenge/p/4400-temple-of-karnak'));
    expect(result.current.type).toBe('REPLACE');
    expect(result.current.ctx.selectedExperienceId).toBe(1234);
  });

  it('does not move a part that holds a kind of its own into its site\'s card: it is a place in its own right', async () => {
    // ADR-0100 decision 2, #1250: the Karnak Temple Complex, merged with the temple, is a place of worship.
    mockFetchOne.mockResolvedValue({
      id: 4400, name: 'Karnak Temple Complex', kinds: [{ id: 4, name: 'Places of worship' }],
      part_of: { id: 1234, name: 'Stonehenge', places: 3, kind_id: 1, regions: [] },
    });
    const { result } = renderHook(useUnderTest, { wrapper: wrapperAt('/wv/5/r/6737-europe/e/4400') });

    await waitFor(() => expect(mockFetchOne).toHaveBeenCalledWith(4400));
    // Answered as a card of its own the list does not hold, it is dropped from the address, never moved into the site's.
    await waitFor(() => expect(result.current.at).toBe('/wv/5/r/6737-europe'));
  });

  it('asks nothing about a card the list holds', async () => {
    const { result } = renderHook(useUnderTest, { wrapper: wrapperAt('/wv/5/r/6737-europe/e/1234') });

    await waitFor(() => expect(result.current.at).toBe('/wv/5/r/6737-europe/e/1234-stonehenge'));
    expect(mockFetchOne).not.toHaveBeenCalled();
  });

  it('keeps a missing card while the read of it fails, rather than spending the link on a hiccup', async () => {
    mockFetchOne.mockRejectedValue(new ApiError('HTTP 500', 500, undefined, undefined));
    const { result } = renderHook(useUnderTest, { wrapper: wrapperAt('/wv/5/r/6737-europe/e/4321') });

    await waitFor(() => expect(mockFetchOne).toHaveBeenCalled());
    await new Promise(resolve => setTimeout(resolve, 60));
    expect(result.current.at).toBe('/wv/5/r/6737-europe/e/4321');
  });

  it('keeps the card when the list fails, rather than spending the link on a hiccup', async () => {
    // A failed read is not an answer about what the region holds. Dropping the
    // card on it would let one 500 rewrite a shared address, and the card would
    // not come back when the API did.
    mockFetchByRegion.mockRejectedValue(new Error('HTTP 500'));
    const { result } = renderHook(useUnderTest, { wrapper: wrapperAt('/wv/5/r/6737-europe/e/1234-stonehenge') });

    await new Promise(resolve => setTimeout(resolve, 60));
    expect(result.current.at).toBe('/wv/5/r/6737-europe/e/1234-stonehenge');
    expect(result.current.ctx.selectedExperienceId).toBe(1234);
  });

  it('keeps the card while the list is still on its way', async () => {
    mockFetchByRegion.mockImplementation(() => new Promise(() => {}));
    const { result } = renderHook(useUnderTest, { wrapper: wrapperAt('/wv/5/r/6737/e/1234') });

    await new Promise(resolve => setTimeout(resolve, 30));
    expect(result.current.ctx.selectedExperienceId).toBe(1234);
    expect(result.current.at).toBe('/wv/5/r/6737/e/1234');
  });

  it('reads no card while the provider shows another region than the address names', () => {
    // During a restore the region arrives after the address, and the provider
    // is still on the previous one (or none): its list must not be asked about
    // a card of the region that is on its way.
    const { result } = renderHook(useUnderTest, { wrapper: wrapperAt('/wv/5/r/6737/e/1234', null) });
    expect(result.current.ctx.selectedExperienceId).toBeNull();
  });

});

// The United Kingdom as of 2015 (#2653): Liverpool still listed, the Flow Country not yet.
describe('the list as of a past year', () => {
  const LIVERPOOL = { id: 1701, name: 'Liverpool – Maritime Mercantile City', kind_id: 1, kind_name: 'World Heritage Sites' } as Experience;
  const FLOW = {
    id: 1702, name: 'The Flow Country', kind_id: 1, kind_name: 'World Heritage Sites',
    not_yet: { extension: false, from: { year: 2024, month: null, day: null, span: null, circa: false } },
  };

  beforeEach(() => {
    mockFetchByRegion.mockReset().mockResolvedValue({ experiences: [STONEHENGE], total: 1, noLonger: [] });
    mockFetchPast.mockReset().mockResolvedValue({ experiences: [LIVERPOOL], total: 1, noLonger: [], notYet: [FLOW], crowdedOut: [] });
  });

  it("reads the traveller's own past list with the year, its not-yet places in a section, and today's again after", async () => {
    act(() => showYear(2015));
    const { result } = renderHook(useUnderTest, { wrapper: wrapperAt('/wv/5/r/7385-united-kingdom', 7385) });
    await waitFor(() => expect(result.current.ctx.experiences.map(e => e.name)).toEqual([LIVERPOOL.name]));
    expect(mockFetchPast).toHaveBeenCalledWith(7385, { limit: expect.any(Number) }, 2015);
    expect(mockFetchByRegion).not.toHaveBeenCalled();
    expect(result.current.ctx.noLonger.rows.map(row => [row.name, row.no_longer.cause])).toEqual([['The Flow Country', 'not-yet']]);
    expect(result.current.at).toBe('/wv/5/r/7385-united-kingdom');

    act(() => forgetPastYear());
    await waitFor(() => expect(result.current.ctx.experiences.map(e => e.name)).toEqual(['Stonehenge']));
    expect(result.current.ctx.noLonger.rows).toEqual([]);
  });
});

// Vienna's places of worship (#589): a type is chosen within the one kind on screen.
describe('a type chosen within a kind', () => {
  const worship = (id: number, name: string, type: string) => ({
    id, name, kind_id: 4, kind_name: 'Places of Worship', type, is_rejected: false,
    kinds: [{ kind_id: 4, kind_name: 'Places of Worship', kind_priority: 4, type }],
  }) as unknown as Experience;

  it('goes with the kind, so nothing narrows every kind unseen', async () => {
    mockFetchByRegion.mockReset().mockResolvedValue({
      experiences: [worship(1, 'Karlskirche', 'church'), worship(2, "St. Stephen's Cathedral", 'cathedral')], total: 2, noLonger: [],
    });
    const { result } = renderHook(useUnderTest, { wrapper: wrapperAt('/wv/5/r/6737') });
    await waitFor(() => expect(result.current.ctx.experiences).toHaveLength(2));
    const typeNow = () => result.current.ctx.kindNarrowings.get('Places of Worship')?.type ?? null;

    act(() => { result.current.ctx.setPlaceFilter({ kindId: 4 }); });
    act(() => { result.current.ctx.narrowKind('Places of Worship', { type: 'cathedral', worldwide: false }); });
    act(() => { result.current.ctx.setPlaceFilter({ notSeen: true }); });
    expect(typeNow()).toBe('cathedral');

    act(() => { result.current.ctx.setPlaceFilter({ kindId: null }); });
    expect(typeNow()).toBeNull();

    // The kind is a step of the address, so Back leaves it too.
    act(() => { result.current.ctx.setPlaceFilter({ kindId: 4 }); });
    act(() => { result.current.ctx.narrowKind('Places of Worship', { type: 'cathedral', worldwide: false }); });
    expect(typeNow()).toBe('cathedral');
    act(() => { result.current.back(); });
    await waitFor(() => expect(result.current.ctx.placeFilter.kindId).toBeNull());
    expect(typeNow()).toBeNull();
  });
});
