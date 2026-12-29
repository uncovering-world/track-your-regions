/** Where the globe is turned to, which the names on it are set for: it is drawn to the scale of its middle. */

import { useEffect, useState } from 'react';
import { useMap } from 'react-map-gl/maplibre';

/** Where the map is turned to. */
export type Middle = readonly [longitude: number, latitude: number];

export const cos = (degrees: number) => Math.cos((degrees * Math.PI) / 180);
export const sin = (degrees: number) => Math.sin((degrees * Math.PI) / 180);

/** How much a thing of `/ground-names` faces the reader: 1 in the globe's middle, 0 at the rim (`stands` in `names.py`). */
export const facingFrom = ([lng, lat]: Middle) =>
  ['+', ['*', ['get', 'x'], cos(lat) * cos(lng)], ['*', ['get', 'y'], cos(lat) * sin(lng)], ['*', ['get', 'z'], sin(lat)]];

/** Whether the map has been as near as this zoom: what is fetched for it then is kept. */
export function useBeenNear(from: number): boolean {
  const { current: map } = useMap();
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (!map || near) return undefined;
    const look = () => { if (map.getZoom() >= from) setNear(true); };
    look();
    map.on('zoom', look);
    return () => { map.off('zoom', look); };
  }, [map, near, from]);
  return near;
}

/** The middle of the map, in steps coarse enough that a small move letters nothing again. */
const STEP = 5;
export function useMiddle(): Middle {
  const { current: map } = useMap();
  const [middle, setMiddle] = useState<Middle>([0, 0]);
  useEffect(() => {
    if (!map) return undefined;
    const look = () => {
      const { lng, lat } = map.getCenter();
      const next: Middle = [Math.round(lng / STEP) * STEP, Math.max(-75, Math.min(75, Math.round(lat / STEP) * STEP))];
      setMiddle(held => (held[0] === next[0] && held[1] === next[1] ? held : next));
    };
    look();
    map.on('moveend', look);
    return () => { map.off('moveend', look); };
  }, [map]);
  return middle;
}
