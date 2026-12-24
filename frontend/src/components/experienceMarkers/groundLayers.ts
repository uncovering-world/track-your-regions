/**
 * An area and a line drawn as what they are (ADR-0218 decision 5, #2652): the
 * source, the layers and the data both experience maps draw a place's ground
 * from, beside the scene's pins (`scene.ts`).
 *
 * A place that stands on its own outline or line in place of a coordinate is a
 * pin while it would read as a speck, and itself from the zoom at which its
 * longer side reaches 16 pixels (`shape_min_zoom`, measured by the database):
 * Naqsh-e Jahan Square, 560 m long, is a pin at zoom 10 and its outline from
 * zoom 11; the Øresund Bridge is its 8 km line. The two hand over at one zoom,
 * read off the feature on both sides: the pin's layers keep a feature only
 * below its `untilZoom` (`UNTIL_ITS_GROUND`), and these keep one only from its
 * `fromZoom`. MapLibre evaluates a zoom in a filter at the tile's whole zoom,
 * so both sides switch at the same step and the place is never both or neither.
 *
 * The ground is the place, so it answers the pointer as a pin does (#2776):
 * a hover shows the pin's hover card, and the hovered place is drawn stronger,
 * as a selected one is (`HOVERED`). It carries no name of its own: the hover
 * card names it, and the open card names a selected one.
 *
 * Declarations and a pure builder, below `scene.ts` in the import graph: the
 * scene's pins read the filter from here and nothing here reads the scene.
 */

import type { ExpressionSpecification, FillLayerSpecification, LineLayerSpecification } from 'maplibre-gl';
import type { DrawnGround } from '../../api/experiences';
import { GROUND, OPEN_PLACE } from '../../theme/tokens';

/** The source both maps draw a place's ground from. */
export const SOURCE_GROUND = 'exp-ground';

/**
 * The property each ground feature is keyed by for its hover's feature state:
 * a place is one feature in this source, so its id is unique here, which the
 * marker sources' ids are not (`docs/tech/maplibre-patterns.md` § Where a
 * feature's id comes from). The place's own id, never its object's: each of
 * the Berlin Modernism Housing Estates is a feature of its own (ADR-0242).
 */
export const GROUND_PROMOTE_ID = 'placeId';

export const LAYER_GROUND_FILL = 'exp-ground-fill';
export const LAYER_GROUND_EDGE = 'exp-ground-edge';
export const LAYER_GROUND_LINE = 'exp-ground-line';
const LAYER_GROUND_SELECTED_EDGE = 'exp-ground-selected-edge';
const LAYER_GROUND_SELECTED_LINE = 'exp-ground-selected-line';

/**
 * The layers a click or a hover on a place's ground answers on: inside the
 * outline, and on the line, the selected line's wider stroke included. The
 * edges are drawn over them and answer nothing of their own.
 */
export const GROUND_LAYERS = [LAYER_GROUND_FILL, LAYER_GROUND_LINE, LAYER_GROUND_SELECTED_LINE] as const;

/**
 * A pin is drawn while the place it stands for is not yet drawn as itself: a
 * pin of a place with no ground carries no `untilZoom` and is drawn at every
 * zoom.
 */
export const UNTIL_ITS_GROUND: ExpressionSpecification = [
  'any', ['!', ['has', 'untilZoom']], ['<', ['zoom'], ['get', 'untilZoom']],
];

/** A place's ground is drawn from its zoom on. */
const FROM_ITS_ZOOM: ExpressionSpecification = ['>=', ['zoom'], ['get', 'fromZoom']];
/** An area's outline. */
const AN_OUTLINE: ExpressionSpecification = ['all', ['==', ['get', 'shape'], 'area'], FROM_ITS_ZOOM];
const A_LINE: ExpressionSpecification = ['all', ['==', ['get', 'shape'], 'line'], FROM_ITS_ZOOM];

/**
 * The selected place, marked on its own outline or line (#2763). From its zoom
 * the place is its ground and has no pin, so the selection's ring has nothing
 * to stand on (`sceneHighlightRingLayer` stops there, as the pin does): the
 * ground itself is drawn stronger, and over its neighbours.
 */
const SELECTED: ExpressionSpecification = ['==', ['get', 'selected'], true];

/**
 * The place the pointer is on, or whose row in the list is hovered (#2772):
 * marked on its outline or line as a selected one is, with no ring at its
 * centre. A feature state rather than a property, so a hover writes one flag
 * to the map and rebuilds no source (`markHoveredGround`).
 */
const HOVERED: ExpressionSpecification = ['boolean', ['feature-state', 'hovered'], false];

const IS_BEEN: ExpressionSpecification = ['in', ['get', 'color'], ['literal', [GROUND.light.been, GROUND.dark.been]]];

/**
 * The order outlines are drawn in, within a layer: the selected place on top,
 * and otherwise the smaller over the larger, so the Villa dei Misteri's outline
 * stays readable inside Pompeii's (ADR-0242).
 */
const SMALLER_ABOVE: ExpressionSpecification = ['case', SELECTED, 1, ['-', ['get', 'size']]];

/**
 * The wash inside an outline: a tenth of its colour, faint enough that the
 * basemap's own names are read inside Pompeii; a quarter for the open or the
 * hovered one, over an outline it overlaps. The colour rides on the feature, as
 * a pin's does.
 */
export const groundFillLayer: FillLayerSpecification = {
  id: LAYER_GROUND_FILL,
  type: 'fill',
  source: SOURCE_GROUND,
  filter: AN_OUTLINE,
  layout: {
    'fill-sort-key': SMALLER_ABOVE,
  },
  paint: {
    'fill-color': ['get', 'color'],
    'fill-opacity': ['case', SELECTED, 0.25, HOVERED, 0.25, 0.1],
  },
};

/** The outline's edge, 2 px, 4 px hovered: what says where the square ends. */
export const groundEdgeLayer: LineLayerSpecification = {
  id: LAYER_GROUND_EDGE,
  type: 'line',
  source: SOURCE_GROUND,
  filter: AN_OUTLINE,
  layout: {
    'line-sort-key': SMALLER_ABOVE,
  },
  paint: {
    'line-color': ['get', 'color'],
    'line-width': ['case', HOVERED, 4, 2],
  },
};

/**
 * A line, 3 px with round ends and half through, so a boulevard reads as the
 * street itself and not as the region's edge; 6 px hovered, as selected. One
 * the traveller has been to is whole and 4.5 px: half through, ink is as light
 * as the green, so the width tells the two apart where the colour cannot.
 */
export const groundLineLayer: LineLayerSpecification = {
  id: LAYER_GROUND_LINE,
  type: 'line',
  source: SOURCE_GROUND,
  filter: A_LINE,
  layout: {
    'line-cap': 'round',
    'line-join': 'round',
  },
  paint: {
    'line-color': ['get', 'color'],
    'line-width': ['case', HOVERED, 6, IS_BEEN, 4.5, 3],
    'line-opacity': ['case', ['any', HOVERED, IS_BEEN], 1, 0.55],
  },
};

/**
 * The selected outline's edge at 4 px and the selected line at 6 px, drawn
 * again over the plain ones: layers of their own after every unselected
 * stroke, since a sort key orders features within one layer only, and a
 * selected square's edge would otherwise lie under a bridge's line that
 * crosses it.
 */
export const groundSelectedEdgeLayer: LineLayerSpecification = {
  id: LAYER_GROUND_SELECTED_EDGE,
  type: 'line',
  source: SOURCE_GROUND,
  filter: ['all', AN_OUTLINE, SELECTED],
  paint: {
    'line-color': ['get', 'color'],
    'line-width': 4,
  },
};

export const groundSelectedLineLayer: LineLayerSpecification = {
  id: LAYER_GROUND_SELECTED_LINE,
  type: 'line',
  source: SOURCE_GROUND,
  filter: ['all', A_LINE, SELECTED],
  layout: {
    'line-cap': 'round',
    'line-join': 'round',
  },
  paint: {
    'line-color': ['get', 'color'],
    'line-width': 6,
  },
};

/**
 * A place's ground, bottom to top: the wash, the edge, the line, then the
 * selected place's edge or line. Both maps add these before the pins, so a
 * place standing on the edge of a square keeps its pin over the outline.
 */
export const GROUND_ORDER = [
  groundFillLayer, groundEdgeLayer, groundLineLayer, groundSelectedEdgeLayer, groundSelectedLineLayer,
] as const;

/**
 * A place drawn as its ground: which place, the object whose card it opens,
 * its name and kinds, and its ground. The name and
 * the kinds are what a list of the places under the pointer reads, where
 * outlines overlap.
 */
export interface GroundedPlace {
  /** The place the ground is: the object itself, or one of its places (ADR-0242). */
  placeId: number;
  /** The object the place is listed under, whose card its click opens. */
  experienceId: number;
  /** The other objects listing the place, whose selection marks it too: the site of an estate shown by its own row. */
  alsoOf?: number[];
  /** The place, where it is one of the object's places, as its pin names it; null for the object's own ground. */
  locationId: number | null;
  name: string;
  kindName: string | null;
  ground: DrawnGround;
}

/**
 * How much ground a feature covers, to order the places under the pointer
 * smallest first: Red Square before the Kremlin and Red Square that holds it.
 * Square degrees with the longitude scaled at the polygon's latitude, which ranks
 * outlines that overlap, since they lie at one latitude. A line covers none,
 * so a bridge over a World Heritage zone is named first.
 */
export function groundSize(geometry: DrawnGround['geometry']): number {
  if (geometry.type !== 'MultiPolygon') return 0;
  let size = 0;
  for (const polygon of geometry.coordinates) {
    // Scaled at the middle of the outer ring's latitudes, which no vertex order
    // moves, so an outline inside another is never ranked the larger.
    const latitudes = (polygon[0] ?? []).map(([, lat]) => lat);
    const middle = latitudes.length ? (Math.min(...latitudes) + Math.max(...latitudes)) / 2 : 0;
    const scale = Math.cos((middle * Math.PI) / 180);
    polygon.forEach((ring, i) => {
      const area = Math.abs(ringArea(ring, scale));
      size += i === 0 ? area : -area;
    });
  }
  return Math.max(size, 0);
}

/** The signed area of a ring by the shoelace formula, its longitudes scaled by `scale`. */
function ringArea(ring: ReadonlyArray<ReadonlyArray<number>>, scale: number): number {
  if (ring.length < 3) return 0;
  let twice = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % ring.length];
    twice += x1 * scale * y2 - x2 * scale * y1;
  }
  return twice / 2;
}

/**
 * The ground source's payload: one feature per place drawn as its outline or
 * line, keyed by the place (`GROUND_PROMOTE_ID`). The selected place's feature
 * says so, which is what draws it stronger, and every feature carries its
 * size, which orders the places under the pointer.
 */
export function buildGroundFeatures(
  places: ReadonlyArray<GroundedPlace>,
  selectedExperienceId: number | null = null,
  { mode = 'light', isBeen = () => false }: { mode?: keyof typeof GROUND; isBeen?: (placeId: number) => boolean } = {},
): GeoJSON.FeatureCollection {
  const isSelected = (place: GroundedPlace) => selectedExperienceId != null
    && (place.experienceId === selectedExperienceId || (place.alsoOf?.includes(selectedExperienceId) ?? false));
  const colorOf = (place: GroundedPlace) => {
    if (isSelected(place)) return OPEN_PLACE;
    return isBeen(place.placeId) ? GROUND[mode].been : GROUND[mode].place;
  };
  return {
    type: 'FeatureCollection',
    features: places.map(place => ({
      type: 'Feature' as const,
      geometry: place.ground.geometry as GeoJSON.Geometry,
      properties: {
        placeId: place.placeId,
        experienceId: place.experienceId,
        // MapLibre drops a null property, so an object's own ground carries none.
        ...(place.locationId != null ? { locationId: place.locationId } : {}),
        name: place.name,
        kindName: place.kindName ?? '',
        color: colorOf(place),
        shape: place.ground.shape,
        fromZoom: place.ground.shape_min_zoom,
        selected: isSelected(place),
        size: groundSize(place.ground.geometry),
      },
    })),
  };
}
