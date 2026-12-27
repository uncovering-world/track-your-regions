import { useCallback, useMemo, useState } from 'react';
import type { Experience, ExperienceLocation } from '../../api/experiences';
import { representablePlaces } from '../experienceMarkers/buildMarkers';

const NONE: readonly ExperienceLocation[] = [];

function toggled(set: ReadonlySet<number>, id: number): ReadonlySet<number> {
  const next = new Set(set);
  if (!next.delete(id)) next.add(id);
  return next;
}

/** The parts of the region's wholes, as the map marks them, and which wholes the reader has unfolded (#3268). */
export function useUnfoldedWholes(places: readonly Experience[], pinsByPlace: Readonly<Record<number, ExperienceLocation[]>>) {
  const [open, setOpen] = useState<ReadonlySet<number>>(new Set());
  const [all, setAll] = useState<ReadonlySet<number>>(new Set());
  const { parts, ids } = useMemo(() => {
    const byWhole = new Map(places.filter(place => place.has_parts).flatMap((place) => {
      const own = representablePlaces(pinsByPlace[place.id]).filter(pin => pin.id !== place.id);
      return own.length === 0 ? [] : [[place.id, own] as const];
    }));
    return { parts: byWhole, ids: new Map([...byWhole].map(([id, own]) => [id, new Set(own.map(pin => pin.id))])) };
  }, [places, pinsByPlace]);
  const partsOf = useCallback((place: { id: number }) => parts.get(place.id) ?? NONE, [parts]);
  return {
    wholes: useMemo(() => ({ partsOf, open, all }), [partsOf, open, all]),
    partIdsOf: useCallback((id: number): ReadonlySet<number> | undefined => ids.get(id), [ids]),
    unfold: useCallback((id: number) => setOpen(was => toggled(was, id)), []),
    showAll: useCallback((id: number) => setAll(was => toggled(was, id)), []),
  };
}
