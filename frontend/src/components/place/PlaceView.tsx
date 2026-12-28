import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { Box, Button, Skeleton } from '@mui/material';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { REGION_REFUSAL_REASON_CODES } from '@tyr/shared/curationLog';
import { removeExperienceFromRegion, unrejectExperience } from '../../api/curation';
import type { Experience, ExperienceTreasure } from '../../api/experiences';
import { useAuth } from '../../hooks/useAuth';
import { useExperienceContext } from '../../hooks/useExperienceContext';
import { subscribeToHoverTarget, useHoverActions } from '../../hooks/useHoverContext';
import { useNavigation } from '../../hooks/useNavigation';
import { usePlaceCard } from '../../hooks/usePlaceCard';
import { usePinVisits, useVisitedExperiences, useVisitWritePending } from '../../hooks/useVisitedExperiences';
import { invalidateExperiences } from '../../utils/queryInvalidation';
import { scrollToCenter } from '../../utils/scrollUtils';
import type { LocationRowData } from '../ExperienceList/LocationRow';
import { LazyVisitRemovedLine } from '../shared/lazyVisitTrips';
import { PointCard } from '../shared/PointCard';
import type { Reasoned } from '../shared/reasonList';
import type { SectionMark } from '../shared/sectionMarks';
import { PlacePage } from './PlacePage';
import { usePartsOf } from './usePartsOf';
import { usePlaceDialogs } from './usePlaceDialogs';

/** What ended, where the place is held by its kind's section alone. */
const markOf = (place: Experience): SectionMark | undefined => ('no_longer' in place ? place.no_longer as SectionMark : undefined);

/**
 * The open place over the region it was opened from (ADR-0314). The region stays under it as it
 * was left, so the way back lands on the same tile of the same list.
 */
export function PlaceView() {
  const { regionId, selectedExperienceId, setSelectedExperienceId, selectedPointId, getExperienceById } = useExperienceContext();
  const { selectedRegion } = useNavigation();
  const scrollRef = useRef<HTMLDivElement>(null);
  const place = selectedExperienceId === null ? undefined : getExperienceById(selectedExperienceId);

  // Another place, or one part of it, is read from its top.
  useEffect(() => { scrollRef.current?.scrollTo({ top: 0 }); }, [selectedExperienceId, selectedPointId]);

  return (
    <Box
      data-experience-panel=""
      sx={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', bgcolor: 'background.paper' }}
    >
      <Box sx={{ px: { xs: 1, sm: 2 }, py: 0.5, flexShrink: 0 }}>
        <Button color="inherit" startIcon={<ChevronLeftIcon />} onClick={() => setSelectedExperienceId(null)} sx={{ color: 'text.secondary' }}>
          {selectedRegion?.name ?? 'Back'}
        </Button>
      </Box>
      {/* The Undo of an untick that took trips with it (#2120): the list's own is hidden under the place. */}
      <LazyVisitRemovedLine scope={regionId} />
      <Box ref={scrollRef} sx={{ flex: 1, minHeight: 0, overflowY: 'auto', position: 'relative' }}>
        {place ? <OpenPlace key={place.id} place={place} scrollRef={scrollRef} /> : <PlaceOnItsWay />}
      </Box>
    </Box>
  );
}

function PlaceOnItsWay() {
  return (
    <Box aria-busy sx={{ px: { xs: 2, sm: 3 } }}>
      <Skeleton width="70%" height={48} />
      <Skeleton width="40%" />
    </Box>
  );
}

function OpenPlace({ place: listed, scrollRef }: { place: Experience; scrollRef: RefObject<HTMLDivElement | null> }) {
  const { place, waits } = usePlaceCard(listed);
  const {
    regionId, curatesRegion, selectedPointId, openPoint, closePoint, dropPoint,
  } = useExperienceContext();
  const { setHoveredFromList } = useHoverActions();
  const { isAuthenticated, isCurator } = useAuth();
  const { selectedWorldView, isCustomWorldView } = useNavigation();
  const { markVisited, unmarkVisited } = useVisitedExperiences();
  const visitWritePending = useVisitWritePending();
  // A row of a place's parts is a pin, and its box a tick on the pin's place.
  const { tickPin, untickPin, markAllPlaces, unmarkAllPlaces, isPinTicked } = usePinVisits();
  const { curate, correctPart, correctWork, dialogs } = usePlaceDialogs();
  const partRefs = useRef<Map<number, HTMLElement>>(new Map());
  usePartUnderPointer(partRefs, scrollRef);

  const { locations, locationsResolved, pointSteps, stepsPending } = usePartsOf(place);

  const queryClient = useQueryClient();
  const refreshList = { onSuccess: () => { invalidateExperiences(queryClient, { regionId }); } };
  const unreject = useMutation({ mutationFn: () => unrejectExperience(place.id, regionId!), ...refreshList });
  const removeFromRegion = useMutation({
    mutationFn: (why: Reasoned<typeof REGION_REFUSAL_REASON_CODES>) => removeExperienceFromRegion(place.id, regionId!, why),
    ...refreshList,
  });

  const togglePart = useCallback(
    (partId: number, isVisited: boolean) => (isVisited ? untickPin(partId) : tickPin(partId)), [tickPin, untickPin],
  );
  const toggleAllParts = useCallback((experienceId: number, visited: boolean) => {
    const inRegion = { experienceId, regionId: regionId ?? undefined };
    if (visited) markAllPlaces(inRegion);
    else unmarkAllPlaces(inRegion);
  }, [markAllPlaces, unmarkAllPlaces, regionId]);
  const togglePlace = useCallback(
    (experienceId: number, tick: boolean) => (tick ? markVisited(experienceId) : unmarkVisited(experienceId)), [markVisited, unmarkVisited],
  );
  const hoverPart = useCallback(
    (partId: number | null) => setHoveredFromList(partId === null ? null : place.id, partId), [setHoveredFromList, place.id],
  );
  const openPart = useCallback((partId: number, name: string) => openPoint(place.id, partId, name), [openPoint, place.id]);
  // Stable, since they reach every memoised row of the page's lists.
  const handleCorrectPart = useCallback((part: LocationRowData) => correctPart(place, part), [correctPart, place]);
  const handleCorrectWork = useCallback((work: ExperienceTreasure) => correctWork(place, work), [correctWork, place]);

  const sidesIn = isCustomWorldView ? selectedWorldView?.id : undefined;
  const isRejected = place.is_rejected === true;
  const answersRejection = isRejected && !!isCurator && curatesRegion && regionId !== null;

  return (
    <>
      {selectedPointId !== null ? (
        <PointCard
          object={place}
          pointId={selectedPointId}
          onBack={closePoint}
          onOpenPoint={openPart}
          onPointGone={dropPoint}
          steps={pointSteps}
          stepsPending={stepsPending}
          takesFocus
          visited={isAuthenticated ? {
            isVisited: isPinTicked(selectedPointId),
            onToggle: () => togglePart(selectedPointId, isPinTicked(selectedPointId)),
            disabled: visitWritePending,
          } : null}
          sidesIn={sidesIn}
        />
      ) : (
        <PlacePage
          experience={place}
          cardWaits={waits}
          mark={markOf(place)}
          locations={locations}
          locationsResolved={locationsResolved}
          isLocationVisited={isPinTicked}
          locationRefs={partRefs}
          showCheckbox={isAuthenticated}
          sidesIn={sidesIn}
          regionId={regionId}
          onTogglePlace={togglePlace}
          onToggleAllLocations={toggleAllParts}
          visitWritePending={visitWritePending}
          onLocationVisitedToggle={togglePart}
          onLocationHover={hoverPart}
          onOpenPlace={openPart}
          onCurate={place.can_curate ? () => curate(place) : undefined}
          onCorrectPlace={place.can_curate ? handleCorrectPart : undefined}
          onCorrectWork={place.can_curate ? handleCorrectWork : undefined}
          isRejected={isRejected}
          onUnreject={answersRejection ? () => unreject.mutate() : undefined}
          onRemoveFromRegion={answersRejection ? why => removeFromRegion.mutate(why) : undefined}
        />
      )}
      {dialogs}
    </>
  );
}

/**
 * Brings the row of a part whose pin is under the pointer into view. A row past the list's cap is
 * drawn by the same hover (`CardLocationList`), so it is looked for a frame later.
 */
function usePartUnderPointer(rows: RefObject<Map<number, HTMLElement>>, scrollRef: RefObject<HTMLDivElement | null>) {
  const { store } = useHoverActions();
  useEffect(() => {
    let frame = 0;
    const unsubscribe = subscribeToHoverTarget(store, ({ hoveredLocationId, hoverSource }) => {
      cancelAnimationFrame(frame);
      if (hoveredLocationId === null || hoverSource !== 'marker') return;
      frame = requestAnimationFrame(() => {
        const row = rows.current.get(hoveredLocationId);
        if (row && scrollRef.current) scrollToCenter(scrollRef.current, row);
      });
    });
    return () => { unsubscribe(); cancelAnimationFrame(frame); };
  }, [store, rows, scrollRef]);
}
