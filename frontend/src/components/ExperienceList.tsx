/**
 * ExperienceList - Display experiences grouped by kind
 *
 * Features:
 * - Grouped by kind_name (e.g., "World Heritage Sites")
 * - Hover-to-highlight: bidirectional between list and markers
 * - Click opens the place over the region (`place/PlaceView.tsx`)
 * - Checkboxes for authenticated users to mark visited
 */

import { useCallback, useMemo, useState } from 'react';
import {
  outsideViewLabel, rowKey, rowEstimate,
  flattenGroups, experienceIdsInVisibleRange,
  type ExperienceGroupLike,
} from './ExperienceList/utils';
import type { ListedPlace } from '../utils/personRows';
import { useListInView } from './ExperienceList/useListInView';
import { useListStart } from './ExperienceList/useListStart';
import { groupByEveryKind, withPeople } from './ExperienceList/kindRows';
import { useFoldedGroups } from './ExperienceList/useFoldedGroups';
import { useFoldedPeople } from './ExperienceList/useFoldedPeople';
import { useWayBack } from './ExperienceList/useWayBack';
import { GroupHeader } from './ExperienceList/GroupHeader';
import { PersonHeader } from './ExperienceList/PersonHeader';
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
} from '@mui/material';
import AssignIcon from '@mui/icons-material/PlaylistAdd';
import { useQuery } from '@tanstack/react-query';
import { useExperienceContext } from '../hooks/useExperienceContext';
import { useHoverActions } from '../hooks/useHoverContext';
import { useAuth } from '../hooks/useAuth';
import { useNewBadgeImpressions } from '../hooks/useNewBadgeImpressions';
import { tailPins } from '../hooks/useRegionTail';
import { useVisitedExperiences, useVisitWritePending } from '../hooks/useVisitedExperiences';
import { useRegionLocations } from '../hooks/useRegionLocations';
import { fetchExperienceKinds, listedPinsBy, type Experience } from '../api/experiences';
import type { SectionMark } from './shared/sectionMarks';
import { usePastYear } from './shared/pastYear';
import { useNavigation } from '../hooks/useNavigation';
import { LazyAddExperienceDialog } from './shared/lazyCurationDialogs';
import { LoadingSpinner } from './shared/LoadingSpinner';
import { ExperienceListItem } from './ExperienceList/ExperienceListItem';
import { VirtualRow } from './shared/VirtualRow';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useSeenWindowIds } from '../hooks/useSeenWindowIds';
import { queryKeys } from '../api/queryKeys';
import { LazyVisitRemovedLine } from './shared/lazyVisitTrips';

interface ExperienceListProps {
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
}

/** Nothing on screen: one shared instance. */
const NONE_SEEN: number[] = [];

export function ExperienceList({ scrollContainerRef }: ExperienceListProps) {
  const {
    experiences,
    experiencesLoading,
    curatesRegion,
    noLonger,
    regionId,
    viewBounds,
    selectedExperienceId,
    setSelectedExperienceId,
    triggerFlyTo,
    setFoldedKindNames,
    kindNarrowings,
    kindTypeIndex,
    narrowKind,
    tail,
    tailPoints: tailLocations,
    tailGrounds,
    portraits,
    getExperienceById,
  } = useExperienceContext();
  // Hover is a store, not state, and this component reads none of its values:
  // they change on every mouse move, and this render builds the whole list —
  // every group header and the dialog. What a hover changes is read where it is
  // drawn: the row, the open place, the map's preview card.
  const { setHoveredFromList } = useHoverActions();
  const { isAuthenticated, isCurator, user } = useAuth();
  const { selectedRegion } = useNavigation();
  const { visitedStatusOf, progressOf, markVisited, unmarkVisited } = useVisitedExperiences();
  // Any visit write of this traveller on its way, a seen work's venue included:
  // every control that writes one waits on it (#2120).
  const isMutating = useVisitWritePending();

  // Batch-fetch all locations for all experiences in the region (single request)
  const { locationsByExperience: regionPins, groundsByExperience } = useRegionLocations(regionId);
  // An object's own pin names and pictures nothing its row does (#657): each
  // object's pins joined to its row.
  const locationsByExperience = useMemo(
    () => listedPinsBy(regionPins, getExperienceById), [regionPins, getExperienceById],
  );

  // Curator state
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
  // so a curator of Tuscany who opens Italy adds nothing to Italy.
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
  const viewLocations = useMemo(() => ({ ...tailLocations, ...locationsByExperience }), [tailLocations, locationsByExperience]);
  const viewGrounds = useMemo(() => ({ ...tailGrounds, ...groundsByExperience }), [tailGrounds, groundsByExperience]);
  const {
    listedExperiences, outsideView, isFiltered: groupsAreFiltered,
    showWholeRegion, toggleWholeRegion, totalByKind, tail: visibleTail, noLongerRows, nothingInView,
    countsInView, tailCountState, canToggleRegion, hasHiddenTail,
  } = useListInView({
    experiences: activeExperiences, tail, noLonger: noLonger.rows,
    locations: viewLocations, grounds: viewGrounds,
    viewBounds, regionId, selectedExperienceId,
  });

  // Every place under each of its kinds, sorted by the kinds' display order, the
  // rows rebuilt only when the listed places change (`kindRows.ts`).
  const kindGroups = useMemo(() => groupByEveryKind(listedExperiences), [listedExperiences]);
  // With each kind's tail, the row that ends its group (ADR-0172, #2201).
  const { groups: tailGroups, sections: tails } = useListTails({
    groups: kindGroups, tail: visibleTail, kindTypeIndex, kindNarrowings, selectedExperienceId,
    countsInView, countState: tailCountState,
  });
  // And each kind's section, the last row of its group (ADR-0217 decision 7):
  // a group of its own for a kind only a section holds.
  const allGroups = useMemo(
    () => withNoLongerGroups(tailGroups, noLongerRows),
    [tailGroups, noLongerRows],
  );
  const listYear = usePastYear();
  const gone = useMemo(() => noLongerSections(noLongerRows, noLonger.open, listYear), [noLongerRows, noLonger.open, listYear]);
  // The open place where only a section holds it: its group opens for it.
  const sectionCard = useMemo(
    () => (selectedExperienceId === null || experiences.some(exp => exp.id === selectedExperienceId)
      ? null : noLonger.find(selectedExperienceId) ?? null),
    [selectedExperienceId, experiences, noLonger],
  );
  // A kind's group narrowed to what the reader chose under its header, the pins with it (#589),
  // and Famous people's places as narrowed by the person (#3462).
  const groups = useMemo(
    () => withPeople(narrowGroups(allGroups, kindNarrowings, selectedExperienceId)),
    [allGroups, kindNarrowings, selectedExperienceId],
  );
  // Every group is open but those the reader folded, and the open place's
  // group opens for it once (`useFoldedGroups`, #2777).
  const cardGroups = useMemo(
    () => withTailCard(withTailCard(groups, tail.card), sectionCard),
    [groups, tail.card, sectionCard],
  );
  const { expandedGroups, toggleGroup } = useFoldedGroups({
    regionId, groups, cardGroups, selectedExperienceId, setFoldedKindNames,
  });
  const { openPeople, togglePerson } = useFoldedPeople({ regionId, groups, selectedExperienceId });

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
    () => flattenGroups(groups, expandedGroups, tails, gone, listYear, totalByKind, openPeople),
    [groups, expandedGroups, tails, gone, listYear, totalByKind, openPeople],
  );

  // A row's identity, not its position, which is unstable here (`rowKey`).
  const getRowKey = useCallback(
    (index: number) => (flatRows[index] ? rowKey(flatRows[index]) : index),
    [flatRows],
  );

  // Where the list starts inside the scroll container, which is not its top
  // (`useListStart`, #556).
  const { aboveRef: aboveListRef, listRef, listStart: scrollMargin } = useListStart<HTMLDivElement, HTMLUListElement>();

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

  const openedFrom = useWayBack({ openId: selectedExperienceId, rows: flatRows, virtualizer, scrollRef: scrollContainerRef });

  // Declared once, not per row. These are props of a memoised component: a
  // closure rebuilt on each render would defeat the memo entirely, and the list
  // re-renders on every hover.
  const handleHover = useCallback((exp: Experience) => setHoveredFromList(exp.id, null), [setHoveredFromList]);
  const handleLeave = useCallback(() => setHoveredFromList(null, null), [setHoveredFromList]);

  const handleClick = useCallback((exp: ListedPlace) => {
    openedFrom(exp);
    setSelectedExperienceId(exp.id);
    triggerFlyTo(exp.id);
  }, [openedFrom, setSelectedExperienceId, triggerFlyTo]);

  // The place's own tick, the one Discover writes (#2120), on a place of no
  // parts. Taking it back takes back that one row.
  const handleTogglePlace = useCallback((experienceId: number, tick: boolean) => {
    if (tick) markVisited(experienceId);
    else unmarkVisited(experienceId);
  }, [markVisited, unmarkVisited]);

  // Stable, so the dialog below — mounted for as long as this list is, whether
  // or not anyone has opened it — can hold its memo while the list re-renders on
  // every scroll of it.
  const closeAddDialog = useCallback(() => setAddDialogState({ open: false }), []);

  const virtualItems = virtualizer.getVirtualItems();
  // What the viewport intersects, which is not what is mounted: `virtualItems`
  // carries the `overscan` rows on either side, deliberately below the fold. Read
  // after `getVirtualItems()` so the range belongs to this render.
  const visibleRange = virtualizer.range;
  // Rows the reader's window has actually held, accumulated per region and
  // flushed on a timer — the whole argument lives with `useSeenWindowIds`. None
  // while a place stands over the list, which follows the map unseen under it.
  const seenExperienceIds = useSeenWindowIds(
    selectedExperienceId === null ? experienceIdsInVisibleRange(flatRows, visibleRange) : NONE_SEEN, regionId);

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
  const hiddenLabel = hasHiddenTail ? 'Show the whole region' : outsideViewLabel(outsideView);
  const viewNotice = canToggleRegion ? (
    <NoticeLink
      label={showWholeRegion ? 'Show only what is on the map' : hiddenLabel}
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
  // view filters the list, the group before the reader narrowed it while a choice
  // does, and nothing — the shown count alone — otherwise.
  const headerTotal = (kindName: string): number | null => {
    if (groupsAreFiltered) return totalByKind.get(kindName) ?? null;
    if (kindNarrowings.has(kindName)) return kindTypeIndex.get(kindName)?.size ?? null;
    return null;
  };

  const renderGroupHeader = (group: ExperienceGroupLike) => (
    <GroupHeader
      group={group}
      expanded={expandedGroups.has(group.kindName)}
      onToggle={() => toggleGroup(group.kindName)}
      regionTotal={headerTotal(group.kindName)}
      offer={kindTypeIndex.get(group.kindName)?.offer}
      onNarrow={(to) => narrowKind(group.kindName, to)}
      kindId={kindTypeIndex.get(group.kindName)?.kindId ?? null}
      canAdd={!!hasCuratorScope && !!regionId}
      onAdd={() => setAddDialogState({
        open: true,
        defaultKindId: kindNameToId.get(group.kindName),
        defaultTab: 0,
      })}
    />
  );

  /** Whether a kind's list holds people known worldwide alone, which its ticked box says. */
  const worldwideOnly = (kindName: string): boolean => kindNarrowings.get(kindName)?.worldwide === true;

  // A tail's own place has its own points, and every other row the region's.
  const renderExperienceItem = (exp: ListedPlace, rejected = false, mark?: SectionMark) => (
    <ExperienceListItem
      key={`${exp.id}:${exp.kind_id}`}
      experience={exp}
      locations={viewLocations[exp.id]}
      visitedStatus={visitedStatusOf(exp.id)}
      progress={progressOf(exp.id)}
      // Hover is not passed down. It arrives at the row from the store, each
      // subscribing to its own boolean, so a mouse move does not re-render this
      // list to hand a new prop to every row it holds.
      showCheckbox={isAuthenticated}
      isLoading={isMutating}
      onHover={handleHover}
      onLeave={handleLeave}
      onClick={handleClick}
      onTogglePlace={handleTogglePlace}
      isRejected={rejected}
      mark={mark}
      worldwideOnly={worldwideOnly(exp.kind_name)}
    />
  );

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
              {row.kind === 'person' && (
                <PersonHeader
                  person={row.person}
                  portrait={portraits[row.person.qid]}
                  expanded={openPeople.has(row.person.qid)}
                  onToggle={togglePerson}
                  worldwideOnly={worldwideOnly(row.group.kindName)}
                />
              )}
              {row.kind === 'tail' && <TailRow section={row.section} onToggle={tail.toggle} />}
              {row.kind === 'tail-place' && <TailPlace>{renderExperienceItem(row.exp)}</TailPlace>}
              {row.kind === 'gone' && <NoLongerRow section={row.section} onToggle={noLonger.toggle} lead={row.lead} />}
              {row.kind === 'gone-place' && (
                <NoLongerPlace>{renderExperienceItem(row.exp, false, row.exp.no_longer)}</NoLongerPlace>
              )}
              {row.kind === 'experience' && renderExperienceItem(row.exp)}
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
