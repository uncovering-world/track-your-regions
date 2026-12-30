import { useEffect, useState } from 'react';

type TownRule = typeof import('./TownCircles');

/**
 * The code that gathers a crowd's places into the circles of its towns, fetched with the first crowd: a short
 * list never needs it. Until it comes, or where it does not, every place is a dot.
 */
export function useTownRule(isCrowded: boolean): TownRule | null {
  const [rule, setRule] = useState<TownRule | null>(null);
  useEffect(() => {
    if (!isCrowded || rule) return undefined;
    let isAsked = true;
    import('./TownCircles').then(it => { if (isAsked) setRule(it); }).catch(() => {});
    return () => { isAsked = false; };
  }, [isCrowded, rule]);
  return isCrowded ? rule : null;
}
