/**
 * ExperienceList - Display experiences grouped by kind
 *
 * Features:
 * - Grouped by kind_name (e.g., "World Heritage Sites")
 * - Hover-to-highlight: bidirectional between list and markers
 * - Click expands inline details
 * - Checkboxes for authenticated users to mark visited
 * - Multi-location support: shows location count and expandable locations
 */

import { useCallback, useMemo, useState, useRef, useEffect } from 'react';
import {
  outsideViewLabel, rowKey, rowEstimate,
  flattenGroups, expansionForSelection, rowIndexByExperienceId, experienceIdsInVisibleRange,
  type ExperienceGroupLike,
} from './ExperienceList/utils';
import { useInViewFilter } from './ExperienceList/useInViewFilter';
import { useListScrollAnchor } from './ExperienceList/useListScrollAnchor';
import { useListStart } from './ExperienceList/useListStart';
import { cardAboveGroups, echoRows, groupByEveryKind } from './ExperienceList/kindRows';
import { useOpenedKind } from './ExperienceList/useOpenedKind';
import { GroupHeader } from './ExperienceList/GroupHeader';
import { narrowGroups } from './ExperienceList/kindTypes';
import { NoticeLink } from './shared/NoticeLink';
import { NoLongerPlace, NoLongerRow } from './shared/NoLongerRow';
import { noLongerSections, withNoLongerGroups } from './ExperienceList/noLongerRows';
import { RejectedSection } from './ExperienceList/RejectedSection';
import { TailPlace, TailRow } from './ExperienceList/TailRow';
import { useListTails } from './ExperienceList/useListTails';
import { withTailCard } from './ExperienceList/tailRows';
import {
  Box,
  Typography,
  List,
  Button,
  Snackbar,
  Alert,
} from '@mui/material';
import AssignIcon from '@mui/icons-material/PlaylistAdd';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useExperienceContext } from '../hooks/useExperienceContext';
import { useHoverActions } from '../hooks/useHoverContext';
import { useAuth } from '../hooks/useAuth';
import { useNewBadgeImpressions } from '../hooks/useNewBadgeImpressions';
import { tailPins } from '../hooks/useRegionTail';
import { useVisitedExperiences, useVisitedLocations, useVisitWritePending } from '../hooks/useVisitedExperiences';
import { useRegionLocations } from '../hooks/useRegionLocations';
import { fetchExperienceKinds, type Experience, type ExperienceTreasure, type NoLongerMark } from '../api/experiences';
import { unrejectExperience, removeExperienceFromRegion } from '../api/curation';
import type { Reasoned } from './shared/ReasonMenu';
import type { REGION_REFUSAL_REASON_CODES } from '@tyr/shared/curationLog';
import { useNavigation } from '../hooks/useNavigation';
import { locationLabel, pointOfRow } from '../utils/locationLabel';
import { LazyAddExperienceDialog, LazyCurationDialog } from './shared/lazyCurationDialogs';
import { PointPreviewDialog } from './shared/PointPreviewDialog';
import { WorkPreviewDialog } from './shared/WorkPreviewDialog';
import { workToCorrect, type WorkToCorrect } from './shared/WorkCorrection';
import type { LocationRowData } from './ExperienceList/LocationRow';
import { invalidateExperiences } from '../utils/queryInvalidation';
import { LoadingSpinner } from './shared/LoadingSpinner';
import { ExperienceListItem } from './ExperienceList/ExperienceListItem';
import { VirtualRow } from './shared/VirtualRow';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useSeenWindowIds } from '../hooks/useSeenWindowIds';
import { queryKeys } from '../api/queryKeys';
import { groupParts } from '../utils/partGroups';
import { CARD_BROWSE_THRESHOLD } from './ExperienceList/CardLocationList';
import { LazyVisitRemovedLine } from './shared/lazyVisitTrips';

/** Why a rejected place is taken out of the region (#863). */
type RegionRefusal = Reasoned<typeof REGION_REFUSAL_REASON_CODES>;

interface ExperienceListProps {
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
}

export function ExperienceList({ scrollContainerRef }: ExperienceListProps) {
  const {
    experiences,
    experiencesLoading,
    curatesRegion,
    noLonger,
    regionId,
    viewBounds,
    selectedExperienceId,
    toggleSelectedExperience,
    selectedPointId,
    openPoint,
    closePoint,
    dropPoint,
    arrivedAtExperienceId,
    settleArrival,
    triggerFlyTo,
    setExpandedKindNames,
    kindTypes,
    kindTypeIndex,
    setKindType,
    tail,
    tailPoints: tailLocations,
  } = useExperienceContext();
  // Hover is a store, not state, and this component reads none of its values:
  // they change on every mouse move, and this render builds the whole list —
  // every group header, both dialogs, and any open card. What a hover changes is
  // read where it is drawn (the row, the place, the map's preview card), and
  // reacted to in an effect where it moves the list (`useListScrollAnchor`).
  const { store: hoverStore, setHoveredFromList } = useHoverActions();
  const { isAuthenticated, isCurator, user } = useAuth();
  const { selectedRegion } = useNavigation();
  const queryClient = useQueryClient();
  const { visitedStatusOf, progressOf, markVisited, unmarkVisited } = useVisitedExperiences();
  // Any visit write of this traveller on its way, a seen work's venue included:
  // every control that writes one waits on it (#2120).
  const isMutating = useVisitWritePending();
  const {
    markLocationVisited,
    unmarkLocationVisited,
    markAllLocations,
    unmarkAllLocations,
    isLocationVisited,
  } = useVisitedLocations();

  // Batch-fetch all locations for all experiences in the region (single request)
  const { locationsByExperience, locationsResolved } = useRegionLocations(regionId);

  // The open part's steps go through its object's parts in this region — what
  // the map is showing — rather than across the whole object (#1271).
  // A part outside the region steps within its group of the card's list —
  // Italy's pile dwellings, from one of them — where the list is long enough to
  // draw groups. The groups are of every part, not of what a search left: a
  // search narrows the list to read, and the steps still walk the group.
  const pointSteps = useMemo(() => {
    if (selectedPointId === null || selectedExperienceId === null) return null;
    const places = locationsByExperience[selectedExperienceId] ?? [];
    const inRegion = places.filter(loc => loc.in_region);
    if (inRegion.some(loc => loc.id === selectedPointId)) {
      return { ids: inRegion.map(loc => loc.id), within: `in ${selectedRegion?.name ?? 'this region'}` };
    }
    if (places.length <= CARD_BROWSE_THRESHOLD) return null;
    const outside = places.filter(loc => !loc.in_region).map(loc => ({ ...loc, regionPath: loc.region_path }));
    const group = groupParts(outside).find(g => g.parts.some(loc => loc.id === selectedPointId));
    return group ? { ids: group.parts.map(loc => loc.id), within: `in ${group.label}` } : null;
  }, [selectedPointId, selectedExperienceId, locationsByExperience, selectedRegion?.name]);


  // Curator state
  const [curationTarget, setCurationTarget] = useState<Experience | null>(null);
  // The place a curator opened from a card's row, held as the place: the dialog
  // below is mounted for as long as this list is and reconciles across objects.
  const [correctionTarget, setCorrectionTarget] = useState<
    { experience: Experience; location: LocationRowData } | null
  >(null);
  // The work a curator opened from the same card, held the same way and for the
  // same reason. Its own state rather than a union with the place: a card can
  // show both lists, and the two dialogs are different questions.
  const [workTarget, setWorkTarget] = useState<WorkToCorrect | null>(null);
  // What the last correction did, said here — the list has no other line for it.
  const [correctionNotice, setCorrectionNotice] = useState<string | null>(null);
  const [rejectedSectionOpen, setRejectedSectionOpen] = useState(false);
  const [addDialogState, setAddDialogState] = useState<{
    open: boolean;
    defaultKindId?: number;
    defaultTab?: 0 | 1;
  }>({ open: false });

  // Fetch kinds to map kind names → IDs for per-group add buttons
  const { data: kindsData } = useQuery({
    queryKey: queryKeys.experiences.kinds,
    queryFn: fetchExperienceKinds,
    enabled: !!isCurator,
  });

  // Build a kind name → kind ID lookup
  const kindNameToId = useMemo(() => {
    const map = new Map<string, number>();
    kindsData?.forEach((s) => map.set(s.name, s.id));
    return map;
  }, [kindsData]);

  // What a curator may do here is the server's answer, by the rule its writes
  // apply (#613): the region's own actions by whether the region is in scope,
  // a place's by whether that place is — a curator of Tuscany who opens Italy
  // curates the Uffizi but not the Colosseum, and adds nothing to Italy.
  const hasCuratorScope = !!isCurator && curatesRegion;

  // Separate active and rejected experiences
  const activeExperiences = useMemo(() => experiences.filter((exp) => !exp.is_rejected), [experiences]);
  const rejectedExperiences = useMemo(() => experiences.filter((exp) => exp.is_rejected), [experiences]);

  /**
   * The list answers about the map's view rather than about the whole region
   * (#553). Nothing keys on a zoom level: when the view holds every one of the
   * region's objects the hidden count is zero and no control renders, which is
   * what a reader zoomed out far enough gets without asking for it.
   */
  const {
    listedExperiences, outsideView, isFiltered: groupsAreFiltered,
    showWholeRegion, toggleWholeRegion, totalByKind,
  } = useInViewFilter(
    activeExperiences, locationsByExperience, viewBounds, regionId, selectedExperienceId,
  );

  const unrejectMutation = useMutation({
    mutationFn: ({ experienceId, rId }: { experienceId: number; rId: number }) =>
      unrejectExperience(experienceId, rId),
    onSuccess: () => {
      invalidateExperiences(queryClient, { regionId });
    },
  });

  const removeFromRegionMutation = useMutation({
    mutationFn: ({ experienceId, rId, why }: { experienceId: number; rId: number; why: RegionRefusal }) =>
      removeExperienceFromRegion(experienceId, rId, why),
    onSuccess: () => {
      invalidateExperiences(queryClient, { regionId });
    },
  });

  // Track which groups are expanded
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());

  // Refs for scrolling to items (experiences and locations)
  const itemRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  // Where an echo row's element would be registered, read by nothing: the list
  // aims only at a place's home row (`kindRows.ts`).
  const echoRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  // `HTMLElement`, not `HTMLDivElement`: a place row is the `li` its `List`
  // parent expects — see `LocationRow`.
  const locationRefs = useRef<Map<number, HTMLElement>>(new Map());

  // The kind the selected card was opened from, for a place in several kinds:
  // its card opens in that kind's row (#1245, `useOpenedKind`).
  const { openedKindId, openFrom } = useOpenedKind(selectedExperienceId);

  // Every place under each of its kinds, sorted by the kinds' display order, the
  // rows rebuilt only when the listed places change; one of a place's rows is the
  // home its card opens in, the rest are echoes (`kindRows.ts`).
  const kindGroups = useMemo(() => groupByEveryKind(listedExperiences), [listedExperiences]);
  // With each kind's tail, the row that ends its group (ADR-0172, #2201).
  const { groups: tailGroups, sections: tails } = useListTails({
    groups: kindGroups, tail, kindTypeIndex, kindTypes, selectedExperienceId,
  });
  // And each kind's section, the last row of its group (ADR-0217 decision 7):
  // a group of its own for a kind only a section holds.
  const allGroups = useMemo(
    () => withNoLongerGroups(tailGroups, noLonger.rows, new Set(kindTypeIndex.keys())),
    [tailGroups, noLonger.rows, kindTypeIndex],
  );
  const gone = useMemo(() => noLongerSections(noLonger.rows, noLonger.open), [noLonger.rows, noLonger.open]);
  // The open card where only a section holds it: its group opens for it.
  const sectionCard = useMemo(
    () => (selectedExperienceId === null || experiences.some(exp => exp.id === selectedExperienceId)
      ? null : noLonger.find(selectedExperienceId) ?? null),
    [selectedExperienceId, experiences, noLonger],
  );
  // A kind's group narrowed to the type its chips chose, the pins with it (#589).
  const groups = useMemo(
    () => narrowGroups(allGroups, kindTypes, selectedExperienceId),
    [allGroups, kindTypes, selectedExperienceId],
  );
  // A place in several kinds opened from its pin or an address has its card
  // above the groups, and every row of it is an echo (#1262). The card is a row
  // object of its own, so a click on it is told from a click on its echoes.
  const placeAbove = useMemo(
    () => cardAboveGroups(listedExperiences, selectedExperienceId, openedKindId),
    [listedExperiences, selectedExperienceId, openedKindId],
  );
  const cardAbove = useMemo(() => (placeAbove ? { ...placeAbove } : null), [placeAbove]);
  const echoes = useMemo(
    () => echoRows(groups, selectedExperienceId, openedKindId, cardAbove !== null),
    [groups, selectedExperienceId, openedKindId, cardAbove],
  );
  const echoesRef = useRef(echoes);
  echoesRef.current = echoes;
  // What the list opens by itself and scrolls to is a place's home row, never an echo.
  const homeGroups = useMemo(
    () => groups.map(group => ({ ...group, experiences: group.experiences.filter(exp => !echoes.has(exp)) })),
    [groups, echoes],
  );

  // Reset when the region changes, during render rather than in an effect:
  // `shownExperiences` below pairs `expandedGroups` with `groups`, and an
  // effect-based reset leaves one render where they belong to different
  // regions. With the new region already in the React Query cache there is no
  // loading render to hide it — `groups` is region B's while `expandedGroups`
  // is still A's, so the impressions effect of that commit reports whichever of
  // B's groups happens to share a name with one A had open, before auto-expand
  // opens the first group instead. That stamp is not recoverable: the server
  // keeps the first impression, so those rows spend the reader's week unseen.
  //
  // The tracker is state, not a ref, which is what makes this restart-safe.
  // `regionId` arrives through navigation, and React Router pushes that in a
  // transition — a render React may discard and replay. A ref is shared with
  // the committed fiber, so it would keep the new id across a discard while the
  // queued reset went with the discarded tree, and the replayed render would
  // find the condition already false and skip the reset entirely. State is
  // queued on the same work-in-progress tree as the reset, so the two are
  // discarded and replayed together.
  const [trackedRegionId, setTrackedRegionId] = useState(regionId);
  const hasAutoExpanded = useRef(false);
  /** The card the last automatic expansion answered; see `expansionForSelection`. */
  const expandedForCard = useRef<number | null>(null);
  if (regionId !== trackedRegionId) {
    setTrackedRegionId(regionId);
    hasAutoExpanded.current = false;
    expandedForCard.current = null;
    setExpandedGroups(new Set());
  }

  // The parent's copy stays in an effect — setting another component's state
  // during render is what React forbids — with its own tracker, since the one
  // above belongs to the render-phase reset.
  const parentResetRegionId = useRef(regionId);
  useEffect(() => {
    if (regionId !== parentResetRegionId.current) {
      parentResetRegionId.current = regionId;
      setExpandedKindNames(new Set());
    }
  }, [regionId, setExpandedKindNames]);

  // What the list opens by itself — the card's group, and a region's first
  // group once — is `expansionForSelection`'s decision, so the rule can be read
  // and tested in one place. `selectedExperienceId` comes from the address, and
  // is therefore known before this region's rows have arrived.
  //
  // `expandedGroups` is a dependency because the decision is made against what
  // is open. That makes the effect re-run on every toggle, which is why the
  // decision carries `forCard`: a re-run for a card already answered returns
  // null, so a reader who collapses the group is not overruled by the next
  // render.
  useEffect(() => {
    const decision = expansionForSelection({
      groups: withTailCard(withTailCard(homeGroups, tail.card), sectionCard),
      selectedExperienceId,
      expanded: expandedGroups,
      openedForRegion: hasAutoExpanded.current,
      openedForCard: expandedForCard.current,
    });
    if (!decision) return;
    hasAutoExpanded.current = true;
    expandedForCard.current = decision.forCard;
    if (!decision.open) return;
    setExpandedGroups(decision.open);
    setExpandedKindNames(decision.open);
  }, [homeGroups, tail.card, sectionCard, selectedExperienceId, expandedGroups, setExpandedKindNames]);

  // ── One flat list, so the rows can be windowed ──
  //
  // Grouped rendering and windowing do not compose: a virtualiser counts rows
  // and a group is not a row. So headers and the experiences of expanded groups
  // become one sequence, and a collapsed group contributes its header alone —
  // which is what `unmountOnExit` did before, arrived at differently.
  //
  // Measured on Europe, where the largest kind holds 467: rendering them all
  // blocked the main thread for 2.5 s in one task, and 2.9 s of the 3.8 s that
  // opening a region cost was these rows (#552).
  const flatRows = useMemo(
    () => flattenGroups(groups, expandedGroups, cardAbove, tails, gone),
    [groups, expandedGroups, cardAbove, tails, gone],
  );

  // Where each experience sits, so the scroll hook can ask the virtualiser for a
  // row that has no element yet — the whole point of windowing is that most rows
  // do not. How it reads this map, and why most of its movements deliberately do
  // not depend on it, is `useListScrollAnchor`'s own business.
  const rowIndexByExperience = useMemo(() => rowIndexByExperienceId(flatRows, echoes), [flatRows, echoes]);

  // A row's identity, not its position, which is unstable here (`rowKey`).
  const getRowKey = useCallback(
    (index: number) => (flatRows[index] ? rowKey(flatRows[index]) : index),
    [flatRows],
  );

  // Where the list starts inside the scroll container, which is not its top
  // (`useListStart`, #556).
  const { aboveRef: aboveListRef, listRef, listStart: scrollMargin } = useListStart<HTMLDivElement, HTMLUListElement>();
  const nothingInView = listedExperiences.length === 0 && activeExperiences.length > 0;

  const virtualizer = useVirtualizer({
    count: flatRows.length,
    getScrollElement: () => scrollContainerRef.current,
    // Measured, not guessed: in a 467-row list the guess decides where a scroll
    // lands, since only the rows a reader has passed carry a real height (`rowEstimate`).
    estimateSize: (i) => rowEstimate(flatRows[i]),
    getItemKey: getRowKey,
    scrollMargin,
    overscan: 8,
  });

  // Every movement of this list, and the reasons each one is narrower than it
  // looks, live in one place — see the hook.
  const { handleCardOpened, measureRow, expectFlight, expectCardMove } = useListScrollAnchor({
    hoverStore, selectedExperienceId,
    scrollContainerRef, itemRefs, locationRefs, virtualizer, rowIndexByExperience,
  });

  // The card the page arrived with takes the focus once it has opened, so a
  // reader who followed a link with a keyboard or a screen reader lands in what
  // the link named rather than at the top of the page (#644). Once: settling
  // the arrival forgets it, so a card opened later by a click moves no focus.
  // Without scrolling — where the card is aimed is the anchor's decision above.
  const arrivedAtRef = useRef(arrivedAtExperienceId);
  arrivedAtRef.current = arrivedAtExperienceId;
  const handleCardOpenedHere = useCallback((experienceId: number) => {
    handleCardOpened(experienceId);
    if (experienceId !== arrivedAtRef.current) return;
    settleArrival();
    itemRefs.current.get(experienceId)
      ?.querySelector<HTMLElement>('[data-selected="true"]')
      ?.focus({ preventScroll: true });
  }, [handleCardOpened, settleArrival]);

  const toggleGroup = (kindName: string) => {
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(kindName)) {
        next.delete(kindName);
      } else {
        next.add(kindName);
      }
      setExpandedKindNames(next);
      return next;
    });
  };

  // Declared once, not per row. These are props of a memoised component: a
  // closure rebuilt on each render would defeat the memo entirely, and the list
  // re-renders on every hover.
  const handleHover = useCallback((exp: Experience) => setHoveredFromList(exp.id, null), [setHoveredFromList]);
  const handleLeave = useCallback(() => setHoveredFromList(null, null), [setHoveredFromList]);

  // Read through a ref, not a dependency. The selection is only consulted, never
  // rendered from, and depending on it would rebuild this handler on every
  // selection change — moving the whole-list re-render off the hover path and
  // onto the click path, where the frame is already busy flying the map.
  // ExperienceMarkers keeps its own context callbacks stable the same way.
  const selectedIdRef = useRef(selectedExperienceId);
  selectedIdRef.current = selectedExperienceId;

  const handleClick = useCallback((exp: Experience) => {
    // A click on an echo of the open card moves the card to that kind's row,
    // rather than closing it (#1245), and the list aims at it there.
    if (selectedIdRef.current === exp.id && echoesRef.current.has(exp)) {
      expectCardMove(exp.id);
      openFrom(exp.id, exp.kind_id);
      return;
    }
    const isClosing = selectedIdRef.current === exp.id;
    if (!isClosing) openFrom(exp.id, exp.kind_id);
    toggleSelectedExperience(exp.id);
    // Closing a card moves no camera. Flying back to the whole region would
    // throw away the pan or zoom the reader has usually made by then, which is
    // the list moving under them — the complaint every movement here is
    // narrowed to avoid. It would also fight #553: refitting the region
    // republishes the view, so closing one card silently changes which rows
    // are listed.
    if (!isClosing) {
      // Said before the flight so the list's re-aim knows the rows may move
      // under the card that is about to open — see `useListScrollAnchor`.
      expectFlight(exp.id);
      triggerFlyTo(exp.id);
    }
  }, [toggleSelectedExperience, triggerFlyTo, expectFlight, expectCardMove, openFrom]);

  const handleLocationVisitedToggle = useCallback((locationId: number, isVisited: boolean) => {
    if (isVisited) {
      unmarkLocationVisited(locationId);
    } else {
      markLocationVisited(locationId);
    }
  }, [markLocationVisited, unmarkLocationVisited]);

  const handleToggleAllLocations = useCallback((experienceId: number, markAsVisited: boolean) => {
    const inRegion = regionId ?? undefined;
    if (markAsVisited) {
      markAllLocations({ experienceId, regionId: inRegion });
    } else {
      unmarkAllLocations({ experienceId, regionId: inRegion });
    }
  }, [markAllLocations, unmarkAllLocations, regionId]);

  // The place's own tick, the one Discover writes (#2120): a place of no parts
  // from its row, a whole only from its card, as one visit on the whole that
  // names no part. Taking it back takes back that one row.
  const handleTogglePlace = useCallback((experienceId: number, tick: boolean) => {
    if (tick) markVisited(experienceId);
    else unmarkVisited(experienceId);
  }, [markVisited, unmarkVisited]);

  const handleLocationHover = useCallback((experienceId: number, locationId: number | null) => {
    setHoveredFromList(locationId === null ? null : experienceId, locationId);
  }, [setHoveredFromList]);

  // The place's own row, not the row as one of its kinds shows it: the edit is
  // the place's, and a type it writes belongs to the place's own membership.
  const ownRowsRef = useRef(new Map<number, Experience>());
  ownRowsRef.current = useMemo(() => new Map(experiences.map(exp => [exp.id, exp])), [experiences]);
  const handleCurate = useCallback(
    (exp: Experience) => setCurationTarget(ownRowsRef.current.get(exp.id) ?? exp), [],
  );
  // Stable for the same reason as `handleCurate`: it reaches every memoised
  // place row through the card, and a fresh function here re-renders them all.
  const handleCorrectPlace = useCallback(
    (experience: Experience, location: LocationRowData) => setCorrectionTarget({ experience, location }),
    [],
  );
  const closeCorrection = useCallback(() => setCorrectionTarget(null), []);
  // The works half, stable for the same reason: it reaches every work row
  // through the card, and a fresh function here re-renders them all.
  const handleCorrectWork = useCallback(
    (experience: Experience, work: ExperienceTreasure) => setWorkTarget(
      workToCorrect(experience, work, regionId),
    ),
    [regionId],
  );
  const closeWorkCorrection = useCallback(() => setWorkTarget(null), []);
  // Stable, so the two dialogs below — mounted for as long as this list is,
  // whether or not anyone has opened them — can hold their memo while the list
  // re-renders on every scroll of it.
  const closeCuration = useCallback(() => setCurationTarget(null), []);
  const closeAddDialog = useCallback(() => setAddDialogState({ open: false }), []);
  // Keyed on `.mutate`, not on the mutation. TanStack Query v5 returns a fresh
  // result object every render, so depending on the whole thing would rebuild
  // these on each one and drop the memo for every row in the Rejected section.
  // `.mutate` is stable across renders.
  const { mutate: unreject } = unrejectMutation;
  const { mutate: removeFromRegion } = removeFromRegionMutation;

  const handleUnreject = useCallback((exp: Experience) => {
    if (regionId) unreject({ experienceId: exp.id, rId: regionId });
  }, [regionId, unreject]);
  const handleRemoveFromRegion = useCallback((exp: Experience, why: RegionRefusal) => {
    if (regionId) removeFromRegion({ experienceId: exp.id, rId: regionId, why });
  }, [regionId, removeFromRegion]);

  const virtualItems = virtualizer.getVirtualItems();
  // What the viewport intersects, which is not what is mounted: `virtualItems`
  // carries the `overscan` rows on either side, deliberately below the fold. Read
  // after `getVirtualItems()` so the range belongs to this render.
  const visibleRange = virtualizer.range;
  // Rows the reader's window has actually held, accumulated per region and
  // flushed on a timer — the whole argument lives with `useSeenWindowIds`.
  const seenExperienceIds = useSeenWindowIds(
    experienceIdsInVisibleRange(flatRows, visibleRange), regionId);

  // `activeExperiences`, deliberately not the rows the view leaves: membership in
  // `seenExperienceIds` already means "this row rendered", since it is fed only
  // from `experienceIdsInVisibleRange`. Narrowing it to what is listed *now*
  // would drop rows the reader did see whose pins have left the view — and with
  // the 800 ms flush that is one ordinary drag-drag, after which the server's
  // first-impression rule means their week never starts (#553 review).
  // An open tail's rows count too, those the list does not hold already (#2201).
  const shownExperiences = useMemo(
    () => [...activeExperiences, ...tailPins(activeExperiences, tail.places)].filter(exp => seenExperienceIds.has(exp.id)),
    [activeExperiences, tail.places, seenExperienceIds],
  );
  useNewBadgeImpressions(shownExperiences, isAuthenticated, user?.id);

  if (experiencesLoading) {
    return <LoadingSpinner size={24} />;
  }

  // Offered only where there is something behind it: at low zoom the whole
  // region is on screen, so the line usually does not appear at all.
  const viewNotice = outsideView > 0 ? (
    <NoticeLink
      label={showWholeRegion ? 'Show only what is on the map' : outsideViewLabel(outsideView)}
      onClick={toggleWholeRegion}
    />
  ) : null;

  // A region whose places are all in a tail or a section still has those to offer (#2201).
  if (activeExperiences.length === 0 && rejectedExperiences.length === 0 && tail.counts.length === 0
    && noLonger.rows.length === 0) {
    return (
      <Box sx={{ p: 2 }}>
        <Typography variant="body2" color="text.secondary">
          No experiences found in this region.
        </Typography>
      </Box>
    );
  }

  // Takes the narrower shape: a header draws a name and a count and has no use
  // for the priority the sort above needs.
  // What a header counts its rows against: the kind's whole region while the
  // view filters the list, the group before its type narrowed it while a type
  // does, and nothing — the shown count alone — otherwise.
  const headerTotal = (kindName: string): number | null => {
    if (groupsAreFiltered) return totalByKind.get(kindName) ?? null;
    if (kindTypes.has(kindName)) return kindTypeIndex.get(kindName)?.size ?? null;
    return null;
  };

  const renderGroupHeader = (group: ExperienceGroupLike) => (
    <GroupHeader
      group={group}
      expanded={expandedGroups.has(group.kindName)}
      onToggle={() => toggleGroup(group.kindName)}
      regionTotal={headerTotal(group.kindName)}
      types={kindTypeIndex.get(group.kindName)?.choices ?? []}
      activeType={kindTypes.get(group.kindName) ?? null}
      onType={(type) => setKindType(group.kindName, type)}
      kindId={kindTypeIndex.get(group.kindName)?.kindId ?? null}
      allCount={kindTypeIndex.get(group.kindName)?.size}
      canAdd={!!hasCuratorScope && !!regionId}
      onAdd={() => setAddDialogState({
        open: true,
        defaultKindId: kindNameToId.get(group.kindName),
        defaultTab: 0,
      })}
    />
  );

  // An echo of a place stays folded and keeps no reference: the list aims at,
  // and opens the card in, the place's home row or the card above the groups
  // (`kindRows.ts`). An echo of the open card says it is selected. So is a tail's
  // row of a place the list shows elsewhere; a tail's own place has its own points.
  // A section's place is drawn from the region's batch, which holds it.
  const rowPoints = (exp: Experience, inTail: boolean) => {
    const echo = echoes.has(exp) || (inTail && ownRowsRef.current.has(exp.id));
    return inTail && !echo
      ? { echo, locations: tailLocations[exp.id], resolved: exp.id in tailLocations }
      : { echo, locations: locationsByExperience[exp.id], resolved: locationsResolved };
  };

  const renderExperienceItem = (
    exp: Experience, rejected = false, aboveGroups = false, inTail = false, mark?: NoLongerMark,
  ) => {
    const points = rowPoints(exp, inTail);
    // A section's row of a place today's list shows elsewhere is an echo of it.
    const echo = points.echo || (mark !== undefined && ownRowsRef.current.has(exp.id));
    const { locations, resolved } = points;
    return (
    <ExperienceListItem
      key={`${exp.id}:${exp.kind_id}`}
      experience={exp}
      locations={locations}
      locationsResolved={resolved}
      isLocationVisited={isLocationVisited}
      visitedStatus={visitedStatusOf(exp.id)}
      progress={progressOf(exp.id)}
      // Hover is not passed down. It arrives at the row and at the place from
      // the store, each subscribing to its own boolean, so a mouse move does not
      // re-render this list to hand a new prop to every row it holds.
      isSelected={selectedExperienceId === exp.id && !echo}
      isMarked={selectedExperienceId === exp.id && echo}
      isAboveGroups={aboveGroups}
      locationRefs={locationRefs}
      itemRefs={echo ? echoRefs : itemRefs}
      showCheckbox={isAuthenticated}
      isLoading={isMutating}
      onHover={handleHover}
      onLeave={handleLeave}
      onClick={handleClick}
      onLocationVisitedToggle={handleLocationVisitedToggle}
      onToggleAllLocations={handleToggleAllLocations}
      onTogglePlace={handleTogglePlace}
      onLocationHover={handleLocationHover}
      isRejected={rejected}
      onCurate={exp.can_curate ? handleCurate : undefined}
      // Only the open card's row is told which part is open: every other row's
      // props stay as they were, and so does its memo.
      selectedPointId={selectedExperienceId === exp.id && !echo ? selectedPointId : null}
      pointSteps={selectedExperienceId === exp.id && !echo ? pointSteps : null}
      onOpenPoint={openPoint}
      onClosePoint={closePoint}
      onDropPoint={dropPoint}
      onCorrectPlace={exp.can_curate ? handleCorrectPlace : undefined}
      onCorrectWork={exp.can_curate ? handleCorrectWork : undefined}
      onUnreject={hasCuratorScope && rejected && regionId ? handleUnreject : undefined}
      onRemoveFromRegion={hasCuratorScope && rejected && regionId ? handleRemoveFromRegion : undefined}
      onCardOpened={handleCardOpenedHere}
      // Rejected rows render outside the virtualiser and carry no `data-index`,
      // so there is nothing for it to measure them against.
      onCardLayout={rejected ? undefined : measureRow}
      mark={mark}
    />
    );
  };

  return (
    <Box>
      {/* What stands above the windowed list, in one box whose size moves the
          list's start (`useListStart`). */}
      <Box ref={aboveListRef}>
        {/* Curator: Add experience of a new kind */}
        {hasCuratorScope && regionId && (
          <Box sx={{ p: 1, display: 'flex', justifyContent: 'flex-end' }}>
            <Button
              size="small"
              variant="outlined"
              startIcon={<AssignIcon />}
              onClick={() => setAddDialogState({ open: true, defaultTab: 0 })}
            >
              Add experience of a new kind
            </Button>
          </Box>
        )}

        {/* Panned away from everything. Said in words rather than left as blank
            space, because an empty list under a region's name reads as "this region
            is empty" — which is false, and the notice below carries the count and
            the way back (#553). */}
        {nothingInView && (
          <Box sx={{ px: 2, py: 1.5 }}>
            <Typography variant="body2" color="text.secondary">
              Nothing in this view.
            </Typography>
          </Box>
        )}

        {/* The Undo of an untick that took trips with it (#2120). */}
        <LazyVisitRemovedLine scope={regionId} />
      </Box>

      {/* The windowed list. Its height is the virtualiser's estimate of the whole
          sequence, so the scrollbar means what it always did, while only the rows
          in view — plus `overscan` — are mounted. Still a `List`, and each row is
          one `li` of it: the row's own content renders as `div`s, so a reader
          using a screen reader hears one item per row rather than a list whose
          items are nested inside anonymous boxes. */}
      <List
        ref={listRef}
        disablePadding
        sx={{ height: virtualizer.getTotalSize(), position: 'relative', width: '100%' }}
      >
        {virtualItems.map((virtualRow) => {
          const row = flatRows[virtualRow.index];
          if (!row) return null;
          return (
            <VirtualRow
              key={virtualRow.key}
              virtualizer={virtualizer}
              index={virtualRow.index}
              start={virtualRow.start - virtualizer.options.scrollMargin}
            >
              {row.kind === 'header' && renderGroupHeader(row.group)}
              {row.kind === 'tail' && <TailRow section={row.section} onToggle={tail.toggle} />}
              {row.kind === 'tail-place' && <TailPlace>{renderExperienceItem(row.exp, false, false, true)}</TailPlace>}
              {row.kind === 'gone' && <NoLongerRow section={row.section} onToggle={noLonger.toggle} />}
              {row.kind === 'gone-place' && (
                <NoLongerPlace>{renderExperienceItem(row.exp, false, false, false, row.exp.no_longer)}</NoLongerPlace>
              )}
              {(row.kind === 'experience' || row.kind === 'card')
                && renderExperienceItem(row.exp, false, row.kind === 'card')}
            </VirtualRow>
          );
        })}
      </List>

      {/* Rejected Section (curator only) */}
      {hasCuratorScope && (
        <RejectedSection
          experiences={rejectedExperiences}
          open={rejectedSectionOpen}
          onToggle={() => setRejectedSectionOpen(!rejectedSectionOpen)}
          renderRow={(exp) => renderExperienceItem(exp, true)}
        />
      )}

      {/* Curation Dialog (shared: edit, reject/unreject, take a verdict back) */}
      <LazyCurationDialog
        experience={curationTarget}
        regionId={regionId}
        curatesRegion={curatesRegion}
        onClose={closeCuration}
      />

      {/* One place of an object, opened from its row on an open card to be looked
          at and corrected — the same dialog the review page and the object screen
          open (#583). The region is named so the batch that draws the pin refetches
          and the marker moves. */}
      {correctionTarget && (
        <PointPreviewDialog
          open
          onClose={closeCorrection}
          name={locationLabel(pointOfRow(correctionTarget.location))}
          latitude={correctionTarget.location.latitude}
          longitude={correctionTarget.location.longitude}
          correction={{
            place: {
              locationId: correctionTarget.location.id,
              experienceId: correctionTarget.experience.id,
              objectName: correctionTarget.experience.name,
              name: correctionTarget.location.name,
              latitude: correctionTarget.location.latitude,
              longitude: correctionTarget.location.longitude,
              regionId,
            },
            onDone: setCorrectionNotice,
          }}
        />
      )}

      {/* One work of a museum, opened from its row on the same card. The region
          is not named for a work — a correction moves no pin — but the object is,
          so the card's contents refetch and the row reads what was just written. */}
      <WorkPreviewDialog
        work={workTarget}
        onClose={closeWorkCorrection}
        onDone={setCorrectionNotice}
      />
      <Snackbar
        open={correctionNotice !== null}
        autoHideDuration={12000}
        onClose={() => setCorrectionNotice(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
      >
        <Alert severity="info" onClose={() => setCorrectionNotice(null)} sx={{ maxWidth: 480 }}>
          {correctionNotice}
        </Alert>
      </Snackbar>

      {/* Add Experience to Region Dialog */}
      {regionId && (
        <LazyAddExperienceDialog
          open={addDialogState.open}
          onClose={closeAddDialog}
          regionId={regionId}
          regionName={selectedRegion?.name}
          defaultKindId={addDialogState.defaultKindId}
          defaultTab={addDialogState.defaultTab}
        />
      )}
      {/* Last, not first: it answers "what else was here", which is a
          question you ask after reading what is here. */}
      {viewNotice}
    </Box>
  );
}
