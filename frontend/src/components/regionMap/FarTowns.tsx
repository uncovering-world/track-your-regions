/**
 * The towns from afar, where the streets' own names have not come yet: a small open ring and the name
 * beside it, in the ink an atlas letters a town with. A place's dot is filled, so the two are told apart.
 */

import { useEffect, useState } from 'react';
import { Layer, useMap } from 'react-map-gl/maplibre';
import type { ExpressionSpecification, SymbolLayerSpecification } from 'maplibre-gl';
import { besideRing, FAR_NAMES_TO, LAND_FACE, STREETS_FROM } from '../../constants/atlasStyle';
import { MAP } from '../../theme/tokens';
import { EARLY, NAMES_SOURCE } from './greatTowns';
import type { NamedCity } from './RegionNames';
import { type Middle, facingFrom } from './middle';

/** The ring, in pixels: across, with the room round it, and how thick its line is. */
const RING = 9;
const LINE = 1.3;
/** Drawn at twice its size, for a dense screen. */
const FINE = 2;

const zooms = Array.from({ length: STREETS_FROM + 1 }, (_, zoom) => zoom);

/** How far round the globe from its middle a town may stand: past it the name hangs over the globe's edge. */
const RIM = 0.5;

/** The ring as a picture: MapLibre moves a name aside from a picture, never from a circle. */
export function townRing(ink: string, land: string): ImageData | null {
  const canvas = document.createElement('canvas');
  canvas.width = RING * FINE;
  canvas.height = RING * FINE;
  const pen = canvas.getContext('2d');
  if (!pen) return null;
  pen.scale(FINE, FINE);
  pen.arc(RING / 2, RING / 2, 2.6, 0, 2 * Math.PI);
  pen.fillStyle = land;
  pen.fill();
  pen.lineWidth = LINE;
  pen.strokeStyle = ink;
  pen.stroke();
  return pen.getImageData(0, 0, canvas.width, canvas.height);
}

/** How near such a region a town stands, as a cosine: a tile says which way a town faces to some half a degree. */
const BESIDE = 0.98;

/** Whether a region on the map stands for a town in its capitals already, Berlin's from the zoom it is named at. */
const isNamed = (named: ReadonlyMap<string, NamedCity>) => (named.size === 0 ? false
  : ['match', ['get', 'name'], ...[...named].flatMap(([name, { zoom, point }]) => [name, ['all', ['>=', ['zoom'], zoom], ['>=', facingFrom(point), BESIDE]]]), false]);

/**
 * The least of the great towns by the order they take their room in: one of some 560,000 people, or a capital
 * (`order` in `martin/names/names.py`). They come before the names of mountains and rivers, the rest after them:
 * Lyon stays beside the Massif Central, and Exeter does not cost the map the Danube.
 */
const GREAT = 450;

/**
 * The towns there is room for beside the names of the regions, which have stepped off the great ones (`clearOf`).
 * Without `hasRare` a name past plain Latin waits for its font file, since MapLibre keeps the first drawing of a letter.
 * `named` is from where a region stands for a town (`namedFrom`), and is not given where the map holds places in place of regions.
 */
export function farTowns(mode: keyof typeof MAP, named: ReadonlyMap<string, NamedCity> | undefined, middle: Middle, of: 'great' | 'small', hasRare = true): SymbolLayerSpecification {
  const c = MAP[mode];
  const isAmongPlaces = named === undefined;
  // A great town's name grows a little as the map comes nearer, up to the size the streets bring it in at.
  const sizes = zooms.flatMap(zoom => [zoom, ['max', 11, ['min', 14, ['+', 11, ['-', zoom, ['get', 'enters']]]]]]);
  return {
    id: `${of}-towns`, type: 'symbol', source: NAMES_SOURCE, 'source-layer': 'towns', maxzoom: FAR_NAMES_TO,
    filter: ['all',
      [of === 'great' ? '<=' : '>', ['get', 'order'], GREAT],
      ['<=', ['get', 'enters'], ['+', ['zoom'], EARLY]],
      ['!', isNamed(named ?? new Map())],
      ...(hasRare ? [] : [['!', ['has', 'rare']]]),
      ['>=', facingFrom(middle), RIM],
    ] as unknown as ExpressionSpecification,
    layout: {
      'icon-image': `town-${mode}`,
      'text-field': ['get', 'name'], 'text-font': LAND_FACE,
      'text-size': ['interpolate', ['linear'], ['zoom'], ...sizes] as unknown as ExpressionSpecification,
      // Among the dots of places the ring gives way to a dot, and the name takes the nearest free place round it.
      'icon-optional': isAmongPlaces,
      'text-variable-anchor-offset': besideRing(isAmongPlaces) as never,
      'text-justify': 'auto',
      'text-padding': 2, 'icon-padding': 0,
      'symbol-sort-key': ['get', 'order'],
    },
    paint: { 'text-color': c.ink, 'text-halo-color': c.halo, 'text-halo-width': 1.1, 'text-halo-blur': 0.5 },
  };
}

/** Children of the names' `<Source>`. `under` is the layer each stands under, on the map already. */
export function FarTowns({ under, mode, middle, named, hasRare }: { under: { great: string; small: string }; mode: keyof typeof MAP; middle: Middle; named?: ReadonlyMap<string, NamedCity>; hasRare: boolean }) {
  const map = useMap().current?.getMap();
  const [isReady, setIsReady] = useState(false);
  useEffect(() => {
    if (!map) return undefined;
    // A style set anew holds no pictures.
    const give = () => {
      const ring = map.hasImage(`town-${mode}`) ? null : townRing(MAP[mode].ink, MAP[mode].halo);
      if (ring) map.addImage(`town-${mode}`, ring, { pixelRatio: FINE });
      setIsReady(true);
    };
    give();
    map.on('styledata', give);
    return () => { map.off('styledata', give); };
  }, [map, mode]);
  if (!isReady) return null;
  return (
    <>
      <Layer {...farTowns(mode, named, middle, 'small', hasRare)} beforeId={under.small} />
      <Layer {...farTowns(mode, named, middle, 'great', hasRare)} beforeId={under.great} />
    </>
  );
}
