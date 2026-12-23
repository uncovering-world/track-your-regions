/**
 * Discover reads its place from the address (#644): the region the visitor is
 * looking at, the kind list open on it, the card open in that list.
 *
 *   /discover/wv/5/r/7100-malta          the tree standing at Malta
 *   /discover/wv/5/r/7100-malta?kind=1    Malta's UNESCO list, the tree at its parent
 *   /discover/wv/5/r/7100-malta/e/1234-stonehenge?kind=1   that list, with the card open
 *
 * `r` is the region in question. With a list open it is the region whose list
 * it is, and the tree stands at its parent — exactly the state a chip click
 * produces. Discover keeps no region state of its own: the region comes from
 * `useNavigation`, so the two views share one place and the header can carry
 * it across.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation, useNavigationType } from 'react-router';
import type { Experience, ExperienceLocationsResponse, NoLongerExperience } from '../api/experiences';

const { mockFetchWorldViews, mockFetchRegionAncestors, countsSpy, mockFetchByRegion, mockFetchOne, mockFetchTail, mockFetchLocations, authState } = vi.hoisted(() => ({
  mockFetchTail: vi.fn(),
  mockFetchLocations: vi.fn(),
  mockFetchWorldViews: vi.fn(),
  mockFetchRegionAncestors: vi.fn(),
  countsSpy: vi.fn(),
  mockFetchByRegion: vi.fn(),
  mockFetchOne: vi.fn(),
  authState: { isLoading: false, isAdmin: false, user: null as { id: number } | null },
}));

vi.mock('../api', () => ({
  fetchWorldViews: mockFetchWorldViews,
  fetchDivisionAncestors: vi.fn().mockResolvedValue([]),
  fetchRootRegions: vi.fn().mockResolvedValue([]),
  fetchRegionAncestors: mockFetchRegionAncestors,
}));
// The hook imports from '../api/experiences', not the barrel — vitest matches on
// the resolved path, so mocking '../api' alone would leave these on the real
// apiFetch.
vi.mock('../api/experiences', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/experiences')>();
  return {
    ...actual,
    fetchExperienceRegionCounts: countsSpy,
    fetchExperienceKinds: vi.fn().mockResolvedValue([
      { id: 1, name: 'World Heritage Sites' },
      { id: 2, name: 'Art Museums', is_active: true },
      { id: 3, name: 'Public art', is_active: true },
    ]),
    fetchExperiencesByRegion: mockFetchByRegion,
    fetchExperience: mockFetchOne,
    fetchRegionTail: mockFetchTail,
    fetchExperienceLocations: mockFetchLocations,
  };
});
vi.mock('./useAuth', () => ({ useAuth: () => authState }));

import { NavigationProvider } from './useNavigation';
import { useDiscoverExperiences } from './useDiscoverExperiences';
import { ApiError } from '../api/fetchUtils';
import { WHOLE_REGION_LIMIT } from '@tyr/shared/catalogue';

const WV5 = { id: 5, name: 'Administrative', isDefault: false, isPublic: true };
const WV2 = { id: 2, name: 'Wikivoyage Regions', isDefault: false, isPublic: true };
const EUROPE = { id: 6737, worldViewId: 5, name: 'Europe', parentRegionId: null, color: null, hasSubregions: true };
const MALTA = { id: 7100, worldViewId: 5, name: 'Malta', parentRegionId: 6737, color: null, hasSubregions: false };
const STONEHENGE = {
  id: 1234, name: 'Stonehenge', type: 'cultural', kind_id: 1, kind_name: 'World Heritage Sites', kind_priority: 1,
  kinds: [{ kind_id: 1, kind_name: 'World Heritage Sites', kind_priority: 1, type: 'cultural', source_id: 1 }],
} as Experience;

function makeWrapper(entry = '/discover/wv/5') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <MemoryRouter initialEntries={[entry]}>
        <QueryClientProvider client={queryClient}>
          <NavigationProvider>{children}</NavigationProvider>
        </QueryClientProvider>
      </MemoryRouter>
    );
  };
}

function useUnderTest() {
  const discover = useDiscoverExperiences();
  const location = useLocation();
  return { discover, at: `${location.pathname}${location.search}`, type: useNavigationType() };
}

function renderAt(entry?: string) {
  return renderHook(useUnderTest, { wrapper: makeWrapper(entry) });
}

beforeEach(() => {
  mockFetchWorldViews.mockReset();
  mockFetchWorldViews.mockResolvedValue([WV5, WV2]);
  mockFetchRegionAncestors.mockReset();
  mockFetchRegionAncestors.mockImplementation(async (id: number) => (id === 6737 ? [EUROPE] : [EUROPE, MALTA]));
  countsSpy.mockReset();
  countsSpy.mockResolvedValue([]);
  mockFetchByRegion.mockReset();
  mockFetchByRegion.mockResolvedValue({ experiences: [STONEHENGE], total: 1, noLonger: [] });
  mockFetchTail.mockReset();
  mockFetchTail.mockResolvedValue({ experiences: [] });
  mockFetchLocations.mockReset();
  mockFetchLocations.mockResolvedValue({
    experienceId: 0, experienceName: '', locations: [], totalLocations: 0, regionId: null,
  } satisfies ExperienceLocationsResponse);
  mockFetchOne.mockReset();
  mockFetchOne.mockRejectedValue(new ApiError('Experience not found', 404, 'Experience not found', undefined));
  authState.isLoading = false;
  authState.user = null;
});

describe('useDiscoverExperiences — the place is in the address', () => {
  it('writes the tree level into the address as a step', async () => {
    const { result } = renderAt();
    await waitFor(() => expect(result.current.discover.selectedWorldView?.id).toBe(5));

    act(() => { result.current.discover.navigateToRegion(6737, 'Europe'); });

    await waitFor(() => expect(result.current.at).toBe('/discover/wv/5/r/6737-europe'));
    expect(result.current.type).toBe('PUSH');
    expect(result.current.discover.currentParentId).toBe(6737);
    expect(result.current.discover.breadcrumbs).toEqual([{ regionId: 6737, regionName: 'Europe' }]);
    expect(result.current.discover.activeView).toBeNull();
  });

  it('writes an open kind list beside the region, with the tree at its parent', async () => {
    const { result } = renderAt();
    await waitFor(() => expect(result.current.discover.selectedWorldView?.id).toBe(5));
    act(() => { result.current.discover.navigateToRegion(6737, 'Europe'); });
    // Wait for the level's own ancestors, as a real click on a chip does: the
    // trail is complete before the reader can reach a chip on that level.
    await waitFor(() => expect(result.current.discover.breadcrumbs).toEqual([{ regionId: 6737, regionName: 'Europe' }]));

    // A chip on Malta's row, at the Europe level.
    act(() => { result.current.discover.openExperienceView(7100, 'Malta', 1, 'World Heritage Sites'); });

    await waitFor(() => expect(result.current.at).toBe('/discover/wv/5/r/7100-malta?kind=1'));
    expect(result.current.discover.activeView).toEqual({
      regionId: 7100, regionName: 'Malta', kindId: 1, kindName: 'World Heritage Sites',
    });
    // The tree stays where the chip was clicked. The level trail derives from
    // the region's ancestors, so it settles a tick after the address.
    expect(result.current.discover.currentParentId).toBe(6737);
    await waitFor(() => expect(result.current.discover.breadcrumbs).toEqual([{ regionId: 6737, regionName: 'Europe' }]));
  });

  it('restores the tree level from the address', async () => {
    const { result } = renderAt('/discover/wv/5/r/7100');

    await waitFor(() => expect(result.current.discover.currentParentId).toBe(7100));
    expect(result.current.discover.breadcrumbs).toEqual([
      { regionId: 6737, regionName: 'Europe' },
      { regionId: 7100, regionName: 'Malta' },
    ]);
    expect(result.current.discover.activeView).toBeNull();
  });

  it('restores an open list from the address, with the tree at the region\'s parent', async () => {
    const { result } = renderAt('/discover/wv/5/r/7100?kind=1');

    await waitFor(() => expect(result.current.discover.activeView?.regionId).toBe(7100));
    expect(result.current.discover.activeView).toEqual({
      regionId: 7100, regionName: 'Malta', kindId: 1, kindName: 'World Heritage Sites',
    });
    expect(result.current.discover.currentParentId).toBe(6737);
    expect(result.current.discover.breadcrumbs).toEqual([{ regionId: 6737, regionName: 'Europe' }]);
    await waitFor(() => expect(result.current.discover.experiences).toEqual([STONEHENGE]));
  });

  it('closing the list returns to the level it was opened from', async () => {
    const { result } = renderAt('/discover/wv/5/r/7100?kind=1');
    await waitFor(() => expect(result.current.discover.activeView?.regionId).toBe(7100));

    act(() => { result.current.discover.closeExperienceView(); });

    await waitFor(() => expect(result.current.at).toBe('/discover/wv/5/r/6737-europe'));
    expect(result.current.discover.activeView).toBeNull();
    expect(result.current.discover.currentParentId).toBe(6737);
  });

  it('a breadcrumb takes the tree back up, and home takes it to the root', async () => {
    const { result } = renderAt('/discover/wv/5/r/7100');
    await waitFor(() => expect(result.current.discover.currentParentId).toBe(7100));

    act(() => { result.current.discover.navigateToBreadcrumb(0); });
    await waitFor(() => expect(result.current.at).toBe('/discover/wv/5/r/6737-europe'));
    expect(result.current.discover.currentParentId).toBe(6737);

    act(() => { result.current.discover.navigateToBreadcrumb(-1); });
    await waitFor(() => expect(result.current.at).toBe('/discover/wv/5'));
    expect(result.current.discover.currentParentId).toBeNull();
    expect(result.current.discover.breadcrumbs).toEqual([]);
  });

  it('opens a card by writing it into the address, pushed', async () => {
    const { result } = renderAt('/discover/wv/5/r/7100?kind=1');
    await waitFor(() => expect(result.current.discover.experiences).toEqual([STONEHENGE]));

    act(() => { result.current.discover.setSelectedExperienceId(1234); });

    await waitFor(() => expect(result.current.at).toBe('/discover/wv/5/r/7100-malta/e/1234-stonehenge?kind=1'));
    expect(result.current.type).toBe('PUSH');
    expect(result.current.discover.selectedExperienceId).toBe(1234);
  });

  it("hands the map the open card's ground from its own read, which a tail place has only there (#2652)", async () => {
    const ground = {
      shape: 'area' as const, pin: [-1.8262, 51.1789] as [number, number], extent: [-1.8275, 51.178, -1.825, 51.18] as [number, number, number, number],
      shape_min_zoom: 14, geometry: { type: 'MultiPolygon' as const, coordinates: [] },
    };
    mockFetchLocations.mockResolvedValue({
      experienceId: 1234, experienceName: 'Stonehenge', locations: [], totalLocations: 0, regionId: null, ground,
    } satisfies ExperienceLocationsResponse);
    const { result } = renderAt('/discover/wv/5/r/7100?kind=1');
    await waitFor(() => expect(result.current.discover.experiences).toEqual([STONEHENGE]));
    expect(result.current.discover.selectedExperienceGround).toBeUndefined();

    act(() => { result.current.discover.setSelectedExperienceId(1234); });
    await waitFor(() => expect(result.current.discover.selectedExperienceGround).toEqual(ground));
  });

  it('finds the kind of a card the address names without one', async () => {
    // What the header writes on the way from the map: the card, no kind.
    // The kind is the object's own, so it is read off the object.
    mockFetchOne.mockResolvedValue(STONEHENGE);
    const { result } = renderAt('/discover/wv/5/r/7100/e/1234');

    await waitFor(() => expect(result.current.at).toBe('/discover/wv/5/r/7100-malta/e/1234-stonehenge?kind=1'));
    expect(result.current.type).toBe('REPLACE');
    expect(result.current.discover.activeView?.kindId).toBe(1);
    expect(result.current.discover.selectedExperienceId).toBe(1234);
    // Never out of a list of every kind, which is cut before Stonehenge in Europe (#3410).
    expect(mockFetchByRegion.mock.calls.every(([, options]) => options.kindId === 1)).toBe(true);
  });

  it('asks the server for the open kind alone, and again for another kind of the region', async () => {
    const { result } = renderAt('/discover/wv/5/r/7100?kind=1');
    await waitFor(() => expect(result.current.discover.experiences).toEqual([STONEHENGE]));
    expect(mockFetchByRegion).toHaveBeenCalledWith(7100, { includeChildren: true, limit: WHOLE_REGION_LIMIT, kindId: 1 });
    expect(mockFetchByRegion).toHaveBeenCalledTimes(1);

    act(() => { result.current.discover.openExperienceView(7100, 'Malta', 2, 'Art Museums'); });

    await waitFor(() => expect(mockFetchByRegion).toHaveBeenLastCalledWith(
      7100, { includeChildren: true, limit: WHOLE_REGION_LIMIT, kindId: 2 }));
    await waitFor(() => expect(result.current.discover.experiences).toEqual([]));
  });

  it("answers how many places the list has, more than it holds where the read was cut", async () => {
    mockFetchByRegion.mockResolvedValue({ experiences: [STONEHENGE], total: 5200, noLonger: [] });
    const { result } = renderAt('/discover/wv/5/r/7100?kind=1');

    await waitFor(() => expect(result.current.discover.experiences).toHaveLength(1));
    expect(result.current.discover.listTotal).toBe(5200);
  });

  it('brings the card\'s slug up to date in place once the list names it', async () => {
    const { result } = renderAt('/discover/wv/5/r/7100-malta/e/1234?kind=1');

    await waitFor(() => expect(result.current.at).toBe('/discover/wv/5/r/7100-malta/e/1234-stonehenge?kind=1'));
    expect(result.current.type).toBe('REPLACE');
    expect(result.current.discover.selectedExperienceId).toBe(1234);
  });

  it('keeps the card when the list fails, rather than spending the link on a hiccup', async () => {
    mockFetchByRegion.mockRejectedValue(new Error('HTTP 500'));
    const { result } = renderAt('/discover/wv/5/r/7100-malta/e/1234-stonehenge?kind=1');

    await new Promise(resolve => setTimeout(resolve, 60));
    expect(result.current.at).toBe('/discover/wv/5/r/7100-malta/e/1234-stonehenge?kind=1');
  });

  it('keeps a card whose kind is unknown when its own read fails', async () => {
    // The other effect: without a kind it reads the object to find one, and
    // a failure there must not take the card out of the address either. Past
    // the one retry the read makes.
    mockFetchOne.mockRejectedValue(new Error('HTTP 500'));
    const { result } = renderAt('/discover/wv/5/r/7100-malta/e/1234-stonehenge');

    await waitFor(() => expect(mockFetchOne).toHaveBeenCalledTimes(2), { timeout: 3000 });
    await new Promise(resolve => setTimeout(resolve, 60));
    expect(result.current.at).toBe('/discover/wv/5/r/7100-malta/e/1234-stonehenge');
  });

  it('drops a card the list does not hold, in place', async () => {
    const { result } = renderAt('/discover/wv/5/r/7100/e/999?kind=1');

    await waitFor(() => expect(result.current.at).toBe('/discover/wv/5/r/7100-malta?kind=1'));
    expect(result.current.type).toBe('REPLACE');
    expect(result.current.discover.selectedExperienceId).toBeNull();
  });

  it('moves the address of a place a merge folded to the surviving place\'s card, in its list', async () => {
    // #1247: the by-id read follows the merge and answers with the survivor.
    mockFetchOne.mockResolvedValue({ id: 1234, name: 'Stonehenge' });
    const { result } = renderAt('/discover/wv/5/r/7100/e/4321?kind=1');

    await waitFor(() => expect(result.current.at).toBe('/discover/wv/5/r/7100-malta/e/1234-stonehenge?kind=1'));
    expect(result.current.type).toBe('REPLACE');
    expect(result.current.discover.selectedExperienceId).toBe(1234);
  });

  it('moves a folded card the address names without a kind, then finds the survivor\'s kind', async () => {
    mockFetchOne.mockResolvedValue(STONEHENGE);
    const { result } = renderAt('/discover/wv/5/r/7100/e/4321');

    await waitFor(() => expect(result.current.at).toBe('/discover/wv/5/r/7100-malta/e/1234-stonehenge?kind=1'));
    expect(result.current.discover.selectedExperienceId).toBe(1234);
  });

  it("moves the address of a part to its site's card, opened at the part's pin, in its list", async () => {
    // ADR-0100: a part is in no list; its by-id read names the site it belongs to.
    mockFetchOne.mockImplementation(async (id: number) => (id === 1234 ? STONEHENGE : {
      id: 4400, name: 'Temple of Karnak', kinds: [], part_of: { id: 1234, name: 'Stonehenge', places: 3, kind_id: 1, regions: [] },
    }));
    const { result } = renderAt('/discover/wv/5/r/7100/e/4400');

    await waitFor(() => expect(result.current.at)
      .toBe('/discover/wv/5/r/7100-malta/e/1234-stonehenge/p/4400-temple-of-karnak?kind=1'));
    expect(result.current.discover.selectedExperienceId).toBe(1234);
  });

  it('drops a kind nobody knows, in place', async () => {
    const { result } = renderAt('/discover/wv/5/r/7100?kind=42');

    await waitFor(() => expect(result.current.at).toBe('/discover/wv/5/r/7100-malta'));
    expect(result.current.discover.activeView).toBeNull();
    expect(result.current.discover.currentParentId).toBe(7100);
  });
});

/**
 * Discover no longer keeps a world-view context of its own: its trail, list
 * and card all derive from the region `useNavigation` holds, so a world view
 * that changes underneath it takes the whole of that with it, in the same
 * commit — nothing here has to notice.
 */
describe('useDiscoverExperiences — the world view underneath it', () => {
  it('drops its whole context when the world view changes underneath it', async () => {
    const { result } = renderAt('/discover/wv/5/r/7100/e/1234?kind=1');
    await waitFor(() => expect(result.current.discover.selectedExperienceId).toBe(1234));
    expect(result.current.discover.breadcrumbs).toHaveLength(1);
    expect(result.current.discover.activeView).not.toBeNull();

    // What the picker does, and what the reconciliation does on session expiry.
    act(() => { result.current.discover.changeWorldView(WV2 as never); });

    await waitFor(() => expect(result.current.discover.selectedWorldView?.id).toBe(2));
    expect(result.current.discover.breadcrumbs).toEqual([]);
    expect(result.current.discover.activeView).toBeNull();
    expect(result.current.discover.selectedExperienceId).toBeNull();
    await waitFor(() => expect(result.current.at).toBe('/discover/wv/2'));
  });

  it('does not wipe a region chosen before the world view object arrives', async () => {
    // selectedWorldViewId falls back to the address, so the counts query is
    // enabled and the root level is rendered and clickable while the world view
    // list is still in flight. The first arrival of the object must not read as
    // a switch.
    let release: (v: unknown) => void = () => {};
    mockFetchWorldViews.mockImplementation(() => new Promise(r => { release = r; }));
    const { result } = renderAt();

    act(() => { result.current.discover.navigateToRegion(6737, 'Europe'); });
    expect(result.current.discover.breadcrumbs).toHaveLength(1);

    act(() => release([WV5, WV2]));
    await waitFor(() => expect(result.current.discover.selectedWorldView?.id).toBe(5));
    expect(result.current.discover.breadcrumbs).toHaveLength(1);
  });

  it('never asks for counts pairing the new world view with the old region', async () => {
    // The counts query is keyed on [selectedWorldViewId, currentParentId]. Were
    // the trail reset from an effect, one render would escape with the new id
    // and the old parent and fire a request for a pairing that never existed.
    const { result } = renderAt();
    await waitFor(() => expect(result.current.discover.selectedWorldView?.id).toBe(5));
    act(() => { result.current.discover.navigateToRegion(6737, 'Europe'); });
    await waitFor(() => expect(countsSpy).toHaveBeenCalledWith(5, 6737));
    countsSpy.mockClear();

    act(() => { result.current.discover.changeWorldView(WV2 as never); });

    // The positive half first: a loop over an empty array asserts nothing.
    await waitFor(() => expect(countsSpy).toHaveBeenCalledWith(2, undefined));
    for (const call of countsSpy.mock.calls) {
      expect(call).not.toEqual([2, 6737]);
    }
  });
});

describe("useDiscoverExperiences — the kind's section (ADR-0217 decision 7, #2649)", () => {
  const kindRow = (id: number, name: string, kindId: number, kindName: string) => ({
    id, name, type: null, kind_id: kindId, kind_name: kindName, kind_priority: kindId,
    kinds: [{ kind_id: kindId, kind_name: kindName, kind_priority: kindId, type: null, source_id: kindId }],
  } as unknown as Experience);
  // Dublin, its monuments read as public art for the test's kinds: the Spire
  // stands; Nelson's Pillar was destroyed on 8 March 1966.
  const SPIRE = kindRow(9101, 'Spire of Dublin', 3, 'Public art');
  const PILLAR = {
    ...kindRow(9102, "Nelson's Pillar", 3, 'Public art'),
    no_longer: { cause: 'place', ending: 'destroyed', until: { year: 1966, month: 3, day: 8, span: null, circa: false }, tickable: true, kept_outside: false },
  } as unknown as NoLongerExperience;
  const TRINITY = kindRow(9103, 'Old Library, Trinity College', 2, 'Art Museums');

  beforeEach(() => {
    mockFetchByRegion.mockResolvedValue({ experiences: [SPIRE, TRINITY], total: 2, noLonger: [PILLAR] });
  });

  it("holds the open kind's section beside its list, folded, and counts it in no list", async () => {
    const { result } = renderAt('/discover/wv/5/r/7100?kind=3');

    await waitFor(() => expect(result.current.discover.experiences.map(e => e.name)).toEqual(['Spire of Dublin']));
    expect(result.current.discover.noLonger.rows.map(e => e.name)).toEqual(["Nelson's Pillar"]);
    expect(result.current.discover.noLonger.shown).toEqual([]);
  });

  it('opens it without asking the server again, and keeps the set a map frames', async () => {
    const { result } = renderAt('/discover/wv/5/r/7100?kind=3');
    await waitFor(() => expect(result.current.discover.noLonger.rows).toHaveLength(1));
    const calls = mockFetchByRegion.mock.calls.length;
    const set = result.current.discover.experienceSet;

    act(() => result.current.discover.noLonger.toggle('3:no-longer'));

    expect(result.current.discover.noLonger.shown.map(e => e.name)).toEqual(["Nelson's Pillar"]);
    expect(mockFetchByRegion).toHaveBeenCalledTimes(calls);
    expect(result.current.discover.experienceSet).toBe(set);
  });

  it('holds no section under a kind whose places all stand', async () => {
    const { result } = renderAt('/discover/wv/5/r/7100?kind=2');

    await waitFor(() => expect(result.current.discover.experiences.map(e => e.name)).toEqual(['Old Library, Trinity College']));
    expect(result.current.discover.noLonger.rows).toEqual([]);
  });

  it('opens a card the section holds, its section with it, rather than dropping it', async () => {
    const { result } = renderAt('/discover/wv/5/r/7100/e/9102?kind=3');

    await waitFor(() => expect(result.current.discover.noLonger.shown.map(e => e.id)).toEqual([9102]));
    expect(result.current.discover.selectedExperienceId).toBe(9102);
  });

  it('opens a card Map mode hands over without a kind in the kind whose section holds it', async () => {
    // A kind's section holds what that kind may no longer offer: the place's own read then names no kind but its row's.
    mockFetchByRegion.mockResolvedValue({ experiences: [SPIRE, TRINITY], total: 2, noLonger: [{ ...PILLAR, kinds: [] }] });
    mockFetchOne.mockResolvedValue({ ...PILLAR, kinds: [], part_of: null });
    const { result } = renderAt('/discover/wv/5/r/7100/e/9102');

    await waitFor(() => expect(result.current.at).toMatch(/\/e\/9102[^?]*\?kind=3$/));
    expect(result.current.discover.selectedExperienceId).toBe(9102);
  });
});

describe("useDiscoverExperiences — a crowded city's tail (#2224)", () => {
  // Malta's World Heritage list as a stand-in for a crowded city: the list holds
  // Stonehenge, and the ten best known within 10 km leave Hal Saflieni out.
  const HYPOGEUM = {
    ...STONEHENGE, id: 1300, name: 'Hal Saflieni Hypogeum',
  } as Experience;

  it('keeps a card only the open kind\'s tail holds, and opens that tail read with the subregions', async () => {
    mockFetchByRegion.mockResolvedValue({
      experiences: [STONEHENGE], total: 1, noLonger: [], crowdedOut: [{ kindId: 1, type: 'cultural', count: 1 }],
    });
    mockFetchTail.mockResolvedValue({ experiences: [HYPOGEUM] });
    const { result } = renderAt('/discover/wv/5/r/7100/e/1300?kind=1');

    await waitFor(() => expect(result.current.discover.tail.open.has(1)).toBe(true));
    // The same set the list reads: the region with its descendants.
    expect(mockFetchTail).toHaveBeenCalledWith(7100, 1, true);
    expect(result.current.discover.findExperience(1300)?.name).toBe('Hal Saflieni Hypogeum');
    expect(result.current.discover.tail.counts).toEqual([{ kindId: 1, type: 'cultural', count: 1 }]);
    expect(result.current.at).toContain('/e/1300');
  });

  it('opens a card Map mode hands over without a kind in the kind whose tail holds it (#2236)', async () => {
    // What the header writes on the way from the map: the card, no kind. Its
    // kind is the place's own; that kind's list lacks it, and its tail is asked.
    mockFetchByRegion.mockResolvedValue({
      experiences: [STONEHENGE], total: 1, noLonger: [], crowdedOut: [{ kindId: 1, type: 'cultural', count: 1 }],
    });
    mockFetchTail.mockResolvedValue({ experiences: [HYPOGEUM] });
    mockFetchOne.mockResolvedValue(HYPOGEUM);
    const { result } = renderAt('/discover/wv/5/r/7100/e/1300');

    await waitFor(() => expect(result.current.at).toContain('?kind=1'));
    expect(result.current.type).toBe('REPLACE');
    await waitFor(() => expect(result.current.discover.tail.open.has(1)).toBe(true));
    expect(mockFetchTail).toHaveBeenCalledWith(7100, 1, true);
    expect(result.current.at).toContain('/e/1300');
  });

  it("drops a card without a kind that neither its kind's list nor its tail holds, and keeps that list open", async () => {
    mockFetchByRegion.mockResolvedValue({
      experiences: [STONEHENGE], total: 1, noLonger: [], crowdedOut: [{ kindId: 1, type: 'cultural', count: 1 }],
    });
    mockFetchTail.mockResolvedValue({ experiences: [] });
    mockFetchOne.mockResolvedValue(HYPOGEUM);
    const { result } = renderAt('/discover/wv/5/r/7100/e/1300');

    await waitFor(() => expect(result.current.at).toBe('/discover/wv/5/r/7100-malta?kind=1'));
    expect(mockFetchTail).toHaveBeenCalledWith(7100, 1, true);
  });

  it('counts only the open kind\'s places, and lists them best known first', async () => {
    const famed = (id: number, name: string, fame: number | null) => ({
      ...STONEHENGE, id, name,
      kinds: [{ ...STONEHENGE.kinds![0], fame }],
    }) as Experience;
    mockFetchByRegion.mockResolvedValue({
      experiences: [famed(1, 'Abbey', 3), famed(2, 'Basilica', 9), famed(3, 'Chapel', null)],
      total: 3, noLonger: [],
      crowdedOut: [{ kindId: 1, type: 'cultural', count: 4 }, { kindId: 3, type: 'statue', count: 2 }],
    });
    const { result } = renderAt('/discover/wv/5/r/7100?kind=1');

    await waitFor(() => expect(result.current.discover.experiences.map(e => e.name)).toEqual(['Basilica', 'Abbey', 'Chapel']));
    expect(result.current.discover.tail.counts).toEqual([{ kindId: 1, type: 'cultural', count: 4 }]);
  });
});
