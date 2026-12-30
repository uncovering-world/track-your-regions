import { useEffect, useState } from 'react';
import { useMap } from 'react-map-gl/maplibre';
import { TOWNS_TO } from './circledTowns';

type TownRule = typeof import('./TownCircles');

/**
 * The code that gathers a crowd's places into the circles of its towns, fetched with the first crowd seen from
 * where a circle may stand: a short list never needs it, nor does the page of one place, which opens by the
 * streets. Until it comes, or where it does not, every place is a dot.
 */
export function useTownRule(isCrowded: boolean): TownRule | null {
  const map = useMap().current?.getMap();
  const [rule, setRule] = useState<TownRule | null>(null);
  useEffect(() => {
    if (!isCrowded || rule || !map) return undefined;
    let isAsked = true;
    const look = () => {
      if (map.getZoom() >= TOWNS_TO) return;
      map.off('zoom', look);
      import('./TownCircles').then(it => { if (isAsked) setRule(it); }).catch(() => {});
    };
    map.on('zoom', look);
    look();
    return () => {
      isAsked = false;
      map.off('zoom', look);
    };
  }, [isCrowded, rule, map]);
  return isCrowded ? rule : null;
}
