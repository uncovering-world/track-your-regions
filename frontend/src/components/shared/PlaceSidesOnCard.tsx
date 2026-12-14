/**
 * Which side of a place the traveller was on, on the place's own card
 * (ADR-0219 decision 5, #2892): for a visited place whose ground lies on two
 * or more regions of the world view on screen, "Which region were you in:
 * Hovedstaden or Skåne?" until a side is said, then "You were in Skåne." with
 * *Change*. Picking a side ticks its region; picking a side said unticks it,
 * with the Undo every untick offers (`useVisitedRegions`). Nothing for a place
 * in one region, a place not visited, or a world view that holds no visits.
 */

import { useVisitedRegions } from '../../hooks/useVisitedRegions';
import { usePlaceSides } from '../../hooks/usePlaceSides';
import { useVisitWritePending } from '../../hooks/useVisitedExperiences';
import { PlaceSideLine } from './PlaceSideLine';

export function PlaceSidesOnCard({ placeId, worldViewId }: {
  placeId: number;
  /** The world view on screen; undefined where it holds no visits, as the default view's divisions do. */
  worldViewId: number | undefined;
}) {
  const { placeOf, answerSides } = usePlaceSides(worldViewId);
  const { isVisited, toggleVisited } = useVisitedRegions(worldViewId);
  const pending = useVisitWritePending();
  const place = placeOf(placeId);
  if (!place) return null;
  return (
    <PlaceSideLine
      place={place}
      named={false}
      disabled={pending}
      onPick={(regionIds) => answerSides(placeId, regionIds)}
      onTakeBack={toggleVisited}
      canTakeBack={isVisited}
    />
  );
}
