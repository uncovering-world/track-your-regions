import { useEffect, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { placeCardQuery } from '../api/placeCards';
import type { Experience } from '../api/experiences';
import type { HoverPreview } from './useHoverContext';

type Row = Pick<Experience, 'id' | 'has_picture'>;

/** Whether the list left the row's line and picture to be read apart (#3718). */
export const isCardApart = (row: Pick<Experience, 'has_picture'>): boolean => row.has_picture !== undefined;

/** A row with its line, picture and credit: its own, or those read for it. While they are read, `waits`. */
export function usePlaceCard<P extends Experience>(place: P): { place: P; waits: boolean } {
  const apart = isCardApart(place);
  const { data, isPending } = useQuery({ ...placeCardQuery(place.id), enabled: apart });
  const whole = useMemo(() => (apart && data ? { ...place, ...data } : place), [apart, place, data]);
  return { place: whole, waits: apart && isPending };
}

/** What a hover card of the row reads by itself: nothing where the row holds its own card. */
export const apartOf = (row: Experience): Pick<HoverPreview, 'apart'> => (isCardApart(row) ? { apart: row } : {});

/**
 * How many places a list asks for at once, ahead of the rows it comes to. A list of 5,000 thrown from end to
 * end is 84 portions, each asked for once, under the 120 a minute the server allows (`placeCardsLimiter`).
 */
const PORTION = 60;

/**
 * Reads the cards round the rows on screen: the portion they are in, and the next once they near its
 * end, so a scroll finds them there and asks once for many rows. `ids` are the list's, in its order.
 */
export function useCardsAhead(rows: readonly Row[], first: number, last: number): void {
  const client = useQueryClient();
  const from = Math.floor(first / PORTION);
  const to = Math.floor((last + PORTION / 2) / PORTION);
  const isEmpty = last < 0;
  useEffect(() => {
    if (isEmpty) return;
    for (const row of rows.slice(from * PORTION, (to + 1) * PORTION)) {
      if (isCardApart(row)) void client.prefetchQuery(placeCardQuery(row.id));
    }
  }, [client, rows, from, to, isEmpty]);
}
