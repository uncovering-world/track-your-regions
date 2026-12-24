import { useCallback, useState } from 'react';
import type { Narrowing } from '../utils/typeChoices';

/** No kind narrowed: one shared instance, so an unchanged choice keeps its identity. */
export const NO_NARROWINGS: ReadonlyMap<string, Narrowing> = new Map();

/**
 * What each kind of the region's list is narrowed to, by kind name, as the reader chose it.
 *
 * Held for the region it was chosen in: a type chosen in Lazio says nothing about Toscana's list,
 * and carrying it over would narrow the new list for the render before anything reset it.
 */
export function useKindNarrowings(regionId: number | null, kindId: number | null) {
  const [held, setHeld] = useState<{ regionId: number | null; kinds: ReadonlyMap<string, Narrowing> } | null>(null);
  // A type is chosen within the one kind on screen and is not kept once that kind is left, by Back or a
  // link as by the kinds' own buttons: under every kind nothing would show what narrows the list.
  const [typesUnder, setTypesUnder] = useState(kindId);
  if (typesUnder !== kindId) {
    setTypesUnder(kindId);
    setHeld(prev => prev && { ...prev, kinds: new Map([...prev.kinds].map(([name, by]) => [name, { ...by, type: null }])) });
  }
  const narrowKind = useCallback((kindName: string, to: Narrowing) => {
    setHeld(prev => {
      const next = new Map(prev !== null && prev.regionId === regionId ? prev.kinds : NO_NARROWINGS);
      next.set(kindName, to);
      return { regionId, kinds: next };
    });
  }, [regionId]);
  return { chosen: held !== null && held.regionId === regionId ? held.kinds : NO_NARROWINGS, narrowKind };
}
