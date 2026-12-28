import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Box, Button, List, Typography } from '@mui/material';
import { useVirtualizer } from '@tanstack/react-virtual';
import { listedPinsBy, type Experience, type ExperienceLocation, type PersonPortrait } from '../api/experiences';
import { useAuth } from '../hooks/useAuth';
import { useExperienceContext } from '../hooks/useExperienceContext';
import { useNavigation } from '../hooks/useNavigation';
import { useNewBadgeImpressions } from '../hooks/useNewBadgeImpressions';
import { useCardsOfRows } from './ExperienceList/useCardsOfRows';
import { useRegionLocations } from '../hooks/useRegionLocations';
import { tailPins } from '../hooks/useRegionTail';
import { useSeenWindowIds } from '../hooks/useSeenWindowIds';
import { useShownPlaces } from '../hooks/useShownPlaces';
import type { ListedPlace } from '../utils/personRows';
import { FoldRow } from './ExperienceList/FoldRow';
import { OsmCreditLink } from './shared/OsmCreditLink';
import { MoreParts, PartRow, PartsHead, partName } from './ExperienceList/PartRows';
import { PersonHeader } from './ExperienceList/PersonHeader';
import { ListScope } from './ExperienceList/ListScope';
import { PlaceFilters } from './ExperienceList/PlaceFilters';
import { PlaceRow, PlaceTile, type PlaceProps } from './ExperienceList/PlaceTile';
import { useFolds } from './ExperienceList/useFolds';
import { useListInView } from './ExperienceList/useListInView';
import { useReading } from './ExperienceList/useReading';
import { useUnfoldedWholes } from './ExperienceList/useUnfoldedWholes';
import { partsUnderWholes } from '../utils/partsUnderWholes';
import { listRows, placesOf, rowHeight, type ListRow } from './ExperienceList/wallRows';
import { LazyAddExperienceDialog } from './shared/lazyCurationDialogs';
import { LazyVisitDateLine, LazyVisitRemovedLine } from './shared/lazyVisitTrips';
import { ReadFailedNote } from './shared/ReadFailedNote';
import { LoadingSpinner } from './shared/LoadingSpinner';
import { VirtualRow } from './shared/VirtualRow';

/** A panel this wide or wider holds three photographs side by side. */
const THREE_ABREAST = 480;

/**
 * The region's places (ADR-0314): what to list, and one list of it, the best known first and
 * drawn by its photographs. It holds what the map shows, or the whole region once asked.
 */
export function ExperienceList() {
  const {
    experiences, experiencesLoading, retryExperiences, curatesRegion, noLonger, regionId, viewBounds, selectedExperienceId, selectedPointId, setSelectedExperienceId,
    triggerFlyTo, placeFilter, setPlaceFilter, kindNarrowings, tail, tailPoints, tailGrounds, portraits, getExperienceById, showView, regionCut, openPoint,
  } = useExperienceContext();
  const { isAuthenticated, isCurator, user } = useAuth();
  const { selectedRegion } = useNavigation();
  const { locationsByExperience, groundsByExperience, locationsSettled } = useRegionLocations(regionId);
  const { kindId } = placeFilter;
  const isNamed = placeFilter.name.trim() !== '';
  const scrollRef = useRef<HTMLDivElement>(null);
  const { isReading, stop, scroll, on } = useReading(scrollRef);

  const active = useMemo(() => experiences.filter(place => !place.is_rejected), [experiences]);
  const rejected = useMemo(() => experiences.filter(place => place.is_rejected), [experiences]);

  const locations = useMemo(
    () => ({ ...tailPoints, ...listedPinsBy(locationsByExperience, getExperienceById) }), [tailPoints, locationsByExperience, getExperienceById],
  );
  const chosen = useShownPlaces(active);
  // A part is read under its whole where both were chosen (#3268), unless the points did not load: the whole then has nothing to unfold.
  const shown = useMemo(() => {
    const under = partsUnderWholes(chosen, kindId);
    const isUnfoldable = (part: Experience) => !locationsSettled
      || !!part.part_of?.some(whole => locationsByExperience[whole]?.some(pin => pin.id === part.id));
    return under.size === 0 ? chosen : chosen.filter(place => !under.has(place.id) || !isUnfoldable(place));
  }, [chosen, kindId, locationsByExperience, locationsSettled]);
  // A whole folded into a tail or among the places no longer there unfolds too.
  const listedAnywhere = useMemo(() => [...shown, ...[...tail.places.values()].flat(), ...noLonger.rows], [shown, tail.places, noLonger.rows]);
  const { wholes, partIdsOf, unfold, showAll } = useUnfoldedWholes(listedAnywhere, locations);
  const grounds = useMemo(() => ({ ...tailGrounds, ...groundsByExperience }), [tailGrounds, groundsByExperience]);
  const hasBeenSeen = useHasBeenSeen(regionId, selectedExperienceId === null);
  const inView = useListInView({
    experiences: shown, tail, noLonger: noLonger.rows, locations, grounds, viewBounds, regionId, selectedExperienceId, isNamed,
    // An open place lies over the list, which is kept for whoever comes back to it, if they have seen it.
    isReading: isReading || (selectedExperienceId !== null && hasBeenSeen),
  });
  const curates = !!isCurator && curatesRegion && regionId !== null;
  const folds = useFolds({
    tail: inView.tail, tailCountState: inView.tailCountState, gone: inView.noLongerRows, rejected: curates ? rejected : NO_PLACES,
  });

  const width = useWidth(scrollRef, experiencesLoading);
  const [foldedPeople, setFoldedPeople] = useState<ReadonlySet<string>>(new Set());
  const togglePerson = useCallback((qid: string) => setFoldedPeople((folded) => {
    const next = new Set(folded);
    if (!next.delete(qid)) next.add(qid);
    return next;
  }), []);
  const columns = width !== null && width >= THREE_ABREAST ? 3 : 2;
  const isDrawn = hasBeenSeen && width !== null;
  const rows = useMemo(
    () => (isDrawn ? listRows({ places: inView.listedExperiences, kindId, columns, folds, foldedPeople, wholes }) : []),
    [isDrawn, inView.listedExperiences, kindId, columns, folds, foldedPeople, wholes],
  );

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: index => rowHeight(rows[index], width ?? 0),
    getItemKey: index => rows[index]?.key ?? index,
    overscan: 3,
  });
  const { waiting, catchUp } = inView;
  const startOver = useCallback(() => {
    stop();
    catchUp();
    scrollRef.current?.scrollTo({ top: 0 });
  }, [stop, catchUp]);
  // Another kind is another list, read from its top.
  useEffect(() => { startOver(); }, [kindId, regionId, startOver]);
  const partOpener = useRef<PartOpener | null>(null);
  useFocusBack(scrollRef, selectedExperienceId, selectedPointId, partOpener);

  // What the reader has had on screen, which is when a place stops being new to them.
  // The rows are asked for before the range is read: asking is what moves the range to these rows.
  const drawn = virtualizer.getVirtualItems();
  const { range } = virtualizer;
  const onScreen = range ? rows.slice(range.startIndex, range.endIndex + 1).flatMap(placesOf).map(place => place.id) : [];
  useCardsOfRows(rows, range);
  // An open place lies over the list, so nothing in it is read while one is.
  const seenIds = useSeenWindowIds(selectedExperienceId === null ? onScreen : [], regionId);
  const impressions = useMemo(
    () => [...active, ...tailPins(active, tail.places)].filter(place => seenIds.has(place.id)), [active, tail.places, seenIds],
  );
  useNewBadgeImpressions(impressions, isAuthenticated, user?.id);

  // The last tick given here, whose date the line under the list asks for.
  const [ticked, setTicked] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const open = useCallback((place: ListedPlace) => {
    partOpener.current = null;
    setSelectedExperienceId(place.id);
    triggerFlyTo(place.id);
  }, [setSelectedExperienceId, triggerFlyTo]);
  const openPart = useCallback((whole: ListedPlace, part: ExperienceLocation) => {
    partOpener.current = { whole: whole.id, part: part.id };
    // A part the region lists by itself has the whole page of a place, as its dot opens.
    if (getExperienceById(part.id)) { setSelectedExperienceId(part.id); triggerFlyTo(part.id); return; }
    openPoint(whole.id, part.id, partName(part));
    triggerFlyTo(whole.id, part.id);
  }, [getExperienceById, openPoint, setSelectedExperienceId, triggerFlyTo]);
  const placeProps = {
    ownName: kindId === null,
    worldwideSaid: [...kindNarrowings.values()].some(by => by.worldwide),
    onOpen: open,
    onTicked: setTicked,
    onUnfold: unfold,
  };

  if (experiencesLoading) return <LoadingSpinner size={24} />;
  if (retryExperiences) {
    return <ReadFailedNote onRetry={retryExperiences} sx={{ mx: { xs: 2, sm: 3 }, my: 2 }}>The places did not load, so none are listed or on the map.</ReadFailedNote>;
  }

  return (
    <>
      <PlaceFilters onAdd={curates ? () => setAdding(true) : undefined}>
        <ListScope
          listed={inView.listedExperiences.length} total={shown.length} points={inView.points} isCut={regionCut} followsMap={inView.followsMap} hidesFolded={inView.hidesFolded}
          onToggle={isNamed ? undefined : inView.toggleFollowsMap}
          waiting={waiting && {
            onMap: waiting.onMap,
            isAway: onScreen.length > 0 && onScreen.every(id => waiting.offMap.has(id)),
            // The button pressed is gone with the wait, so the keyboard goes to the list.
            onCatchUp: () => { startOver(); scrollRef.current?.focus({ preventScroll: true }); },
            onGoBack: waiting.listedView ? () => { showView(waiting.listedView); scrollRef.current?.focus({ preventScroll: true }); } : undefined,
          }}
        />
      </PlaceFilters>
      {/* Positioned, since the rows are placed against it. */}
      <Box ref={scrollRef} tabIndex={-1} onScroll={() => { if (scroll()) catchUp(); }} {...on} sx={{ flex: 1, minHeight: 0, overflowY: 'auto', outline: 'none', position: 'relative', px: { xs: 2, sm: 3 }, pt: 0.5, pb: 2 }}>
        {inView.listedExperiences.length === 0 && (
          <NothingListed
            why={nothingWords(active.length, inView.followsMap)}
            onClear={active.length > 0 ? () => {
              setPlaceFilter({ kindId: null, notSeen: false, onlyNew: false, name: '' });
              if (inView.followsMap) inView.toggleFollowsMap();
            } : undefined}
          />
        )}
        <List disablePadding sx={{ height: virtualizer.getTotalSize(), position: 'relative', width: '100%' }}>
          {drawn.map(({ key, index, start }) => {
            const row = rows[index];
            return row && (
              <VirtualRow key={key} virtualizer={virtualizer} index={index} start={start}>
                <DrawnRow row={row} place={placeProps} portraits={portraits} foldedPeople={foldedPeople} onTogglePerson={togglePerson} partIdsOf={partIdsOf} unfolded={wholes.open} onOpenPart={openPart} onShowAll={showAll} />
              </VirtualRow>
            );
          })}
        </List>
      </Box>
      <Box sx={{ flexShrink: 0, px: { xs: 2, sm: 3 }, bgcolor: 'background.shade50' }}>
        {/* The open place's own page asks for its date. */}
        {ticked !== null && selectedExperienceId === null && <LazyVisitDateLine at={ticked} />}
        {/* The Undo of an untick that took trips with it (#2120). */}
        <LazyVisitRemovedLine scope={regionId} />
      </Box>
      {curates && (
        <LazyAddExperienceDialog
          open={adding}
          onClose={() => setAdding(false)}
          regionId={regionId}
          regionName={selectedRegion?.name}
          defaultKindId={kindId ?? undefined}
          defaultTab={0}
        />
      )}
    </>
  );
}

const NO_PLACES: never[] = [];

function DrawnRow({ row, place, portraits, foldedPeople, onTogglePerson, partIdsOf, unfolded, onOpenPart, onShowAll }: {
  row: ListRow;
  place: Omit<PlaceProps, 'place' | 'partIds' | 'isUnfolded'>;
  portraits: Readonly<Record<string, PersonPortrait>>;
  foldedPeople: ReadonlySet<string>;
  onTogglePerson: (qid: string) => void;
  partIdsOf: (id: number) => ReadonlySet<number> | undefined;
  unfolded: ReadonlySet<number>;
  onOpenPart: (whole: ListedPlace, part: ExperienceLocation) => void;
  onShowAll: (id: number) => void;
}) {
  const partsProps = ({ id }: ListedPlace) => ({ partIds: partIdsOf(id), isUnfolded: unfolded.has(id) });
  switch (row.kind) {
    case 'tiles': return (
      <Box sx={{ display: 'grid', gridTemplateColumns: `repeat(${row.columns}, minmax(0, 1fr))`, columnGap: 1.75, pt: 0.5, pb: 2.25 }}>
        {row.places.map(shown => <PlaceTile key={shown.id} place={shown} large={row.columns === 2} {...place} {...partsProps(shown)} />)}
      </Box>
    );
    case 'place': return <PlaceRow place={row.place} {...place} {...partsProps(row.place)} />;
    case 'parts': return <PartsHead whole={row.whole} here={row.here} />;
    case 'part': return <PartRow whole={row.whole} part={row.part} onOpen={onOpenPart} onTicked={place.onTicked} />;
    case 'more-parts': return <MoreParts whole={row.whole} here={row.here} all={row.all} onToggle={onShowAll} />;
    case 'heading': return <Typography variant="subtitle1" component="h3" sx={{ fontWeight: 700, pt: 1.5, pb: 0.5 }}>{row.text}</Typography>;
    case 'person': return (
      <PersonHeader
        person={row.person}
        portrait={portraits[row.person.qid]}
        expanded={!foldedPeople.has(row.person.qid)}
        onToggle={onTogglePerson}
        worldwideOnly={place.worldwideSaid}
      />
    );
    case 'map-credit': return <Typography variant="caption" component="div" color="text.secondary" sx={{ py: 0.5 }}><OsmCreditLink /></Typography>;
    case 'fold': return <FoldRow fold={row.fold} />;
  }
}

function nothingWords(inRegion: number, followsMap: boolean): string {
  if (inRegion === 0) return 'No places are listed here yet.';
  return followsMap ? 'Nothing you chose is on this part of the map.' : 'No place here is what you chose.';
}

function NothingListed({ why, onClear }: { why: string; onClear?: () => void }) {
  return (
    <Box sx={{ py: 2 }}>
      <Typography color="text.secondary">{why}</Typography>
      {onClear && <Button variant="outlined" onClick={onClear} sx={{ mt: 1.5 }}>Show every place</Button>}
    </Box>
  );
}

/**
 * Whether the list of a region has been in sight. A link to a place opens it over a list nobody has
 * looked at, whose rows would be put in order and whose photographs would load for nothing.
 */
function useHasBeenSeen(regionId: number | null, isInSight: boolean): boolean {
  const [seenIn, setSeenIn] = useState<number | null>(null);
  if (isInSight && seenIn !== regionId) setSeenIn(regionId);
  return isInSight || seenIn === regionId;
}

/**
 * The width of what an element holds, its padding left out, followed as the panel is resized. Null
 * until it is measured: a row drawn before that loads photographs of another size.
 */
function useWidth(ref: React.RefObject<HTMLElement | null>, waits: boolean): number | null {
  const [width, setWidth] = useState<number | null>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    const { paddingLeft, paddingRight } = getComputedStyle(element);
    setWidth(Math.round(element.clientWidth - (parseFloat(paddingLeft) || 0) - (parseFloat(paddingRight) || 0)));
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, waits]);
  return width;
}

/** The row a part was opened from: two wholes can each list it. */
interface PartOpener { whole: number; part: number }

/** Puts the keyboard back on the place whose page was closed, or on the row of the part, where it is unfolded. */
function useFocusBack(
  scrollRef: React.RefObject<HTMLElement | null>, openId: number | null, partId: number | null, opener: React.RefObject<PartOpener | null>,
) {
  const wasOpen = useRef(openId);
  const wasPart = useRef(partId);
  useEffect(() => {
    if (openId === null && wasOpen.current !== null) {
      const list = scrollRef.current;
      const find = (of: 'place' | 'part', id: number | null) => list?.querySelector<HTMLElement>(`[data-${of}="${id}"]`);
      const from = opener.current;
      const isFrom = from !== null && from.part === (wasPart.current ?? wasOpen.current);
      const back = (isFrom ? list?.querySelector<HTMLElement>(`[data-part="${from.part}"][data-whole="${from.whole}"]`) : null)
        ?? find('part', wasPart.current) ?? find('place', wasOpen.current) ?? find('part', wasOpen.current);
      if (back) back.focus({ preventScroll: true });
      // Not taken from where the reader has put it since, as in the search that opened another region.
      else if (document.activeElement === document.body) list?.focus({ preventScroll: true });
    }
    wasOpen.current = openId;
    wasPart.current = partId;
  }, [openId, partId, scrollRef, opener]);
}
