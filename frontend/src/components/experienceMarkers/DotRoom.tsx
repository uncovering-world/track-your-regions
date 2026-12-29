/**
 * The room every dot takes from the names of towns and quarters. MapLibre moves a name aside only from
 * another name or picture, never from a circle, so an empty picture stands at every dot (ADR-0314 decision 5).
 */

import { useEffect, useState } from 'react';
import { Layer, useMap } from 'react-map-gl/maplibre';
import { DOTS_GIVEN_ROOM_TO, STREETS_FROM } from '../../constants/atlasStyle';
import { UNTIL_ITS_GROUND } from './groundLayers';

export const LAYER_DOT_ROOM = 'exp-dot-room';
export const LAYER_OPEN_DOT_ROOM = 'exp-open-dot-room';
export const LAYER_WORLD_DOT_ROOM = 'world-dot-room';
/** The dot of a city view with its white edge, in pixels. */
const DOT = 14;
/** The open place's dot with the ring round it. */
export const DOT_AND_RING = 34;

/** A child of the dots' `<Source>`, which hands it `source` and draws it only once the map has its style. */
export function DotRoom({ id = LAYER_DOT_ROOM, size = DOT, source }: { id?: string; size?: number; source?: string }) {
  const map = useMap().current?.getMap();
  const [isReady, setIsReady] = useState(false);
  useEffect(() => {
    if (!map) return undefined;
    const empty = `dot-room-${size}`;
    // A style set anew holds no pictures.
    const give = () => {
      if (!map.hasImage(empty)) map.addImage(empty, { width: size, height: size, data: new Uint8Array(size * size * 4) });
      setIsReady(true);
    };
    give();
    map.on('styledata', give);
    return () => { map.off('styledata', give); };
  }, [map, size]);
  if (!isReady) return null;
  return (
    <Layer
      id={id} type="symbol" source={source} filter={UNTIL_ITS_GROUND} minzoom={STREETS_FROM} maxzoom={DOTS_GIVEN_ROOM_TO}
      layout={{ 'icon-image': `dot-room-${size}`, 'icon-padding': 0, 'icon-overlap': 'always' }}
    />
  );
}
