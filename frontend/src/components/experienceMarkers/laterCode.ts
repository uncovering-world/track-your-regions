import { useEffect, useState } from 'react';
import { useMap } from 'react-map-gl/maplibre';
import { TOWNS_TO } from './circledTowns';

/**
 * Code the map asks for once it is wanted and the zoom is one it is for; null until then, and where it does not
 * come. `on` is when the zoom is looked at. `isAt` and `load` are constants of a module.
 */
function useCodeFrom<T extends object>(isWanted: boolean, on: 'zoom' | 'idle', isAt: (zoom: number) => boolean, load: () => Promise<T>): T | null {
  const map = useMap().current?.getMap();
  const [code, setCode] = useState<T | null>(null);
  useEffect(() => {
    if (!isWanted || code || !map) return undefined;
    let isAsked = true;
    const look = () => {
      if (!isAt(map.getZoom())) return;
      map.off(on, look);
      load().then(it => { if (isAsked) setCode(it); }).catch(() => {});
    };
    map.on(on, look);
    if (on === 'zoom') look();
    return () => {
      isAsked = false;
      map.off(on, look);
    };
  }, [isWanted, code, map, on, isAt, load]);
  return isWanted ? code : null;
}

const isOverTowns = (zoom: number) => zoom < TOWNS_TO;
const loadTowns = () => import('./TownCircles');
/**
 * The code that gathers a crowd's places into the circles of its towns, fetched with the first crowd seen from
 * where a circle may stand: a short list never needs it, nor does the page of one place, which opens by the
 * streets: that page passes the country on its way, so with a place open the map is asked only once it stands still.
 * Until the code comes, or where it does not, every place is a dot.
 */
export const useTownRule = (isCrowded: boolean, isPlaceOpen: boolean) =>
  useCodeFrom(isCrowded, isPlaceOpen ? 'idle' : 'zoom', isOverTowns, loadTowns);

/** As `PHOTOS_FROM` (`photoRoom.ts`), which is fetched only from there on. */
const isByTheStreets = (zoom: number) => zoom >= 16;
const loadPhotos = () => import('./PlacePhotos');
/**
 * The photographs' code, fetched once the map stands still by the streets, with all it shows drawn: a region is
 * mostly read from farther away, and a place's page passes these zooms while its map is still finding its view.
 */
export const usePhotos = () => useCodeFrom(true, 'idle', isByTheStreets, loadPhotos);
