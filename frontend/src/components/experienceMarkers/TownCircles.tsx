/**
 * The towns over a country (ADR-0353): a circle that grows with the number of its places, and the town's name
 * beside it. A press goes to the town, where its places stand for themselves.
 */

import { useEffect, useMemo, useState } from 'react';
import { Layer, Source, useMap } from 'react-map-gl/maplibre';
import type { CircleLayerSpecification, ExpressionSpecification, MapMouseEvent, SymbolLayerSpecification } from 'maplibre-gl';
import { Box, Typography } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import { LAND_FACE } from '../../constants/atlasStyle';
import { MAP, PIN, TOWN } from '../../theme/tokens';
import { mapOverlaySurface } from '../../theme/mapOverlay';
import { isFingerTouch } from '../../utils/finger';
import { useLettersIn, canWrite } from '../regionMap/nameFont';
import { setCircledTowns, TOWNS_FROM, TOWNS_TO } from './circledTowns';
import { heatmapLayer } from './layers';
import { paler } from './onePerson';
import { LAYER_CHOSEN } from './scene';
import { LAYER_TOWNS, townUnderPointer } from './markerUnderPointer';
import { CIRCLES, type TownMark, townMarks, wideOf } from './townMarks';

const SOURCE = 'exp-towns';
/** One letter of each file the towns' names are written with. */
const LETTERS = 'Aā';
const AT_ITS_ZOOM: ExpressionSpecification = ['==', ['get', 'zoom'], ['zoom']];
const HALF: ExpressionSpecification = ['/', ['get', 'wide'], 2];

export const townFeatures = (marks: readonly TownMark[]): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features: marks.map(({ name, at, zoom, places, been }) => ({
    type: 'Feature', geometry: { type: 'Point', coordinates: [...at] }, properties: { name, zoom, places, been, wide: wideOf(places) },
  })),
});

/**
 * The heat of a region whose towns carry its places (ADR-0353). It stands until their circles come, and both
 * change at one zoom: a country that opens just before it, as Mexico does at 3.98, is never bare of the two.
 */
export const heatBeforeTowns: typeof heatmapLayer = { ...heatmapLayer, maxzoom: TOWNS_FROM };

type Paint = NonNullable<CircleLayerSpecification['paint']>;
const circle = (id: string, paint: Paint, filter: ExpressionSpecification = AT_ITS_ZOOM): CircleLayerSpecification => ({
  id, type: 'circle', source: SOURCE, minzoom: TOWNS_FROM, maxzoom: TOWNS_TO, filter,
  // A smaller circle beside a larger one stays in sight.
  layout: { 'circle-sort-key': ['-', 0, ['get', 'wide']] }, paint,
});

export function townLayers(mode: keyof typeof MAP): (CircleLayerSpecification | SymbolLayerSpecification)[] {
  const { fill, edge } = TOWN[mode];
  return [
    circle(LAYER_TOWNS, { 'circle-radius': ['max', 12, HALF], 'circle-opacity': 0 }),
    circle('exp-towns-circles', {
      'circle-radius': HALF, 'circle-color': fill, 'circle-stroke-color': edge, 'circle-stroke-width': 1.25,
    }),
    // What the traveller has seen of a town fills it from the middle, a share of its ground.
    circle('exp-towns-been', {
      'circle-radius': ['max', 2, ['*', HALF, ['sqrt', ['/', ['get', 'been'], ['get', 'places']]]]], 'circle-color': PIN.been,
      'circle-stroke-color': edge, 'circle-stroke-width': 1,
    }, ['all', AT_ITS_ZOOM, ['>', ['get', 'been'], 0]]),
  ];
}

/** How large the name of each circle is, in pixels. */
const SIZES = [11.5, 12, 13, 14];
const ofCircle = (value: (wide: number, size: number) => unknown): ExpressionSpecification => {
  const [least, ...rest] = CIRCLES.map(({ wide }, i) => value(wide, SIZES[i]));
  return ['match', ['get', 'wide'], ...rest.flatMap((it, i) => [CIRCLES[i + 1].wide, it]), least] as unknown as ExpressionSpecification;
};

/** The line of a name is taller than its letters by this much of their size, which MapLibre takes off a name over or under its point. */
const LEADING = 0.3;
/** How far a name moves along its circle's side where the middle of the side is taken, in ems. */
const ALONG = { aside: 0.5, over: 1.2 };
/**
 * Where a name may stand round its circle, clear of the circle's room, the first free place of these. The places
 * a little off the usual ones come last, for a circle with lesser ones on every side of it.
 */
function placesRound(wide: number, size: number) {
  const [aside, corner, above] = [(wide / 2 + 3) / size, (wide / 3) / size, (wide / 2 + 1.5) / size + LEADING].map(em => Math.round(em * 100) / 100);
  return ['literal', [
    'left', [aside, 0], 'right', [-aside, 0],
    'bottom-left', [corner, -above], 'top-left', [corner, above], 'bottom-right', [-corner, -above], 'top-right', [-corner, above],
    'bottom', [0, -above], 'top', [0, above],
    'left', [aside, -ALONG.aside], 'left', [aside, ALONG.aside], 'right', [-aside, -ALONG.aside], 'right', [-aside, ALONG.aside],
    'bottom', [ALONG.over, -above], 'top', [ALONG.over, above], 'bottom', [-ALONG.over, -above], 'top', [-ALONG.over, above],
  ]];
}

const roomOf = (wide: number) => `town-room-${wide}`;

/**
 * The towns' names, over the heat already, and the room each circle takes from every name of the map. The rooms are
 * a layer of their own over the names, since MapLibre gives the layers room from the top one down: in one layer
 * Pontevedra's name lay over Ourense's circle, a smaller one whose turn came later.
 */
export function townNames(mode: keyof typeof MAP): SymbolLayerSpecification[] {
  const drawn = { type: 'symbol', source: SOURCE, minzoom: TOWNS_FROM, maxzoom: TOWNS_TO, filter: AT_ITS_ZOOM } as const;
  return [{
    id: 'exp-towns-names', ...drawn,
    layout: {
      'text-field': ['get', 'name'], 'text-font': LAND_FACE, 'text-size': ofCircle((_, size) => size), 'text-padding': 0, 'text-justify': 'auto',
      // The room a name asks for is as tall as this, and air above its letters would keep it off where circles crowd.
      'text-line-height': 0.9,
      'text-variable-anchor-offset': ofCircle(placesRound) as never,
      'symbol-sort-key': ['-', 0, ['get', 'places']],
    },
    paint: {
      'text-color': MAP[mode].ink, 'text-halo-color': MAP[mode].halo, 'text-halo-width': 1.2, 'text-halo-blur': 0.5,
    },
  }, {
    id: 'exp-towns-rooms', ...drawn,
    layout: {
      'icon-image': ofCircle(roomOf),
      'icon-overlap': 'always', 'icon-padding': 0,
    },
  }];
}

/** What a crowd's map asks for (`useTownRule`), as code of its own. */
export { townMarks };

/** `isPale`: the map shows one person's places, and the circles stand back (`onePerson.ts`). They lie under the pins of that person always. */
export function TownCircles({ marks, isPale = false }: { marks: readonly TownMark[]; isPale?: boolean }) {
  const { mode } = useTheme().palette;
  const map = useMap().current?.getMap();
  const letters = useLettersIn(LETTERS, '400 48px "Atlas Serif"');
  const data = useMemo(() => townFeatures(marks), [marks]);
  const [hasRoom, setHasRoom] = useState(false);
  useEffect(() => {
    setCircledTowns(marks);
    return () => setCircledTowns([]);
  }, [marks]);
  useEffect(() => {
    if (!map) return undefined;
    // A style set anew holds no pictures.
    const give = () => {
      for (const { wide } of CIRCLES) {
        if (!map.hasImage(roomOf(wide))) map.addImage(roomOf(wide), { width: wide, height: wide, data: new Uint8Array(wide * wide * 4) });
      }
      setHasRoom(true);
    };
    give();
    map.on('styledata', give);
    return () => { map.off('styledata', give); };
  }, [map]);
  return (
    <>
      <Source id={SOURCE} type="geojson" data={data}>
        {townLayers(mode).map(layer => <Layer key={layer.id} {...(isPale ? paler(layer) : layer)} beforeId={LAYER_CHOSEN} />)}
        {hasRoom && canWrite(letters, LETTERS) && townNames(mode).map(layer => <Layer key={layer.id} {...layer} beforeId={LAYER_CHOSEN} />)}
      </Source>
      <PointedTown />
    </>
  );
}

/** What a press and a pointer over a circle do: a press comes close enough for the town to fill the map. Its own component, so that a pointer redraws one small box and not the map. */
export function PointedTown() {
  const map = useMap().current?.getMap();
  const [town, setTown] = useState<ReturnType<typeof townUnderPointer>>(null);
  useEffect(() => {
    if (!map) return undefined;
    const point = (event: MapMouseEvent) => {
      const under = isFingerTouch() ? null : townUnderPointer(map, event.point);
      if (under) map.getCanvas().style.cursor = 'pointer';
      setTown(held => (held?.name === under?.name && held?.places === under?.places && held?.been === under?.been ? held : under));
    };
    const leave = () => setTown(null);
    const press = (event: MapMouseEvent) => {
      const under = townUnderPointer(map, event.point);
      if (!under) return;
      setTown(null);
      map.flyTo({ center: under.at, zoom: TOWNS_TO + 1, duration: 1200 });
    };
    map.on('mousemove', point);
    map.on('mouseout', leave);
    // The circle goes from under a pointer at rest where the wheel moves the map.
    map.on('movestart', leave);
    map.on('click', press);
    return () => {
      map.off('mousemove', point);
      map.off('mouseout', leave);
      map.off('movestart', leave);
      map.off('click', press);
    };
  }, [map]);
  if (!town) return null;
  return (
    <Box sx={{
      position: 'absolute', bottom: 16, left: 16, backgroundColor: mapOverlaySurface(0.98), py: 1.5, px: 2, borderRadius: 2,
      maxWidth: 300, boxShadow: '0 4px 12px rgba(0,0,0,0.08)', border: 1, borderColor: 'divider', pointerEvents: 'none',
    }}>
      <Typography variant="subtitle2" sx={{ fontWeight: 500 }}>{town.name}</Typography>
      <Typography variant="caption" color="text.secondary">
        {town.places} places{town.been > 0 ? `, you have been to ${town.been}` : ''}. Click to zoom in
      </Typography>
    </Box>
  );
}
