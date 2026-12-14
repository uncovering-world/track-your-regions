/**
 * The reader's places whose ground lies on two or more regions of a world
 * view, and the answer to which side they were on (ADR-0219 decision 5,
 * #2892): the Øresund Bridge lies in Hovedstaden and Skåne, and paints
 * neither until the traveller says.
 *
 * The answer is a region tick of its own on the side named, so a side is said
 * by any tick that holds it and two sides are two ticks, which *Both* writes
 * in one step for a traveller who drove across (#3041). The question goes
 * once one is said, and a side is taken back by unticking its region, as any
 * region tick is (`useVisitedRegions`). An answer offers no date: the place's
 * own trips say when.
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { answerPlaceSide, fetchPlaceSides, type PlaceSidesItem } from '../api/visited';
import { queryKeys } from '../api/queryKeys';
import { useAuth } from './useAuth';
import { isCurrentOrigin, writeOrigin, type WriteOrigin } from '../components/shared/visitRemovals';
import { refusedVisit } from '../components/shared/visitRefusals';

export type PlaceWithSides = PlaceSidesItem;

/** Whether the reader has said a side of the place: a region tick of theirs holds one. */
export const sideSaid = (place: PlaceWithSides): boolean => place.sides.some(side => side.ticked);

export function usePlaceSides(worldViewId: number | undefined) {
  const queryClient = useQueryClient();
  const { isAuthenticated, user } = useAuth();

  const { data: places = [] } = useQuery({
    queryKey: queryKeys.visited.placeSides(user?.id, worldViewId),
    queryFn: () => fetchPlaceSides(worldViewId!),
    enabled: !!worldViewId && isAuthenticated,
    staleTime: 30000,
  });

  const answer = useMutation({
    mutationKey: queryKeys.visited.write,
    // One after another: a refusal stops the rest, and the sides written before it stand, as the repaint shows.
    // Each side is the traveller's who chose it, so the rest stop once another account signs in.
    mutationFn: async ({ placeId, regionIds, origin }: { placeId: number; regionIds: number[]; origin: WriteOrigin }) => {
      for (const regionId of regionIds) {
        if (!isCurrentOrigin(origin)) return;
        await answerPlaceSide(placeId, regionId);
      }
    },
    onMutate: ({ origin }) => origin,
    // A 404 is a visit on the place, or a region, gone meanwhile; a region it no longer lies in is a 409 with the server's sentence.
    onError: refusedVisit('side'),
    // The side's tick closes the question and paints the side, here and in
    // every view whose regions hold its ground.
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.visited.regionsAll }),
  });

  return {
    places,
    /** The places whose question waits on the row of `regionId`: no side said, and that region the smallest above all. */
    askedOn: (regionId: number) => places.filter(place => !sideSaid(place) && place.askedOn.includes(regionId)),
    /** The place `placeId`'s sides in this view, or undefined where it lies in one region or none. */
    placeOf: (placeId: number) => places.find(place => place.experienceId === placeId),
    /** Tick the sides `regionIds` of the place: one picked, or every side not yet said. */
    answerSides: (placeId: number, regionIds: number[]) =>
      answer.mutate({ placeId, regionIds, origin: writeOrigin(user?.id, user?.createdAt) }),
  };
}
