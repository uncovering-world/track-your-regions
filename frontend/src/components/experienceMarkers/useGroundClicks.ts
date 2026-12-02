/**
 * A click inside a place's outline, or on its line, opens the place (#2652),
 * on either experience map.
 *
 * **A pin drawn over the ground answers for itself.** The Shah Mosque stands
 * on the edge of Naqsh-e Jahan Square, and a click on its pin opens the
 * mosque, not the square: the click asks what pin or dot is under the pointer
 * first (`markerUnderPointer`, and on Discover its cluster bubbles too), and
 * only where none is does the ground answer.
 *
 * One listener on the map rather than one per layer, so a click over the
 * outline's wash and its edge at once runs once; layers the style does not
 * hold yet are left out of the query, as the pins' own gestures leave them.
 */

import { useEffect, useRef } from 'react';
import type * as maplibregl from 'maplibre-gl';
import { GROUND_LAYERS } from './groundLayers';
import { POINTER_LAYERS } from './markerUnderPointer';

/** The layers among `ids` the style holds. */
function present(map: maplibregl.Map, ids: readonly string[]): string[] {
  return ids.filter(id => map.getLayer(id));
}

/** The place whose ground is under `point`, or null where a pin is over it or no ground is there. */
export function groundUnderPointer(
  map: maplibregl.Map, point: maplibregl.Point, above: readonly string[] = POINTER_LAYERS,
): number | null {
  const pins = present(map, above);
  if (pins.length > 0 && map.queryRenderedFeatures(point, { layers: pins }).length > 0) return null;
  const grounds = present(map, GROUND_LAYERS);
  if (grounds.length === 0) return null;
  const id = map.queryRenderedFeatures(point, { layers: grounds })[0]?.properties?.experienceId;
  return typeof id === 'number' ? id : null;
}

/**
 * Wire the click and the pointer cursor on `map`; answers the way to stop.
 * Discover wires it where it builds its map, Map mode through the hook below.
 */
export function wireGroundClicks(
  map: maplibregl.Map, open: (experienceId: number) => void, above: readonly string[] = POINTER_LAYERS,
): () => void {
  // Whether the pointer cursor is this one's to take back: the pins' own
  // gestures set and clear theirs, and a ground under a pin leaves it alone.
  let pointing = false;
  const onClick = (e: maplibregl.MapMouseEvent) => {
    const id = groundUnderPointer(map, e.point, above);
    if (id !== null) open(id);
  };
  const onMove = (e: maplibregl.MapMouseEvent) => {
    if (groundUnderPointer(map, e.point, above) !== null) {
      map.getCanvas().style.cursor = 'pointer';
      pointing = true;
    } else if (pointing) {
      pointing = false;
      const pins = present(map, above);
      if (pins.length === 0 || map.queryRenderedFeatures(e.point, { layers: pins }).length === 0) {
        map.getCanvas().style.cursor = '';
      }
    }
  };
  map.on('click', onClick);
  map.on('mousemove', onMove);
  return () => {
    map.off('click', onClick);
    map.off('mousemove', onMove);
  };
}

/** Map mode's wiring, on the map react-map-gl holds, to its latest `open`. */
export function useGroundClicks(map: maplibregl.Map | null | undefined, open: (experienceId: number) => void): void {
  const openRef = useRef(open);
  openRef.current = open;
  useEffect(() => (map ? wireGroundClicks(map, id => openRef.current(id)) : undefined), [map]);
}
