/** A map's view as the server is asked for what it shows, once the map has settled. */
import { useMemo } from 'react';
import { drawnZoom } from '@tyr/shared/drawnZoom';
import type { GroundsQuery } from '../../api/experiences';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { canonicalViewBounds, type MapView } from '../../utils/viewBounds';

/** `isSettled` is false while the question is still that of an earlier view. */
export function useViewQuestion(view: MapView | null): { question: GroundsQuery | null; isSettled: boolean } {
  const asked = useMemo(() => (view ? { box: canonicalViewBounds(view), zoom: Math.min(24, drawnZoom(view.zoom)) } : null), [view]);
  const question = useDebouncedValue(asked, 150);
  return { question, isSettled: JSON.stringify(asked) === JSON.stringify(question) };
}
