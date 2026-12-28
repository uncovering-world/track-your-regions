import { useMemo } from 'react';
import { useCardsAhead } from '../../hooks/usePlaceCard';
import { placesOf, type ListRow } from './wallRows';

/**
 * Reads the cards round the rows on screen. A house of two people is a row under each, so where the
 * list has come to is told by its rows and not by the places' ids.
 */
export function useCardsOfRows(rows: readonly ListRow[], range: { startIndex: number; endIndex: number } | null): void {
  const { places, before } = useMemo(() => {
    let count = 0;
    const inRows = rows.map(placesOf);
    return { places: inRows.flat(), before: [0, ...inRows.map(({ length }) => (count += length))] };
  }, [rows]);
  useCardsAhead(places, range ? before[range.startIndex] ?? 0 : 0, range ? (before[range.endIndex + 1] ?? places.length) - 1 : -1);
}
