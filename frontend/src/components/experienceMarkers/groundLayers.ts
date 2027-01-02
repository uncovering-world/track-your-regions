/**
 * An area and a line drawn as what they are (ADR-0218 decision 5, #2652): the
 * source, the layers and the data the region's map draws a place's ground
 * from, beside the scene's pins (`scene.ts`).
 *
 * A place that stands on its own outline or line in place of a coordinate is a
 * pin while it is smaller than the pin, and itself from the zoom at which its
 * largest piece is as long as it, 14 pixels (`shape_min_zoom`, measured by the
 * database, ADR-0330): Naqsh-e Jahan Square, 560 m long, is a pin at zoom 10.75
 * and its outline from zoom 11; the Øresund Bridge is its 8 km line. The two
 * hand over at one zoom, read off the feature on both sides: the pin's layers
 * keep a feature only below its `untilZoom` (`UNTIL_ITS_GROUND`), and these keep
 * one only from its `fromZoom`. A place doubles in size within one zoom, and
 * MapLibre evaluates a zoom in a filter at the tile's whole zoom, so both sides
 * compare with the quarter the view is at (`VIEW_ZOOM`): they switch at the same
 * step and the place is never both or neither, whichever way the view came.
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
import { BARE_EDGE, ofEach } from '../../constants/paintPattern';
import { GROUND, OPEN_CASING, OPEN_PLACE } from '../../theme/tokens';

/** The source a place's ground is drawn from. */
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
export const LAYER_GROUND_LINE = 'exp-ground-line';
const LAYER_GROUND_SELECTED_LINE = 'exp-ground-selected-line';

/**
 * The layers a click or a hover on a place's ground answers on: inside the
 * outline, and on a street's band, the open street's included. The other
 * layers are drawn with them and answer nothing of their own.
 */
export const GROUND_LAYERS = [LAYER_GROUND_FILL, LAYER_GROUND_LINE, LAYER_GROUND_SELECTED_LINE] as const;

/** The map's own number its places are drawn by: the camera's zoom down to a quarter, kept by `useDrawnZoom`. */
export const DRAWN_ZOOM_STATE = 'drawnZoom';
/** That number for a filter; the tile's whole zoom on a map that keeps none, which draws no place as its ground. */
const VIEW_ZOOM: ExpressionSpecification = ['number', ['global-state', DRAWN_ZOOM_STATE], ['zoom']];

/**
 * A pin is drawn while the place it stands for is not yet drawn as itself: a
 * pin of a place with no ground carries no `untilZoom` and is drawn at every
 * zoom.
 */
export const UNTIL_ITS_GROUND: ExpressionSpecification = [
  'any', ['!', ['has', 'untilZoom']], ['<', VIEW_ZOOM, ['get', 'untilZoom']],
];

/** A place's ground is drawn from its zoom on. */
const FROM_ITS_ZOOM: ExpressionSpecification = ['>=', VIEW_ZOOM, ['get', 'fromZoom']];
/** An area's outline. */
const AN_OUTLINE: ExpressionSpecification = ['all', ['==', ['get', 'shape'], 'area'], FROM_ITS_ZOOM];
const A_LINE: ExpressionSpecification = ['all', ['==', ['get', 'shape'], 'line'], FROM_ITS_ZOOM];

/**
 * From here in a city is read street by street, about 3 m of ground to a pixel
 * in Vienna: a street is an ochre band over the street itself, and every area
 * has its edge. Farther out a street and a small square are both soft (#3738).
 */
const NEAR = 14;

/**
 * The selected place, marked on its own outline or line (#2763). From its zoom
 * the place is its ground and has no pin, so the selection's ring has nothing
 * to stand on (`sceneHighlightRingLayer` stops there, as the pin does): the
 * ground itself is drawn as open, and over its neighbours.
 */
const SELECTED: ExpressionSpecification = ['==', ['get', 'selected'], true];

/**
 * The place the pointer is on, or whose row in the list is hovered (#2772):
 * drawn stronger where it lies, with no ring at its centre. A feature state
 * rather than a property, so a hover writes one flag to the map and rebuilds no
 * source (`markHoveredGround`).
 */
export const HOVERED: ExpressionSpecification = ['boolean', ['feature-state', 'hovered'], false];

/**
 * A place the traveller has been to. Beside its green it has a mark for a
 * reader who sees none: an edge twice as thick, or a line along a street's band.
 */
const IS_BEEN: ExpressionSpecification = ['==', ['get', 'been'], true];

/**
 * A square still small on screen from afar, its longer side under about 60 pixels: a
 * tone without an edge, as a street is a soft band there, since a fine line
 * round so few pixels of a ragged square reads as a scribble. One the traveller
 * has been to keeps its edge, which is what tells it.
 */
const IS_SOFT: ExpressionSpecification = [
  'all', ['<', ['zoom'], NEAR], ['<', VIEW_ZOOM, ['+', ['get', 'fromZoom'], 2]], ['!', IS_BEEN], ['!', SELECTED],
];

/**
 * The order outlines are drawn in, within a layer: the selected place on top,
 * and otherwise the smaller over the larger, so the Villa dei Misteri's outline
 * stays readable inside Pompeii's (ADR-0242).
 */
const SMALLER_ABOVE: ExpressionSpecification = ['case', SELECTED, 1, ['-', ['get', 'size']]];

const COLOR: ExpressionSpecification = ['get', 'color'];
/**
 * Round where a line turns and cut square where it ends: a street that forks is
 * several pieces, and round ends over one another are a dark blot on a band
 * that is seen through.
 */
const ROUND_TURNS = { 'line-join': 'round' } as const;

/**
 * How the open place's outline is drawn, here and where a place drawn as a pin
 * shows its extent (`layers.ts`): a light tone, and an edge between two pale
 * lines, as a pin stands on a white ring.
 */
export const OPEN_TONE = 0.24;
export const OPEN_EDGE = { 'line-color': COLOR, 'line-width': ofEach(2), 'line-opacity': ofEach(1) };
export const OPEN_EDGE_CASING = { 'line-color': OPEN_CASING, 'line-width': 1, 'line-gap-width': 2 };

/**
 * What follows the width of a street's band: 4 px from afar, then about as wide
 * as the map draws a main street. It widens where it turns ochre and not on the
 * way there: a brown band of 7 px lies on a city like a stain.
 */
const alongBand = (at: (width: number) => number | ExpressionSpecification): ExpressionSpecification => [
  'step', ['zoom'], at(4), NEAR, at(8), NEAR + 1, at(10), NEAR + 2, at(12),
];
const BAND = alongBand(width => width);

/**
 * The light tone inside an outline, faint enough that the map's own names are
 * read inside Pompeii; stronger under the pointer. The colour rides on the
 * feature, as a pin's does.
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
    ...BARE_EDGE,
    'fill-color': COLOR,
    'fill-opacity': ['case', HOVERED, 0.36, SELECTED, OPEN_TONE, IS_BEEN, 0.28, 0.18],
  },
};

/** What a small square has from afar in place of an edge: more of its tone, so it is as strong as a street's band beside it. */
export const groundSoftLayer: FillLayerSpecification = {
  id: 'exp-ground-soft',
  type: 'fill',
  source: SOURCE_GROUND,
  filter: ['all', AN_OUTLINE, IS_SOFT],
  paint: {
    ...BARE_EDGE,
    'fill-color': COLOR,
    'fill-opacity': ofEach(0.18),
  },
};

/** The outline's edge, the fine line that says where the square ends; thicker where the traveller has been. */
export const groundEdgeLayer: LineLayerSpecification = {
  id: 'exp-ground-edge',
  type: 'line',
  source: SOURCE_GROUND,
  filter: ['all', AN_OUTLINE, ['!', IS_SOFT], ['!', SELECTED]],
  layout: {
    ...ROUND_TURNS,
    'line-sort-key': SMALLER_ABOVE,
  },
  paint: {
    'line-color': COLOR,
    'line-width': ['case', IS_BEEN, ['case', HOVERED, 3, 2], ['case', HOVERED, 2, 1]],
    'line-opacity': ofEach(1),
  },
};

/**
 * A street: a soft pale band from afar, and from close by a quiet ochre one
 * over the street itself, see-through so the street's name is read under it;
 * stronger under the pointer.
 */
export const groundLineLayer: LineLayerSpecification = {
  id: LAYER_GROUND_LINE,
  type: 'line',
  source: SOURCE_GROUND,
  filter: ['all', A_LINE, ['!', SELECTED]],
  layout: ROUND_TURNS,
  paint: {
    'line-color': ['step', ['zoom'], COLOR, NEAR, ['get', 'nearColor']],
    'line-width': BAND,
    'line-opacity': ['step', ['zoom'], ['case', HOVERED, 0.6, 0.32], NEAR, ['case', HOVERED, 0.7, 0.42]],
  },
};

/**
 * The line of a street the traveller has been to: along the middle of its band
 * from afar, and from close by along both its sides, since the street's name
 * lies in the middle there.
 */
export const groundBeenLineLayer: LineLayerSpecification = {
  id: 'exp-ground-been-line',
  type: 'line',
  source: SOURCE_GROUND,
  filter: ['all', A_LINE, IS_BEEN, ['!', SELECTED]],
  layout: ROUND_TURNS,
  paint: {
    'line-color': COLOR,
    'line-width': 1.25,
    'line-gap-width': alongBand(width => (width > 4 ? width : 0)),
  },
};

/**
 * The open place, over every other stroke: its edge or its band between two
 * pale lines, which tell it from a green place to a reader who sees no red.
 * Layers of their own, since a sort key orders features within one layer only,
 * and an open square's edge would otherwise lie under a street that crosses it.
 */
export const groundSelectedCasingLayer: LineLayerSpecification = {
  id: 'exp-ground-selected-casing',
  type: 'line',
  source: SOURCE_GROUND,
  filter: ['all', FROM_ITS_ZOOM, SELECTED],
  layout: ROUND_TURNS,
  paint: {
    ...OPEN_EDGE_CASING,
    'line-gap-width': alongBand(width => ['case', ['==', ['get', 'shape'], 'line'], width, OPEN_EDGE_CASING['line-gap-width']]),
  },
};

export const groundSelectedEdgeLayer: LineLayerSpecification = {
  id: 'exp-ground-selected-edge',
  type: 'line',
  source: SOURCE_GROUND,
  filter: ['all', AN_OUTLINE, SELECTED],
  layout: ROUND_TURNS,
  paint: OPEN_EDGE,
};

export const groundSelectedLineLayer: LineLayerSpecification = {
  id: LAYER_GROUND_SELECTED_LINE,
  type: 'line',
  source: SOURCE_GROUND,
  filter: ['all', A_LINE, SELECTED],
  layout: ROUND_TURNS,
  paint: {
    'line-color': COLOR,
    'line-width': BAND,
    // From close by the street's name is read under it: at 0.7 Kärntner Straße's was not.
    'line-opacity': ['step', ['zoom'], 0.85, NEAR, 0.5],
  },
};

/**
 * A place's ground, bottom to top: the areas, the streets, then the open place.
 * The map adds these before the pins, so a place standing on the edge of a
 * square keeps its pin over the outline.
 */
export const GROUND_ORDER = [
  groundFillLayer, groundSoftLayer, groundEdgeLayer, groundLineLayer, groundBeenLineLayer,
  groundSelectedCasingLayer, groundSelectedEdgeLayer, groundSelectedLineLayer,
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
 * line, keyed by the place (`GROUND_PROMOTE_ID`). Each says whether it is
 * selected and whether the traveller has been there, which is what draws it so,
 * and carries its size, which orders the places under the pointer. While the map shows one person's places,
 * `chosen` are their ids, and each ground says whether it is one of them (`onePerson.ts`).
 */
export function buildGroundFeatures(
  places: ReadonlyArray<GroundedPlace>,
  selectedExperienceId: number | null = null,
  { mode = 'light', isBeen = () => false, chosen }: { mode?: keyof typeof GROUND; isBeen?: (placeId: number) => boolean; chosen?: ReadonlySet<number> } = {},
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
        // A street's colour from close by, which an area never takes.
        nearColor: isSelected(place) || isBeen(place.placeId) ? colorOf(place) : GROUND[mode].street,
        been: isBeen(place.placeId),
        shape: place.ground.shape,
        fromZoom: place.ground.shape_min_zoom,
        // The Commons file an outline is from, for its credit (`GroundCredit`); none on OpenStreetMap's.
        ...(place.ground.commons ? { commonsFile: place.ground.commons.file, commonsLicence: place.ground.commons.licence } : {}),
        selected: isSelected(place),
        size: groundSize(place.ground.geometry),
        ...(chosen ? { chosen: [place.placeId, place.experienceId, ...(place.alsoOf ?? [])].some(id => chosen.has(id)) } : {}),
      },
    })),
  };
}
