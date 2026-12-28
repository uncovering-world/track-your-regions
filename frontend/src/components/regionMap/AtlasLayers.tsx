/** What the traveller's map gains over its ground: near, the streets with their names (ADR-0315). */

import { useEffect, useRef, useState } from 'react';
import { Layer, type MapRef, Source, useMap } from 'react-map-gl/maplibre';
import { useTheme } from '@mui/material/styles';
import { NAMES_SLOT, nearNames, STREETS, STREETS_FROM, STREETS_SLOT, streetLayers } from '../../constants/atlasStyle';
import { OPENFREEMAP_ATTRIBUTION } from '../../constants/mapStyles';
import { useNameFont } from './nameFont';

const WATER = 'italic 400 48px "Atlas Serif"';
const LAND = '400 48px "Atlas Serif"';
/** One letter of each file the near names are written with, which asks for the file. */
const NEAR_LETTERS = 'AāŁế';
/** The tiles' layers `nearNames` writes from. */
const NAMED = ['waterway', 'water_name', 'place', 'transportation_name'];

const lettersOf = (names: readonly unknown[]) => [...new Set(names.join(''))].join('');

/**
 * The letters the near names need now. A map that stands where its page opened asks for the files its
 * own names are written with, which in Madrid is one of four; once it moves any name may come, and
 * every file is asked for, and the letters are drawn anew once they are in.
 */
function useNearLetters(map: MapRef | undefined): string {
  const [letters, setLetters] = useState('');
  useEffect(() => {
    if (!map) return undefined;
    const all = () => setLetters(NEAR_LETTERS);
    const move = (event: object) => { if (!('isReckoned' in event)) all(); };
    if (map.isMoving()) {
      all();
      return undefined;
    }
    const read = () => {
      if (!map.getSource(STREETS) || !map.isSourceLoaded(STREETS)) return;
      const written = NAMED.flatMap(sourceLayer => map.querySourceFeatures(STREETS, { sourceLayer }))
        .map(({ properties: p }) => `${p['name:en'] ?? ''}${p['name:latin'] ?? p.name ?? ''}`);
      setLetters(held => (held === NEAR_LETTERS ? held : lettersOf([held, ...written])));
    };
    read();
    map.on('sourcedata', read);
    map.on('movestart', move);
    return () => {
      map.off('sourcedata', read);
      map.off('movestart', move);
    };
  }, [map]);
  return letters;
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
    const look = () => { if (map.getZoom() >= STREETS_FROM) setNear(true); };
    look();
    map.on('zoom', look);
    return () => { map.off('zoom', look); };
  }, [map, near]);
  if (!near) return null;
  return (
    <Source id={STREETS} type="vector" url="https://tiles.openfreemap.org/planet" attribution={OPENFREEMAP_ATTRIBUTION}>
      {streetLayers(mode).map(layer => <Layer key={layer.id} {...layer} beforeId={STREETS_SLOT} />)}
      <StreetNames mode={mode} />
    </Source>
  );
}

function StreetNames({ mode }: { mode: 'light' | 'dark' }) {
  const { current: map } = useMap();
  const letters = useNearLetters(map);
  const water = useNameFont(letters, WATER);
  const land = useNameFont(letters, LAND);
  const [isWritten, setIsWritten] = useState(false);
  // Names on the map stay there while the files for the next ones come.
  if (water && land && !isWritten) setIsWritten(true);
  const inRef = useRef<string | null>(null);
  useEffect(() => {
    if (!water || !land) return;
    const before = inRef.current;
    inRef.current = letters;
    if (before === null || !map || [...letters].every(letter => letter <= 'ÿ' || before.includes(letter))) return;
    // A name that came before its file is drawn in another face, and MapLibre keeps that drawing until told to let go.
    const drawn = map.getMap();
    drawn.setGlyphs(drawn.getGlyphs());
  }, [map, letters, water, land]);
  return isWritten ? nearNames(mode).map(layer => <Layer key={layer.id} {...layer} beforeId={NAMES_SLOT} />) : null;
}
