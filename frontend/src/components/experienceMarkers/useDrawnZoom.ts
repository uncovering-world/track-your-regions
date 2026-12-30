/**
 * Keeps the number the map's dots and outlines change by: the camera's zoom down
 * to a quarter (`@tyr/shared/drawnZoom`), as the map's global state, which the
 * filters of `groundLayers.ts` compare with (ADR-0330).
 *
 * Followed during the movement, so a place changes at the size it has and not
 * once the map rests. A change of the state has MapLibre lay out the pins and
 * the grounds again, so it is written only where the quarter is another one.
 */

import { useEffect } from 'react';
import type * as maplibregl from 'maplibre-gl';
import { drawnZoom } from '@tyr/shared/drawnZoom';
import { DRAWN_ZOOM_STATE } from './groundLayers';

export function useDrawnZoom(map: maplibregl.Map | null | undefined): void {
  useEffect(() => {
    if (!map) return undefined;
    const follow = (event: object) => {
      // A frame reckoned without a drawing changes no place (`regionView`).
      if ('isReckoned' in event) return;
      // A map takes no state before its style is read, and `style.load` says when it is.
      if (!map.style?._loaded) return;
      const zoom = drawnZoom(map.getZoom());
      if (map.getGlobalState()[DRAWN_ZOOM_STATE] !== zoom) map.setGlobalStateProperty(DRAWN_ZOOM_STATE, zoom);
    };
    follow({});
    map.on('zoom', follow);
    // A style read anew starts with no state.
    map.on('style.load', follow);
    return () => {
      map.off('zoom', follow);
      map.off('style.load', follow);
    };
  }, [map]);
}
