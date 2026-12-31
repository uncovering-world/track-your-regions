import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { REGION_REFUSAL_REASON_CODES } from '@tyr/shared/curationLog';
import type { Experience, ExperienceTreasure } from '../../api/experiences';
import { useAuth } from '../../hooks/useAuth';
import { useExperienceContext } from '../../hooks/useExperienceContext';
import { subscribeToHoverTarget, useHoverActions } from '../../hooks/useHoverContext';
import { useNavigation } from '../../hooks/useNavigation';
import { usePlaceCard } from '../../hooks/usePlaceCard';
import { usePinVisits, useVisitedExperiences, useVisitWritePending } from '../../hooks/useVisitedExperiences';
import { invalidateExperiences, invalidateVisitedStatus } from '../../utils/queryInvalidation';
import { scrollToCenter } from '../../utils/scrollUtils';
import { CuratePlaceButton } from '../curation/CuratePlaceButton';
import type { LocationRowData } from '../ExperienceList/LocationRow';
import { LazyAddCastMuseumButton } from '../curation/LazyAddCastMuseumButton';
import type { Reasoned } from '../shared/reasonList';
import type { SectionMark } from '../shared/sectionMarks';
import { PartCard } from './partsCode';
import { PlacePage } from './PlacePage';
import { useGoToMovedPlace } from './useGoToMovedPlace';
import { usePartsOf } from './usePartsOf';
import { usePlaceDialogs } from './usePlaceDialogs';

/** Fetched at the press: every traveller loads this page, and only a curator makes these calls. */
const curatorsCalls = () => import('../../api/curation');

/** What ended, where the place is held by its kind's section alone. */
const markOf = (place: Experience): SectionMark | undefined => ('no_longer' in place ? place.no_longer as SectionMark : undefined);

/** A curator's way into a part from its card; nothing for everybody else. */
function partCurator(place: Experience, partId: number, { onClosed, onMoved }: { onClosed: () => void; onMoved: () => void }, casts: { worldViewId: number | undefined; onAdded: () => void }) {
  if (!place.can_curate) return undefined;
  return function CuratePart(label: string) {
    return (
      <>
        <CuratePlaceButton key={partId} placeId={partId} name={label} onClosed={onClosed} onMoved={onMoved} />
        {place.cast_group && casts.worldViewId !== undefined && (
          <LazyAddCastMuseumButton key={`museum-${partId}`} castId={partId} name={label} worldViewId={casts.worldViewId} onAdded={casts.onAdded} />
        )}
      </>
    );
  };
}

/** What an open place shows: its page, or the card of one part of it, and the dialogs a curator opens from either. */
export function OpenPlace({ place: listed, scrollRef }: { place: Experience; scrollRef: RefObject<HTMLDivElement | null> }) {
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
  const goToMoved = useGoToMovedPlace();
  const partRefs = useRef<Map<number, HTMLElement>>(new Map());
  usePartUnderPointer(partRefs, scrollRef);

  const { locations, locationsResolved, pointSteps, stepsPending } = usePartsOf(place);

  const queryClient = useQueryClient();
  const refreshList = { onSuccess: () => { invalidateExperiences(queryClient, { regionId }); } };
  const unreject = useMutation({ mutationFn: async () => (await curatorsCalls()).unrejectExperience(place.id, regionId!), ...refreshList });
  const removeFromRegion = useMutation({
    mutationFn: async (why: Reasoned<typeof REGION_REFUSAL_REASON_CODES>) => (await curatorsCalls()).removeExperienceFromRegion(place.id, regionId!, why),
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

  const refreshPlace = () => { invalidateExperiences(queryClient, { regionId, experienceId: place.id }); };
  const sidesIn = isCustomWorldView ? selectedWorldView?.id : undefined;
  const isRejected = place.is_rejected === true;
  const answersRejection = isRejected && !!isCurator && curatesRegion && regionId !== null;

  return (
    <>
      {selectedPointId !== null ? (
        <PartCard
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
          curate={partCurator(place, selectedPointId, { onClosed: refreshPlace, onMoved: () => goToMoved(place.id, selectedPointId) }, {
            worldViewId: selectedWorldView?.id, // The curator's own visit on the cast is on the museum's work now.
            onAdded: () => { dropPoint(selectedPointId); refreshPlace(); invalidateVisitedStatus(queryClient); },
          })}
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
