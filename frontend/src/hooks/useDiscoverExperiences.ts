/**
 * Hook for the Discover page — tree-based region navigation with experience counts.
 *
 * Manages:
 * - Region tree navigation (breadcrumbs, current level children)
 * - Experience counts per kind at each tree level
 * - Active view state: which region+kind is being explored
 * - Loading experiences for the active view
 * - Selected experience for inline detail
 *
 * Discover keeps no place of its own (#644). The region in question is the one
 * `useNavigation` holds — so the map and Discover share one place, and the
 * header carries it across — and the kind list and the open card are read
 * from the address: `/discover/wv/5/r/7100-malta/e/1234-stonehenge?kind=1`.
 *
 * `r` is the region the visitor is looking at. With a kind list open it is
 * the region whose list it is, and the tree stands at its parent — exactly the
 * state a chip click produces, since chips sit on the rows of a level. Without
 * one, the tree stands at the region itself.
 */

import { WHOLE_REGION_LIMIT } from '@tyr/shared/catalogue';
import { useMemo, useCallback, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  fetchExperienceKinds,
  fetchExperienceRegionCounts,
  fetchExperiencesByRegion,
  fetchPastRegionCounts,
  fetchPastRegionList,
  type Experience,
} from '../api/experiences';
import { sectionRows, type SectionExperience } from '../components/shared/sectionMarks';
import { usePastYear } from '../components/shared/pastYear';
import type { Region } from '../types';
import { useNavigation } from './useNavigation';
import type { WorldView } from '../api/worldViews';
import { useAppAddress } from './useAppAddress';
import { useFoldedCard, type FoldedInto } from './useFoldedCard';
import type { AppAddress } from '../utils/appUrl';
import { queryKeys } from '../api/queryKeys';
import { cardPlacesQuery } from '../api/experienceCardQueries';
import { byFame, inNameOrder, shownInKind } from '../utils/placeKinds';
import { ownPoint } from '../utils/placePosition';
import { useRegionTail, type CrowdedOutCount } from './useRegionTail';
import { useNoLonger } from './useNoLonger';
import { kindlessLookup, kindlessOutcome, useKindlessCard } from './useKindlessCard';

/** The active experience view: region + kind selection */
export interface ActiveView {
  regionId: number;
  regionName: string;
  kindId: number;
  kindName: string;
}

/** Breadcrumb item for tree navigation */
export interface DiscoverBreadcrumb {
  regionId: number | null; // null = root level
  regionName: string;
}

/**
 * A crowded city's tail (ADR-0172, #2224): the places of the open kind its
 * list leaves out, read over the list's own set — the region with its
 * descendants — so the row counts what this list misses. A card the tail holds
 * is not missing from the list: it opens there, as in Map mode.
 *
 * A card the address names without a kind (#2236) — Map mode hands Discover its
 * open card so — is looked for in every kind's tail at once, since no kind is
 * open yet: Santa Sabina, shadowed among Lazio's places of worship, is found
 * there and opens in its kind rather than being dropped.
 *
 * And the open kind's section (ADR-0217 decision 7, `useNoLonger`): a card it
 * holds is not missing from the list either — Nelson's Pillar opens in Dublin's
 * Monuments & memorials section.
 */
function useDiscoverTail(opts: {
  activeView: ActiveView | null;
  /** The region shown, for a card the address names without a kind. */
  regionId: number | null;
  crowdedOut: readonly CrowdedOutCount[] | undefined;
  listAnswered: boolean;
  experiences: Experience[];
  /** The open kind's sections, as the list answered them (`sectionRows`). */
  noLongerRows: readonly SectionExperience[] | undefined;
  selectedExperienceId: number | null;
}) {
  const { activeView, crowdedOut, listAnswered, experiences, noLongerRows, selectedExperienceId } = opts;
  const regionId = activeView?.regionId ?? opts.regionId;
  const kindId = activeView?.kindId ?? null;
  const listHoldsSelected = selectedExperienceId !== null && experiences.some(e => e.id === selectedExperienceId);
  const counts = useMemo(() => {
    if (!listAnswered) return undefined;
    return kindId !== null ? (crowdedOut ?? []).filter(entry => entry.kindId === kindId) : crowdedOut ?? [];
  }, [listAnswered, kindId, crowdedOut]);
  // A card is looked for in the open kind's tail alone: one of another kind is
  // not this list's, and is dropped as the list's own rule says. With no kind
  // open, every kind's tail is asked (`lookupKindId` null).
  const tail = useRegionTail({
    regionId, counts, selectedExperienceId, listHoldsSelected, includeChildren: true, lookupKindId: kindId,
  });
  const noLonger = useNoLonger({ regionId, rows: noLongerRows, selectedExperienceId, listHoldsSelected });
  /** A row of the open kind's list, its section or its tail, by id. */
  const findExperience = useCallback(
    (id: number): Experience | undefined => experiences.find(e => e.id === id) ?? noLonger.find(id) ?? tail.find(id),
    [experiences, noLonger, tail],
  );
  const inSection = selectedExperienceId !== null && noLonger.find(selectedExperienceId) !== undefined;
  /** The list lacks the open card and neither its section nor a tail holds it, once the tail has said all it can. */
  const listLacksSelected = !listHoldsSelected && !inSection && tail.settled && tail.card === null;
  return { tail, noLonger, findExperience, listLacksSelected };
}

/**
 * A region's whole list, with its subregions: today's, or as of the year the
 * traveller set (#2653). One function for the two reads that share its key.
 */
function readRegion(regionId: number, year: number | null) {
  const options = { includeChildren: true, limit: WHOLE_REGION_LIMIT };
  return year === null ? fetchExperiencesByRegion(regionId, options) : fetchPastRegionList(regionId, options, year);
}

export function useDiscoverExperiences() {
  const {
    selectedWorldView, selectedWorldViewId, worldViewsHere, setSelectedWorldView,
    selectedRegion, setSelectedRegion, regionBreadcrumbs,
  } = useNavigation();
  const { address, go } = useAppAddress();

  const kindId = address?.mode === 'discover' ? address.kindId : null;
  const listOpen = kindId !== null && selectedRegion !== null;

  // The trail to the region in question. The ancestors read answers it for
  // certain; until it does — it fires on every selection — the trail is what a
  // click already knows: one step down from the last level, or back up to one
  // of its own entries. Without this the crumbs would lag every click by one
  // request, and drop the region just entered for its duration.
  const trail = useMemo((): Region[] => {
    if (!selectedRegion) return [];
    const last = regionBreadcrumbs[regionBreadcrumbs.length - 1];
    if (last?.id === selectedRegion.id) return regionBreadcrumbs;
    const at = regionBreadcrumbs.findIndex(r => r.id === selectedRegion.id);
    if (at !== -1) return regionBreadcrumbs.slice(0, at + 1);
    if (last && selectedRegion.parentRegionId === last.id) return [...regionBreadcrumbs, selectedRegion];
    return [selectedRegion];
  }, [selectedRegion, regionBreadcrumbs]);

  // The tree level: the region itself, or — with its list open — its parent,
  // where the chip was clicked.
  const levelTrail = listOpen ? trail.slice(0, -1) : trail;
  const currentParentId = listOpen
    ? (selectedRegion.parentRegionId ?? null)
    : (selectedRegion?.id ?? null);
  const breadcrumbs = useMemo(
    (): DiscoverBreadcrumb[] => levelTrail.map(r => ({ regionId: r.id, regionName: r.name })),
    [levelTrail],
  );

  // Fetch experience kinds (for icon/name mapping)
  const { data: kinds = [] } = useQuery({
    queryKey: queryKeys.experiences.kinds,
    queryFn: fetchExperienceKinds,
    staleTime: 300000,
  });

  // The year the lists are read as of, null for today (#2653): the tree's
  // counts and the kind's list follow it, each a count of the list of the
  // date shown (ADR-0217 decision 8).
  const listYear = usePastYear();

  // Fetch region counts for current tree level
  const { data: regionCounts = [], isLoading: countsLoading } = useQuery({
    queryKey: queryKeys.discover.regionCounts(selectedWorldViewId, currentParentId, listYear),
    queryFn: () => (listYear === null
      ? fetchExperienceRegionCounts(selectedWorldViewId!, currentParentId ?? undefined)
      : fetchPastRegionCounts(selectedWorldViewId!, currentParentId ?? undefined, listYear)),
    enabled: !!selectedWorldViewId,
    staleTime: 120000,
  });

  // Active kinds (only those with counts at this level)
  const activeKinds = useMemo(() => {
    const kindIds = new Set<number>();
    for (const rc of regionCounts) {
      for (const sid of Object.keys(rc.kind_counts)) {
        kindIds.add(Number(sid));
      }
    }
    return kinds.filter(s => kindIds.has(s.id));
  }, [kinds, regionCounts]);

  // Total experience count per kind at current level
  const levelTotals = useMemo(() => {
    const totals: Record<number, number> = {};
    for (const rc of regionCounts) {
      for (const [sid, count] of Object.entries(rc.kind_counts)) {
        totals[Number(sid)] = (totals[Number(sid)] || 0) + count;
      }
    }
    return totals;
  }, [regionCounts]);

  // The open list: the region in question and the kind the address names.
  const activeView = useMemo((): ActiveView | null => {
    if (!listOpen) return null;
    const kind = kinds.find(c => c.id === kindId);
    if (!kind) return null;
    return { regionId: selectedRegion.id, regionName: selectedRegion.name, kindId: kind.id, kindName: kind.name };
  }, [listOpen, kinds, kindId, selectedRegion]);

  // A kind nobody knows is dropped from the address, in place, once the
  // kinds have answered — before that, every kind is unknown.
  useEffect(() => {
    if (address === null || kindId === null || kinds.length === 0) return;
    if (kinds.some(c => c.id === kindId)) return;
    go({ ...address, kindId: null }, { replace: true });
  }, [address, kindId, kinds, go]);

  // The card the address names — of this region, and only once the region is
  // here: during a restore the address arrives first.
  const addressedExperienceId = address !== null && selectedRegion !== null && address.regionId === selectedRegion.id
    ? address.experienceId
    : null;

  // Fetch experiences for active view (region + source)
  const { data: experiencesData, isLoading: experiencesLoading } = useQuery({
    // Keyed on the region alone. The response is kind-independent — the
    // filter below runs in `select`, per observer — so carrying `kindId` in
    // the key gave each tab its own cache entry and refetched the whole region
    // on every switch. That was wasteful at 500 rows and is more so now that a
    // region is fetched whole. The `queryKeys.discover.experiencesAll` prefix used for
    // invalidation is unchanged.
    //
    // Read for an open list, and also for a card the address names without a
    // kind — the header writes that on the way from the map — so that the
    // kind can be read off the object below.
    queryKey: queryKeys.discover.experiences(selectedRegion?.id, listYear),
    // The kind filter runs in `select` below, on what came back — so a
    // truncated response is filtered, not a filtered response truncated. At 500
    // that lost the smaller kinds first: on 2026-08-19 Europe held 69 museums
    // among 661 experiences, and `Museo del Prado` sorted past the cut.
    queryFn: () => readRegion(selectedRegion!.id, listYear),
    enabled: selectedRegion !== null && (listOpen || addressedExperienceId !== null),
    staleTime: 120000,
    select: (data) => {
      const sections = sectionRows(data);
      if (!activeView) return { ...data, sections };
      // The places offered in the selected kind, by any of their memberships,
      // each shown as that kind sees it (ADR-0084, #1245).
      // The best known first, by the fame Map mode orders a kind's group by
      // (`byFame`, ADR-0172, #2224), then by the name the kind calls them: Rome's places of worship open on the
      // Pantheon, not on an abbey whose name comes first.
      // The kind's section, the last row of its list (ADR-0217 decision 7).
      return {
        ...data,
        experiences: inNameOrder(data.experiences.flatMap(e => {
          const shown = shownInKind(e, activeView.kindId);
          return shown ? [shown] : [];
        })).sort(byFame),
        sections: sections.filter(row => row.kind_id === activeView.kindId),
      };
    },
  });

  const experiences = useMemo(() => experiencesData?.experiences ?? [], [experiencesData]);
  /**
   * The open kind's rows: what a map frames as a new set. Opening the kind's
   * section changes neither, so the map does not fly back out to the region
   * when a reader asks to see what used to be there. Stable while the answer
   * is (React Query shares equal results).
   */
  const experienceSet = experiencesData?.experiences;

  // The places themselves, as the region answered them: a row above is the place
  // as one kind shows it, which a curator's dialog must not be handed — a site
  // former under World Heritage Sites and listed elsewhere is not former itself,
  // and its verdict is the place's (#1289). Same key, so the same cache entry
  // and no second request; no `select`, so the rows are the answer's own.
  const { data: placesData } = useQuery({
    queryKey: queryKeys.discover.experiences(selectedRegion?.id, listYear),
    queryFn: () => readRegion(selectedRegion!.id, listYear),
    enabled: selectedRegion !== null && (listOpen || addressedExperienceId !== null),
    staleTime: 120000,
  });
  const placeRows = useMemo(
    () => new Map((placesData?.experiences ?? []).map(place => [place.id, place])),
    [placesData?.experiences],
  );
  /** Whether the caller may curate the region itself — add to it, see what it rejected (#613). */
  const curatesRegion = placesData?.curatesRegion ?? false;
  /** The place's own row for a row shown in one kind, which is what a curator answers about. */
  const placeRowOf = useCallback(
    (row: Experience): Experience => placeRows.get(row.id) ?? row,
    [placeRows],
  );

  // A card without a kind: the kind is the object's own, so it is read
  // off the object and written into the address in place; an object the region
  // does not hold is dropped the same way. Not before the kinds and the
  // region have answered — until then every object is unknown — and a read that
  // failed is not an answer: it must not spend a shared link on a hiccup.
  //
  // Both this and the open list's own drop below first ask whether a merge
  // folded the card into another place (#1247): its address then moves to the
  // surviving place's card instead of being dropped, and the next pass finds
  // that place in the list.
  const selectedExperienceId = activeView ? addressedExperienceId : null;
  // A card a section holds opens in that section's kind: Nelson's Pillar in
  // Monuments & memorials, or as of 1980 Liverpool in World Heritage Sites.
  const addressedObject = addressedExperienceId === null
    ? undefined
    : experiencesData?.experiences.find(e => e.id === addressedExperienceId)
      ?? experiencesData?.sections.find(row => row.id === addressedExperienceId);
  const lookup = kindlessLookup({ address, addressedExperienceId, kindId, selectedExperienceId });
  const { tail, noLonger, findExperience, listLacksSelected } = useDiscoverTail({
    activeView,
    regionId: selectedRegion?.id ?? null,
    crowdedOut: experiencesData?.crowdedOut,
    listAnswered: experiencesData !== undefined,
    experiences,
    noLongerRows: activeView ? experiencesData?.sections : undefined,
    selectedExperienceId: lookup.cardId,
  });
  const kindless = kindlessOutcome({
    unkinded: lookup.unkinded, addressedObject, tail, kindsKnown: kinds.length > 0, listAnswered: experiencesData !== undefined,
  });
  const unkindedMissing = kindless.missing;

  const listMissing = address !== null && selectedExperienceId !== null && experiencesData !== undefined
    && listLacksSelected;
  const foldedInto = useFoldedCard(addressedExperienceId, unkindedMissing || listMissing);
  const moveOrDrop = useCallback((at: AppAddress, into: FoldedInto | null) => go(
    { ...at, experienceId: into?.id ?? null, pointId: into?.pointId ?? null },
    { replace: true, names: { experience: into?.name, point: into?.pointName } },
  ), [go]);

  useKindlessCard({ address, ...kindless, kinds, foldedInto, moveOrDrop, go });

  // A card the open list does not hold — hidden, rejected, elsewhere, of
  // another kind, or not there at all — is dropped from the address once
  // the list has answered, in place and in silence: one answer for all of them.
  // A *successful* answer, for the reason above.
  useEffect(() => {
    if (address === null || !listMissing || foldedInto === undefined) return;
    moveOrDrop(address, foldedInto);
  }, [address, listMissing, foldedInto, moveOrDrop]);

  // Bring the card's slug up to date once the list names it, the way the region
  // brings its own: a deep link carries whatever slug it was made with, or none.
  // Written on the latest address, so a part the part's card dropped in the
  // same commit is not written back (as in `useExperienceContext`).
  const openCard = selectedExperienceId === null
    ? undefined
    : findExperience(selectedExperienceId);
  useEffect(() => {
    if (address === null || !openCard?.name) return;
    const name = openCard.name;
    go(at => (at.experienceId === openCard.id ? at : null), { replace: true, names: { experience: name } });
  }, [address, openCard, go]);

  // Fetch locations for the selected experience (for map display): the read its
  // panel lists the places from, asked about the region the address names
  // (`cardPlacesQuery`, #657), so the two share one request.
  const { data: selectedLocationsData, isPending: selectedLocationsPending } = useQuery({
    ...cardPlacesQuery(selectedExperienceId ?? 0, address?.regionId ?? null),
    enabled: !!selectedExperienceId,
  });
  // The open card's own read, while a card is open.
  const selectedRead = selectedExperienceId ? selectedLocationsData : undefined;

  // Locations for the map: when experience is selected, show its locations
  const selectedExperienceLocations = useMemo(() => {
    if (!selectedExperienceId) return null;
    if (selectedLocationsData?.locations && selectedLocationsData.locations.length > 0) {
      return selectedLocationsData.locations.map(l => ({
        id: l.id,
        lng: l.longitude,
        lat: l.latitude,
        name: l.name || undefined,
        // The source's reference, which names a part the source left unnamed (#1268).
        externalRef: l.external_ref ?? undefined,
      }));
    }
    // Fallback to the place's own coordinate; a whole has none to fall back to
    // (#2122), and the view frames it by its `focus` instead.
    const exp = findExperience(selectedExperienceId);
    const own = exp ? ownPoint(exp) : null;
    return own ? [{ lng: own[0], lat: own[1] }] : null;
  }, [selectedExperienceId, selectedLocationsData, findExperience]);

  /** What a row of the current level knows about itself: enough to be selected. */
  const rowRegion = useCallback((regionId: number, regionName: string): Region => ({
    id: regionId,
    worldViewId: selectedWorldViewId ?? 0,
    name: regionName,
    description: null,
    parentRegionId: currentParentId,
    color: null,
  }), [selectedWorldViewId, currentParentId]);

  // Navigate into a region (drill down): the region is the level now.
  const navigateToRegion = useCallback((regionId: number, regionName: string) => {
    setSelectedRegion(rowRegion(regionId, regionName), { kindId: null });
  }, [setSelectedRegion, rowRegion]);

  // Navigate to a breadcrumb level: one of the trail's own entries, or the root.
  const navigateToBreadcrumb = useCallback((index: number) => {
    setSelectedRegion(index < 0 ? null : levelTrail[index] ?? null, { kindId: null });
  }, [setSelectedRegion, levelTrail]);

  // Open experience view for a region + source: the region is in question, the
  // tree stays at its parent.
  const openExperienceView = useCallback((
    regionId: number,
    regionName: string,
    kindId: number,
    _kindName: string,
  ) => {
    setSelectedRegion(rowRegion(regionId, regionName), { kindId });
  }, [setSelectedRegion, rowRegion]);

  // Close experience view (back to tree): the level the list was opened from.
  const closeExperienceView = useCallback(() => {
    setSelectedRegion(levelTrail[levelTrail.length - 1] ?? null, { kindId: null });
  }, [setSelectedRegion, levelTrail]);

  // Open or close a card: a step the visitor took, so Back undoes it.
  const setSelectedExperienceId = useCallback((id: number | null) => {
    if (address === null) return;
    // The list's row or the tail's, so a tail's card is written with its slug at once.
    const name = id === null ? undefined : findExperience(id)?.name;
    go(at => ({ ...at, experienceId: id }), { names: { experience: name } });
  }, [address, findExperience, go]);

  // A part of the open card's object on a card of its own (#1271): opening and
  // closing one are steps, dropping one its object does not hold a correction.
  const selectedPointId = selectedExperienceId !== null ? (address?.pointId ?? null) : null;
  const openPoint = useCallback((pointId: number, pointName: string) => {
    if (address === null) return;
    go(at => ({ ...at, pointId }), { names: { point: pointName } });
  }, [address, go]);
  // A part chosen on the map, on its object's card at once: Britz's outline
  // opens Britz on the Berlin estates' card, one step.
  const openPart = useCallback((experienceId: number, pointId: number, pointName: string) => {
    if (address === null) return;
    go(at => ({ ...at, experienceId, pointId }), { names: { experience: findExperience(experienceId)?.name, point: pointName } });
  }, [address, findExperience, go]);
  const closePoint = useCallback(() => {
    if (address === null) return;
    go(at => ({ ...at, pointId: null }));
  }, [address, go]);
  const dropPoint = useCallback(() => {
    if (address === null) return;
    go(at => ({ ...at, pointId: null }), { replace: true });
  }, [address, go]);

  // Switching from the Discover picker. The reset of everything above is not
  // Discover's to do: it derives from the region `useNavigation` clears on a
  // switch, in the same commit, so no render escapes with the new world view
  // and the old level.
  const changeWorldView = useCallback((wv: WorldView) => {
    setSelectedWorldView(wv);
  }, [setSelectedWorldView]);

  return {
    // World view
    worldViewsHere,
    selectedWorldView,
    selectedWorldViewId,
    changeWorldView,

    // Tree navigation
    breadcrumbs,
    currentParentId,
    regionCounts,
    countsLoading,
    navigateToRegion,
    navigateToBreadcrumb,

    // Sources
    kinds,
    activeKinds,
    levelTotals,

    // Experience view
    activeView,
    openExperienceView,
    closeExperienceView,
    experiences,
    findExperience,
    tail,
    placeRowOf,
    curatesRegion,
    experiencesLoading,
    experienceSet,
    noLonger,

    // Detail panel
    selectedExperienceId,
    setSelectedExperienceId,
    selectedPointId,
    openPoint,
    openPart,
    closePoint,
    dropPoint,
    selectedExperienceLocations,
    /**
     * The outline or line the selected place stands on, from its own locations
     * read (#2652): a crowded-out place's card is read there, not in the
     * region's batch, and is marked and framed by it all the same.
     */
    selectedExperienceGround: selectedRead?.ground,
    /** The selected object's parts' grounds from the same read, each keyed by its place (ADR-0242). */
    selectedPartGrounds: selectedRead?.partGrounds,
    /**
     * The selected object's own location fetch has *settled* — so
     * `selectedExperienceLocations` is as good as it will get, rather than the
     * one-point fallback, which is indistinguishable from a genuine single place.
     * The map waits for this before framing a selection, or it frames the
     * fallback point and then frames again when the places arrive.
     *
     * Settled rather than "has data", deliberately: a failed fetch never gets
     * data, and gating on presence would mean a list click that opens a panel and
     * a map that never moves. The fallback point is a worse frame than the places
     * and a better one than none.
     */
    selectedLocationsResolved: !selectedExperienceId || !selectedLocationsPending,
  };
}
