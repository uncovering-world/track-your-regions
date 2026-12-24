import { useLayoutEffect } from 'react';
import { useMap } from 'react-map-gl/maplibre';
import type { FocusBbox } from '../../api/regions';
import { onAGlobe, settleFrame } from '../../utils/mapUtils';
import { framePadding } from './useMapInteractions';

/**
 * Stands the map on the region it opens on before anything of it is asked for or drawn.
 *
 * The map is built before its style is read, so on a flat one, and the box it is built with is fitted
 * there. On the globe the same box asks for another view: Asia opened with Siberia in the middle, went
 * nine degrees south once all was loaded, and Europe asked for its relief at two zooms.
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
