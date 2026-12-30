import { useLayoutEffect } from 'react';
import { useMap } from 'react-map-gl/maplibre';
import type { FocusBbox } from '../../api/regions';
import { onAGlobe, openingBox, settleFrame } from '../../utils/mapUtils';
import { framePadding, openingView, unframedView } from './useMapInteractions';

/**
 * Stands the map on the region it opens on before anything of it is asked for or drawn.
 *
 * The map is built before its style is read, so on a flat one, and a box fitted there asks for another view
 * than on the globe: Asia opened with Siberia in the middle, went nine degrees south once all was loaded,
 * and Europe asked for its relief at two zooms. So the map is built on the middle of the box alone
 * (`firstFrame`), and this fit is the only one.
 */
export function OpeningFrame({ box }: { box: FocusBbox | null | undefined }) {
  const { current: mapRef } = useMap();
  useLayoutEffect(() => {
    const map = mapRef?.getMap();
    if (!map || !box) return;
    const settle = () => settleFrame(map, onAGlobe(box), framePadding(map, 60));
    // The projection is the style's, so it is there once the style is read.
    if (map.getProjection()) {
      settle();
      return;
    }
    map.once('style.load', settle);
    return () => { map.off('style.load', settle); };
    // The box the map opens on, once: what is chosen later is flown to (`useMapInteractions`).
  }, [mapRef]); // eslint-disable-line react-hooks/exhaustive-deps -- see above
  return null;
}

/** What the map is built with, and the box `OpeningFrame` then stands it on: none where it opens on a place, by that place's own frame. */
export function firstFrame(region: Parameters<typeof openingBox>[0], isOnPlace: boolean, builtOn: { box: FocusBbox; maxZoom?: number } | null | undefined) {
  const framed = isOnPlace || builtOn ? undefined : openingBox(region);
  const viewIn = (area: HTMLElement | null, covered: number) => (framed
    ? unframedView(framed, covered)
    : openingView(area, builtOn?.box ?? openingBox(region), covered, builtOn?.maxZoom));
  return { framed, viewIn };
}
