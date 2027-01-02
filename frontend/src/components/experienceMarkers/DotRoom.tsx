/**
 * The room every dot takes from the names of towns and quarters. MapLibre moves a name aside only from
 * another name or picture, never from a circle, so an empty picture stands at every dot (ADR-0314 decision 5).
 */

import { useEffect, useState } from 'react';
import { Layer, useMap } from 'react-map-gl/maplibre';
import type { ExpressionSpecification } from 'maplibre-gl';
import { DOTS_GIVEN_ROOM_TO, STREETS_FROM } from '../../constants/atlasStyle';
import { OUT_OF_ITS_TOWN, STANDS_FOR_ITSELF } from './scene';

export const LAYER_DOT_ROOM = 'exp-dot-room';
export const LAYER_TURNING_DOT_ROOM = 'exp-turning-dot-room';
export const LAYER_CHOSEN_DOT_ROOM = 'exp-chosen-dot-room';
export const LAYER_OPEN_DOT_ROOM = 'exp-open-dot-room';
export const LAYER_WORLD_DOT_ROOM = 'world-dot-room';
/** The small dots are read through a name until the streets: with room of their own they would leave no town a free place. */
const givenRoom = (whereDrawn: ExpressionSpecification): ExpressionSpecification => ['all', whereDrawn, ['any', ['>=', ['zoom'], STREETS_FROM], ['<=', ['coalesce', ['get', 'leads'], 0], ['zoom']]]];
/** The dot of a city view with its white edge, in pixels. */
const DOT = 12;
/** The larger dot of a person whose places are shown together, with its edge. */
export const CHOSEN_DOT = 20;
/** The open place's dot with the ring round it. */
export const DOT_AND_RING = 34;

interface DotRoomProps {
  id?: string;
  size?: number;
  from?: number;
  /** Whether a dot of this source may turn into its outline or line, which needs no room. */
  turns?: boolean;
  source?: string;
}

/** A child of the dots' `<Source>`, which hands it `source` and draws it only once the map has its style. */
export function DotRoom({ id = LAYER_DOT_ROOM, size = DOT, from = 0, turns = false, source }: DotRoomProps) {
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
      id={id} type="symbol" source={source} filter={givenRoom(turns ? STANDS_FOR_ITSELF : OUT_OF_ITS_TOWN)} minzoom={from} maxzoom={DOTS_GIVEN_ROOM_TO}
      layout={{ 'icon-image': `dot-room-${size}`, 'icon-padding': 0, 'icon-overlap': 'always' }}
    />
  );
}
