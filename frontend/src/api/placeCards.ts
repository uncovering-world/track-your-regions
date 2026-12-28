/**
 * The cards of a list's rows, read a portion at a time (#3718).
 *
 * A row asks for its own card, and a list comes to several rows at once, so what is asked for within
 * a moment goes out as one request.
 */

import { PLACE_CARDS_MAX } from '@tyr/shared/catalogue';
import { fetchPlaceCards, type PlaceCard } from './experiences';
import { queryKeys } from './queryKeys';

/** How long the first of a portion waits for the rest of it. */
const GATHER_MS = 15;

interface Waiting { resolve: (card: PlaceCard | null) => void; reject: (error: unknown) => void }

let gathered = new Map<number, Waiting[]>();

async function answer(portion: [number, Waiting[]][]): Promise<void> {
  try {
    const cards = new Map((await fetchPlaceCards(portion.map(([id]) => id))).map(card => [card.id, card]));
    for (const [id, waiting] of portion) waiting.forEach(({ resolve }) => resolve(cards.get(id) ?? null));
  } catch (error) {
    for (const [, waiting] of portion) waiting.forEach(({ reject }) => reject(error));
  }
}

function sendGathered(): void {
  const asked = [...gathered];
  gathered = new Map();
  for (let from = 0; from < asked.length; from += PLACE_CARDS_MAX) void answer(asked.slice(from, from + PLACE_CARDS_MAX));
}

/** The place's card, null where a reader is not offered the place any more. */
function readPlaceCard(id: number): Promise<PlaceCard | null> {
  return new Promise((resolve, reject) => {
    if (gathered.size === 0) setTimeout(sendGathered, GATHER_MS);
    gathered.set(id, [...(gathered.get(id) ?? []), { resolve, reject }]);
  });
}

/** A plain object: `queryOptions` would only add a type here, and importing it moves the shell's shared code into the map's chunk. */
export const placeCardQuery = (id: number) => ({
  queryKey: queryKeys.experiences.card(id),
  queryFn: () => readPlaceCard(id),
  staleTime: 300_000,
});
