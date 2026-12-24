/**
 * The pins of the tail's places whose cards the reader opened (#2201).
 *
 * The region's batch of pins (`useRegionLocations`) answers for the places
 * the list shows, and a crowded-out place is not one (ADR-0172). A tail row
 * still needs its pins: they are what its visited box and its card's places
 * are read over, and what the map draws a place made of parts by, since such a
 * place has no pin of its own (#2122). Map mode's experience provider holds
 * them, so the list and the map read one answer.
 *
 * A tail place standing on its own outline or line (#2652) is drawn as it too:
 * the same read carries its ground, which the batch's `groundsByExperience`
 * holds for the places the list shows.
 *
 * The open card's pins are read on their own, from the place's own read with
 * `in_region` asked of the region, once its card opens — one request where the
 * card already makes two, never one per row, since every one of them is under
 * the limiter the list's own reads share. A card opened once keeps its pins
 * for as long as the cache does, so its row keeps its box after it folds and
 * the map keeps them; a row never opened has no pins in hand, and its
 * box waits, as every row's does until the batch settles.
 */

import { useMemo, useState } from 'react';
import { useQueries, type QueryObserverResult } from '@tanstack/react-query';
import {
  fetchExperienceLocations, type ExperienceLocationsResponse, type DrawnGround, type ExperienceLocation,
} from '../api/experiences';
import { queryKeys } from '../api/queryKeys';

const NO_IDS: readonly number[] = [];

/** Stable, so `useQueries` hands back the same array while no answer changes. */
const answersOf = (results: Array<QueryObserverResult<ExperienceLocationsResponse>>) =>
  results.map(r => ({ answer: r.data, isPending: r.isPending }));

/**
 * The pins a reader is shown, as the region batch carries them: no unread one,
 * and nothing only a card reads, which the card takes from this same answer
 * (`cardPlacesQuery`, #657).
 */
export function asRegionPins(answer: ExperienceLocationsResponse): ExperienceLocation[] {
  return answer.locations
    .filter(loc => !loc.unread)
    .map(loc => ({
      id: loc.id,
      experience_id: loc.experience_id,
      name: loc.name,
      external_ref: loc.external_ref,
      longitude: loc.longitude,
      latitude: loc.latitude,
      approximate: loc.approximate,
      in_region: loc.in_region,
      ...(loc.own_pin ? { own_pin: true as const } : {}),
      image_url: loc.image_url,
      image_credit: loc.image_credit,
    }));
}

/** What the opened tail cards hold, by place id: their pins, and the ground of one standing on its own. */
export interface TailLocations {
  points: Readonly<Record<number, ExperienceLocation[]>>;
  grounds: Readonly<Record<number, DrawnGround>>;
  /** The open card's read has answered or failed, so nothing more of where it stands is coming; true with none open. */
  isCardSettled: boolean;
}

/** By place id, the pins of every tail card opened in this region; `cardId` is the one open now, or null. */
export function useTailLocations(
  regionId: number | null,
  cardId: number | null,
): TailLocations {
  const [opened, setOpened] = useState<{ regionId: number | null; ids: readonly number[] }>({ regionId, ids: [] });
  const ids = opened.regionId === regionId ? opened.ids : NO_IDS;
  // During render, as the list resets its groups: the card's pins are asked
  // for in the render that opens it.
  if (cardId !== null && !ids.includes(cardId)) setOpened({ regionId, ids: [...ids, cardId] });

  const answers = useQueries({
    queries: ids.map(id => ({
      queryKey: queryKeys.experience.locationsIn(id, regionId),
      queryFn: () => fetchExperienceLocations(id, regionId ?? undefined),
      enabled: regionId !== null,
      staleTime: 300_000,
    })),
    combine: answersOf,
  });

  return useMemo(() => {
    const points: Record<number, ExperienceLocation[]> = {};
    const grounds: Record<number, DrawnGround> = {};
    for (const { answer } of answers) {
      if (!answer) continue;
      points[answer.experienceId] = asRegionPins(answer);
      if (answer.ground) grounds[answer.experienceId] = answer.ground;
      // A serial site's parts, each on its own ground (ADR-0242).
      for (const [placeId, part] of Object.entries(answer.partGrounds ?? {})) grounds[Number(placeId)] = part;
    }
    const card = answers[ids.indexOf(cardId ?? -1)];
    return { points, grounds, isCardSettled: cardId === null || card?.isPending === false };
  }, [answers, ids, cardId]);
}
