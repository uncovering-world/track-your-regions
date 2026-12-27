/** What the traveller's map gains over its ground: the seas' names, and near, the streets with theirs (ADR-0315). */

import { useEffect, useState } from 'react';
import { Layer, Source, useMap } from 'react-map-gl/maplibre';
import { useTheme } from '@mui/material/styles';
import { nearNames, seaNames, STREETS, STREETS_ATTRIBUTION, STREETS_FROM, STREETS_SLOT, streetLayers } from '../../constants/atlasStyle';
import { useNameFont } from './nameFont';

const WATER = 'italic 400 48px "Atlas Serif"';
const LAND = '400 48px "Atlas Serif"';
/** One letter of each file the near names are written with, which asks for the file. */
const NEAR_LETTERS = 'Aāế';
/** Asked for a little early, so the streets are there when they are due. */
const NEAR = STREETS_FROM - 0.5;

export function SeaNames() {
  const { mode } = useTheme().palette;
  return useNameFont('A', WATER) ? <Layer {...seaNames(mode)} /> : null;
}

/**
 * The streets, the waters and the buildings of a city. A source in the style is asked for as the map is
 * made, at any zoom, so this one is added when the map first comes near and is kept from then on.
 */
export function AtlasStreets() {
  const { current: map } = useMap();
  const { mode } = useTheme().palette;
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (!map || near) return undefined;
    const look = () => { if (map.getZoom() >= NEAR) setNear(true); };
    look();
    map.on('zoom', look);
    return () => { map.off('zoom', look); };
  }, [map, near]);
  if (!near) return null;
  return (
    <Source id={STREETS} type="vector" url="https://tiles.openfreemap.org/planet" attribution={STREETS_ATTRIBUTION}>
      {streetLayers(mode).map(layer => <Layer key={layer.id} {...layer} beforeId={STREETS_SLOT} />)}
      <StreetNames mode={mode} />
    </Source>
  );
}

function StreetNames({ mode }: { mode: 'light' | 'dark' }) {
  const water = useNameFont(NEAR_LETTERS, WATER);
  const land = useNameFont(NEAR_LETTERS, LAND);
  return water && land ? nearNames(mode).map(layer => <Layer key={layer.id} {...layer} />) : null;
}
