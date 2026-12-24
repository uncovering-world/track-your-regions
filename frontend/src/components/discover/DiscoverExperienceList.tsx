/**
 * Discover's experience list: the header, the name filter and the windowed rows.
 *
 * Split out of `DiscoverExperienceView` under the 800-line rule in
 * `docs/tech/development-guide.md` (#562). Since #573 it owns its window: the
 * rows are virtualised — a region can put 683 cards here, and mounting them all
 * is what made opening one freeze the tab — and with the window comes what only
 * the window knows: which rows were actually shown (the New-badge impressions)
 * and how to reach a row that has no element (the scroll a marker hover asks
 * for). Hover is not a prop: each row subscribes to its own "am I the one", so
 * a pointer move re-renders the row entered and the row left, not the list.
 */

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Box, Typography, IconButton, TextField, InputAdornment, Button, List, Chip,
} from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import SearchIcon from '@mui/icons-material/Search';
import ClearIcon from '@mui/icons-material/Clear';
import PlaylistAddIcon from '@mui/icons-material/PlaylistAdd';
import { useVirtualizer } from '@tanstack/react-virtual';
import type { WholeProgress } from '@tyr/shared/visits';
import type { Experience } from '../../api/experiences';
import type { SectionExperience, SectionKind, SectionMark } from '../shared/sectionMarks';
import { sectionsLead } from '../ExperienceList/utils';
import { PastYearControl } from '../shared/PastYearControl';
import type { ActiveView } from '../../hooks/useDiscoverExperiences';
import { subscribeToHoverTarget, useHoverActions, useHoverSelector } from '../../hooks/useHoverContext';
import { useSeenWindowIds } from '../../hooks/useSeenWindowIds';
import { useNewBadgeImpressions } from '../../hooks/useNewBadgeImpressions';
import { useAuth } from '../../hooks/useAuth';
import { CutListLine } from '../shared/CutListLine';
import { LoadingSpinner } from '../shared/LoadingSpinner';
import { EmptyState } from '../shared/EmptyState';
import { VirtualRow } from '../shared/VirtualRow';
import { NoLongerPlace, NoLongerRow, type NoLongerRowSection } from '../shared/NoLongerRow';
import { ExperienceCard } from './ExperienceCard';
import { TailPlace, TailRow } from '../ExperienceList/TailRow';
import type { TailSection } from '../ExperienceList/tailRows';
import { nameHolds } from '../../utils/placeKinds';
import { narrowed, type Narrowing, type NarrowingOffer } from '../../utils/typeChoices';
import { KnownWorldwideSwitch } from '../shared/KnownWorldwideSwitch';
import { typeLabelFor } from '../../utils/experienceTypes';
import { LazyVisitDateLine, LazyVisitRemovedLine } from '../shared/lazyVisitTrips';

interface DiscoverExperienceRowProps {
  experience: Experience;
  isVisited: boolean;
  /** How far through the whole the traveller is (ADR-0206), absent where they have not been. */
  progress?: WholeProgress;
  isSelected: boolean;
  showCheckbox: boolean;
  /** A visit write is on its way: the checkbox waits for it (#2120). */
  visitDisabled: boolean;
  canCurate: boolean;
  // Every callback takes the experience it concerns rather than closing over
  // it: this component is memoised, and a closure rebuilt per parent render is
  // one unstable prop away from the memo doing nothing.
  onSelect: (id: number) => void;
  onHoverEnter: (id: number) => void;
  onHoverLeave: () => void;
  onVisitedToggle: (experienceId: number, visited: boolean, e: React.MouseEvent) => void;
  onCurate: (experience: Experience) => void;
  /** What ended, on a row of the kind's section (ADR-0217 decision 7). */
  mark?: SectionMark;
}

/**
 * One row, subscribed to its own "am I the hovered one" boolean — the shape
 * `hoverStore.test.tsx` pins. Memoised so the whole-list renders that remain
 * (scrolling mounts a batch of rows, selection changes two) stay the only ones.
 * Exported for `discoverListWindow.test.tsx`, which guards the memo.
 */
export const DiscoverExperienceRow = memo(function DiscoverExperienceRow({
  experience,
  isVisited,
  progress,
  isSelected,
  showCheckbox,
  visitDisabled,
  canCurate,
  onSelect,
  onHoverEnter,
  onHoverLeave,
  onVisitedToggle,
  onCurate,
  mark,
}: DiscoverExperienceRowProps) {
  const isHovered = useHoverSelector(s => s.hoveredExperienceId === experience.id);
  return (
    <>
    <ExperienceCard
      experience={experience}
      isVisited={isVisited}
      progress={progress}
      isHovered={isHovered}
      isSelected={isSelected}
      onClick={() => onSelect(experience.id)}
      onMouseEnter={() => onHoverEnter(experience.id)}
      onMouseLeave={onHoverLeave}
      onVisitedToggle={(e) => onVisitedToggle(experience.id, isVisited, e)}
      showCheckbox={showCheckbox}
      visitDisabled={visitDisabled}
      onCurate={canCurate ? () => onCurate(experience) : undefined}
      mark={mark}
    />
    {showCheckbox && <LazyVisitDateLine at={experience.id} />}
    </>
  );
});

const NO_PLACES: readonly Experience[] = [];

/** Every tail place read for one list (`key`), kept while the list is the same one. */
function useTailRead(places: readonly Experience[], key: string): readonly Experience[] {
  const [read, setRead] = useState<{ key: string; byId: ReadonlyMap<number, Experience> }>(
    { key, byId: new Map() },
  );
  const current = read.key === key ? read.byId : EMPTY_READ;
  const missing = places.some(place => !current.has(place.id));
  useEffect(() => {
    if (!missing) return;
    setRead(prev => {
      const byId = new Map(prev.key === key ? prev.byId : EMPTY_READ);
      for (const place of places) byId.set(place.id, place);
      return { key, byId };
    });
  }, [missing, places, key]);
  return useMemo(() => [...current.values()], [current]);
}

const EMPTY_READ: ReadonlyMap<number, Experience> = new Map();

/** A row of the window: a place of the list, the tail's folded row or a place in it, the section's row or a place in it. */
type ListRow =
  | { kind: 'place'; exp: Experience }
  | { kind: 'tail' }
  | { kind: 'tail-place'; exp: Experience }
  | { kind: 'gone'; section: DiscoverSection; lead: string | null }
  | { kind: 'gone-place'; exp: SectionExperience };

/** One of the kind's sections: its row, and while open its places. */
type DiscoverSection = NoLongerRowSection & { section: SectionKind; places: SectionExperience[] };

function rowKey(row: ListRow | undefined, index: number): string | number {
  if (!row) return index;
  if (row.kind === 'place') return row.exp.id;
  if (row.kind === 'tail') return row.kind;
  if (row.kind === 'gone') return `gone:${row.section.key}`;
  return row.kind === 'tail-place' ? `tail:${row.exp.id}` : `gone:${row.exp.id}`;
}

/** Whether the list says it is empty: always without a tail, and over one only where a typed name matches nothing it shows. */
function emptyBesideTail(tail: TailSection | null, search: string): boolean {
  if (!tail) return true;
  return search.trim() !== '' && !(tail.open && (tail.places?.length ?? 0) > 0);
}

interface DiscoverExperienceListProps {
  activeView: ActiveView;
  experiences: Experience[];
  /** How many places the list has: more than `experiences` where the read was cut (`CutListLine`). */
  listTotal: number;
  filteredExperiences: Experience[];
  /** The folded row of what a crowded city leaves out of this kind's list, or null where it leaves out nothing (#2224). */
  tail: TailSection | null;
  /** The open kind's tail as read, unfiltered: what the new-badge impressions are taken from. */
  tailPlaces?: readonly Experience[];
  onTailToggle: (kindId: number) => void;
  isLoading: boolean;
  /**
   * The kind's sections, the last rows of its list (ADR-0217 decision 7),
   * empty where the region holds none: each one's row, and while open its
   * places. As of a past year, what was not yet listed after what was no
   * longer (#2653).
   */
  sections: readonly DiscoverSection[];
  onNoLongerToggle: (key: string) => void;
  /** The year the list is read as of, null for today. */
  listYear: number | null;
  search: string;
  setSearch: (value: string) => void;
  /** What the list can be narrowed to and what it is: one type, people known worldwide (#589, #3361). */
  offer: NarrowingOffer;
  onNarrow: (to: Narrowing) => void;
  shortKindName: string | null;
  rejectedCount: number;
  hasCuratorScope: boolean;
  isAuthenticated: boolean;
  visitedIds: Set<number>;
  /** A whole's progress over its leaves (`useVisitedExperiences().progressOf`). */
  progressOf: (experienceId: number) => WholeProgress | undefined;
  /** A visit write of this traveller is on its way: every row's checkbox waits for it (#2120). */
  visitWritePending: boolean;
  selectedExperienceId: number | null;
  onBack: () => void;
  onSelectExperience: (id: number) => void;
  onCardMouseEnter: (id: number) => void;
  onCardMouseLeave: () => void;
  onVisitedToggle: (experienceId: number, visited: boolean, e: React.MouseEvent) => void;
  onCurate: (experience: Experience) => void;
  onAdd: () => void;
}

export function DiscoverExperienceList({
  activeView,
  experiences,
  listTotal,
  filteredExperiences,
  tail,
  tailPlaces = NO_PLACES,
  onTailToggle,
  isLoading,
  sections,
  onNoLongerToggle,
  listYear,
  search,
  setSearch,
  offer: { types, size, worldwide, total, active },
  onNarrow,
  shortKindName,
  rejectedCount,
  hasCuratorScope,
  isAuthenticated,
  visitedIds,
  progressOf,
  visitWritePending,
  selectedExperienceId,
  onBack,
  onSelectExperience,
  onCardMouseEnter,
  onCardMouseLeave,
  onVisitedToggle,
  onCurate,
  onAdd,
}: DiscoverExperienceListProps) {
  const { type: typeFilter } = active;
  const narrowedNow = typeFilter !== null || active.worldwide;
  // A name typed while only people known worldwide are listed may be of somebody the box leaves out (#3487).
  const emptyMessage = () => {
    if (!search && !narrowedNow) return 'No experiences found.';
    const leftOut = active.worldwide && narrowed(experiences, { ...active, worldwide: false }).some(exp => nameHolds(exp, search));
    return leftOut ? 'Nobody known worldwide matches. Untick the box above to see who else does.' : 'No experiences match your filter.';
  };
  const { user } = useAuth();
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  // The list's rows, then a crowded city's tail (#2224): its folded row and,
  // opened, its places. One window over all of them, since a tail read with the
  // subregions holds every crowded city's places of the kind at once — Italy's
  // places of worship would mount hundreds of cards unwindowed.
  const rows = useMemo<ListRow[]>(() => [
    ...filteredExperiences.map(exp => ({ kind: 'place' as const, exp })),
    ...(tail ? [{ kind: 'tail' as const }] : []),
    ...(tail?.places ?? []).map(exp => ({ kind: 'tail-place' as const, exp })),
    ...sections.flatMap((section, index): ListRow[] => [
      // A kind none of whose places was listed in the year read says so above its sections.
      { kind: 'gone', section, lead: index === 0 ? sectionsLead(listYear, experiences.length, sections) : null },
      ...(section.open ? section.places : []).map(exp => ({ kind: 'gone-place' as const, exp })),
    ]),
  ], [filteredExperiences, tail, sections, listYear, experiences.length]);

  // A row's identity, not its position: the name filter removes rows above,
  // and a height measured for "row 40" handed to whatever moved into slot 40
  // keeps the scrollbar wrong until each row happens to re-render.
  const getRowKey = useCallback((index: number) => rowKey(rows[index], index), [rows]);

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollContainerRef.current,
    // A card is a fixed-layout strip — 56 px thumbnail, three `noWrap` lines and
    // a fourth where the place has a subtitle, padding — so unlike map mode's
    // rows there is no open state to swallow the estimate. `measureElement`
    // still corrects each row as it mounts.
    estimateSize: (index) => (rows[index]?.kind === 'tail' || rows[index]?.kind === 'gone' ? 36 : 84),
    getItemKey: getRowKey,
    overscan: 8,
  });

  // Where each experience sits, for the scroll a marker hover asks for — the
  // row it names is usually not mounted, which is the point of windowing.
  const rowIndexById = useMemo(() => {
    const map = new Map<number, number>();
    filteredExperiences.forEach((exp, i) => map.set(exp.id, i));
    return map;
  }, [filteredExperiences]);
  // Read through a ref: the subscription below is registered once, and a hover
  // is not the moment to re-register it because the rows changed.
  const rowIndexRef = useRef(rowIndexById);
  rowIndexRef.current = rowIndexById;

  // ── Map hover → scroll the row into view ──
  //
  // Subscribed, never rendered from: a hover changes on every mouse move, and
  // this component builds every row it has. Only a hover from a *marker* moves
  // the list, and only one that names no place — a highlight-dot hover names a
  // place in the detail panel's list, and scrolling this one to the selected
  // card for it would move the list under a reader who is looking at the panel.
  // The jump replaces the smooth `scrollIntoView` the unwindowed list used:
  // TanStack documents smooth scrolling as unsupported beside dynamic
  // measurement, and a jump cannot slide rows under a resting pointer — which
  // is what the old `isAutoScrollingRef` guard existed to absorb.
  const { store } = useHoverActions();
  useEffect(() => subscribeToHoverTarget(store, ({ hoveredExperienceId, hoveredLocationId, hoverSource }) => {
    if (hoverSource !== 'marker' || hoveredExperienceId == null || hoveredLocationId != null) return;
    const index = rowIndexRef.current.get(hoveredExperienceId);
    if (index != null) virtualizer.scrollToIndex(index, { align: 'center' });
  }), [store, virtualizer]);

  // ── New-badge impressions: what the window has held, not what the response
  // holds ──
  //
  // The server keeps the *first* impression, so a row stamped while unrendered
  // spends the reader's personal week without them — before windowing this
  // reported the whole filtered set, which was honest exactly because every row
  // was mounted. Now the window is what a reader was shown, and the same
  // accumulate-and-flush the map-mode list uses answers it. The range excludes
  // `overscan`, which is mounted precisely because it is *not* in view. Search
  // does not reset the set: it only narrows a list whose rows were reported
  // when shown, and a row seen under an earlier filter stays seen.
  const virtualItems = virtualizer.getVirtualItems();
  // Read after `getVirtualItems()` so the range belongs to this render — the
  // property is only assigned inside the virtualiser's accessors, so read
  // first it is the previous render's. With the name filter that is a stale
  // `startIndex` sliced into the freshly narrowed array: ids of rows that were
  // never mounted, stamped as seen (the map-mode list states the same rule).
  const range = virtualizer.range;
  const idsInVisibleRange = !isLoading && range
    ? rows.slice(range.startIndex, range.endIndex + 1).flatMap(row => ('exp' in row ? [row.exp.id] : []))
    : [];
  const seenIds = useSeenWindowIds(
    idsInVisibleRange, `${activeView.regionId}:${activeView.kindId}`);
  // `experiences`, deliberately not the filtered rows: membership in `seenIds`
  // already means "this row rendered", and narrowing to what the filter leaves
  // *now* would drop rows the reader did see before typing.
  // The tail's places too (#2224), as read rather than as filtered, for the
  // reason above, and kept once read for this list: a tail folded before the
  // seen ids land must not take back the rows the reader saw in it.
  const tailRead = useTailRead(tailPlaces, `${activeView.regionId}:${activeView.kindId}`);
  const shownExperiences = useMemo(
    () => [...experiences, ...tailRead].filter(exp => seenIds.has(exp.id)),
    [experiences, tailRead, seenIds],
  );
  useNewBadgeImpressions(shownExperiences, isAuthenticated, user?.id);

  return (
        <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', borderTop: '1px solid', borderColor: 'divider', minHeight: 0 }}>
          {/* List header with back button */}
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 1,
              px: 1.5,
              py: 0.75,
              borderBottom: '1px solid',
              borderColor: 'divider',
              flexShrink: 0,
            }}
          >
            <IconButton size="small" onClick={onBack} aria-label="Back to the region list">
              <ArrowBackIcon fontSize="small" />
            </IconButton>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography variant="subtitle2" noWrap sx={{ fontWeight: 600, fontSize: '0.8rem' }}>
                {shortKindName} in {activeView.regionName}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {(() => {
                  if (isLoading) return 'Loading...';
                  const ofTotal = search || narrowedNow ? ` of ${experiences.length}` : '';
                  return `${filteredExperiences.length}${ofTotal} experiences`;
                })()}
                {hasCuratorScope && rejectedCount > 0 && (
                  <Typography component="span" variant="caption" color="error.main">
                    {' '}({rejectedCount} rejected)
                  </Typography>
                )}
              </Typography>
            </Box>
            {hasCuratorScope && activeView.regionId && (
              <Button
                size="small"
                variant="outlined"
                startIcon={<PlaylistAddIcon />}
                onClick={onAdd}
                sx={{ flexShrink: 0, mr: 0.5 }}
              >
                Add
              </Button>
            )}
          </Box>

          <CutListLine shown={experiences.length} total={listTotal} kindChosen />

          {/* The year the lists are read as of (#2653): today, or a past trip's. */}
          {isAuthenticated && <PastYearControl />}

          {/* The Undo of an untick that took trips with it (#2120). */}
          <LazyVisitRemovedLine scope={`${activeView.regionId}:${activeView.kindId}`} />

          {/* The switch to people known worldwide (#3361), and the kind's types, each with how many of the rows it keeps (#589). */}
          {(types.length > 0 || worldwide !== null) && (
            <Box
              role="group"
              aria-label="Narrow the list"
              sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, px: 1.5, py: 0.75, borderBottom: '1px solid', borderColor: 'divider', flexShrink: 0 }}
            >
              <KnownWorldwideSwitch count={worldwide} total={total} checked={active.worldwide} onChange={only => onNarrow({ ...active, worldwide: only })} />
              {types.length > 0 && <Chip
                size="small"
                label={`All ${size}`}
                variant={typeFilter === null ? 'filled' : 'outlined'}
                color={typeFilter === null ? 'primary' : 'default'}
                onClick={() => onNarrow({ ...active, type: null })}
                aria-pressed={typeFilter === null}
              />}
              {types.map(choice => (
                <Chip
                  key={choice.type}
                  size="small"
                  label={`${typeLabelFor(activeView.kindId, choice.type)} ${choice.count}`}
                  variant={typeFilter === choice.type ? 'filled' : 'outlined'}
                  color={typeFilter === choice.type ? 'primary' : 'default'}
                  onClick={() => onNarrow({ ...active, type: typeFilter === choice.type ? null : choice.type })}
                  aria-pressed={typeFilter === choice.type}
                />
              ))}
            </Box>
          )}

          {/* Search (only for 15+ experiences, or a list a crowded city's tail extends) */}
          {(experiences.length > 15 || tail !== null) && (
            <Box sx={{ px: 1.5, py: 0.5, borderBottom: '1px solid', borderColor: 'divider', flexShrink: 0 }}>
              <TextField
                size="small"
                placeholder="Filter by name..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                fullWidth
                slotProps={{
                  input: {
                    startAdornment: (
                      <InputAdornment position="start">
                        <SearchIcon fontSize="small" />
                      </InputAdornment>
                    ),
                    endAdornment: search ? (
                      <InputAdornment position="end">
                        <IconButton size="small" onClick={() => setSearch('')} aria-label="Clear the name filter">
                          <ClearIcon fontSize="small" />
                        </IconButton>
                      </InputAdornment>
                    ) : null,
                  },
                }}
              />
            </Box>
          )}

          {/* Scrollable experience list — windowed: only the rows the scroll
              window covers are mounted, out of a set that reaches 683. Still a
              `List`, each row one `li` of it, so a screen reader hears one item
              per row. */}
          <Box ref={scrollContainerRef} sx={{ flex: 1, overflowY: 'auto' }}>
            {isLoading && <LoadingSpinner size={24} padding="16px 0" />}
            {/* Not over a tail that may hold the places, unless a name is typed and the tail,
                folded or opened without it, shows no place it matches: its row counts the
                type, never the name. */}
            {!isLoading && filteredExperiences.length === 0 && sections.length === 0 && emptyBesideTail(tail, search) && (
              <EmptyState message={emptyMessage()} />
            )}
            {!isLoading && rows.length > 0 && (
              <List
                disablePadding
                sx={{ height: virtualizer.getTotalSize(), position: 'relative', width: '100%' }}
              >
                {virtualItems.map((virtualRow) => {
                  const row = rows[virtualRow.index];
                  if (!row) return null;
                  const exp = 'exp' in row ? row.exp : null;
                  const card = exp && (
                    <DiscoverExperienceRow
                      experience={exp}
                      isVisited={visitedIds.has(exp.id)}
                      progress={progressOf(exp.id)}
                      isSelected={selectedExperienceId === exp.id}
                      showCheckbox={isAuthenticated}
                      visitDisabled={visitWritePending}
                      canCurate={exp.can_curate === true}
                      onSelect={onSelectExperience}
                      onHoverEnter={onCardMouseEnter}
                      onHoverLeave={onCardMouseLeave}
                      onVisitedToggle={onVisitedToggle}
                      onCurate={onCurate}
                      mark={row.kind === 'gone-place' ? row.exp.no_longer : undefined}
                    />
                  );
                  return (
                    <VirtualRow
                      key={virtualRow.key}
                      virtualizer={virtualizer}
                      index={virtualRow.index}
                      start={virtualRow.start}
                    >
                      {/* The tail after the list as in Map mode, never mixed into it:
                          its folded row, then its places in Discover's own cards,
                          set apart by the row's indent. */}
                      {row.kind === 'tail' && tail && <TailRow section={tail} onToggle={onTailToggle} />}
                      {row.kind === 'tail-place' && <TailPlace>{card}</TailPlace>}
                      {/* The kind's section, at the very end of its list. */}
                      {row.kind === 'gone' && <NoLongerRow section={row.section} onToggle={onNoLongerToggle} lead={row.lead} />}
                      {row.kind === 'gone-place' && <NoLongerPlace>{card}</NoLongerPlace>}
                      {row.kind === 'place' && card}
                    </VirtualRow>
                  );
                })}
              </List>
            )}
          </Box>
        </Box>
  );
}
