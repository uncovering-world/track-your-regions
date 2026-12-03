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
 * Declarations and a pure builder, below `scene.ts` in the import graph: the
 * scene's pins read the filter from here and nothing here reads the scene.
 */

import type {
  ExpressionSpecification, FillLayerSpecification, LineLayerSpecification, SymbolLayerSpecification,
} from 'maplibre-gl';
import type { DrawnGround } from '../../api/experiences';

/** The source both maps draw a place's ground from. */
export const SOURCE_GROUND = 'exp-ground';

export const LAYER_GROUND_FILL = 'exp-ground-fill';
export const LAYER_GROUND_EDGE = 'exp-ground-edge';
export const LAYER_GROUND_LINE = 'exp-ground-line';
const LAYER_GROUND_SELECTED_EDGE = 'exp-ground-selected-edge';
const LAYER_GROUND_SELECTED_LINE = 'exp-ground-selected-line';
const LAYER_GROUND_AREA_NAME = 'exp-ground-area-name';
const LAYER_GROUND_LINE_NAME = 'exp-ground-line-name';

/**
 * The layers a click or a hover on a place's ground answers on: inside the
 * outline, and on the line, the selected line's wider stroke included. The
 * edges and the names are drawn over them and answer nothing of their own.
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
const AN_AREA: ExpressionSpecification = ['all', ['==', ['get', 'shape'], 'area'], FROM_ITS_ZOOM];
/**
 * An outline: an area's, and a serial object's drawn under its parts' pins
 * (ADR-0239), which is washed and edged the same and carries no name of its
 * own, since it has no pin to hang one under and each of its parts' pins is
 * named.
 */
const AN_OUTLINE: ExpressionSpecification = ['all', ['in', ['get', 'shape'], ['literal', ['area', 'none']]], FROM_ITS_ZOOM];
const A_LINE: ExpressionSpecification = ['all', ['==', ['get', 'shape'], 'line'], FROM_ITS_ZOOM];

/**
 * The selected place, marked on its own outline or line (#2763). From its zoom
 * the place is its ground and has no pin, so the selection's ring has nothing
 * to stand on (`sceneHighlightRingLayer` stops there, as the pin does): the
 * ground itself is drawn stronger, and over its neighbours.
 */
const SELECTED: ExpressionSpecification = ['==', ['get', 'selected'], true];

/**
 * The wash inside an outline: the kind's colour at 15 %, the figure the extent
 * of an archaeology site is drawn at (`layers.ts`), where 30 % hid the basemap's
 * own names inside Pompeii; the selected square at 30 %, which still leaves
 * the basemap's streets readable through it, over an outline it overlaps. The
 * colour rides on the feature, as a pin's does.
 */
export const groundFillLayer: FillLayerSpecification = {
  id: LAYER_GROUND_FILL,
  type: 'fill',
  source: SOURCE_GROUND,
  filter: AN_OUTLINE,
  layout: {
    'fill-sort-key': ['case', SELECTED, 1, 0],
  },
  paint: {
    'fill-color': ['get', 'color'],
    'fill-opacity': ['case', SELECTED, 0.3, 0.15],
  },
};

/** The outline's edge, 2 px: what says where the square ends. */
export const groundEdgeLayer: LineLayerSpecification = {
  id: LAYER_GROUND_EDGE,
  type: 'line',
  source: SOURCE_GROUND,
  filter: AN_OUTLINE,
  paint: {
    'line-color': ['get', 'color'],
    'line-width': 2,
    'line-opacity': 0.9,
  },
};

/** A line, 5 px with round ends, wide enough to take a pointer and read as the bridge rather than a road. */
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
    'line-width': 5,
    'line-opacity': 0.9,
  },
};

/**
 * The selected outline's edge at 4 px and the selected line at 8 px, drawn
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
    'line-width': 8,
  },
};

/**
 * The name, in the kind's colour over a white halo, as the mock draws it. Only
 * fonts the glyph server holds: a font it lacks stalls the whole source
 * (`docs/tech/maplibre-patterns.md` § Glyph and font gotchas).
 */
const NAME_PAINT: SymbolLayerSpecification['paint'] = {
  'text-color': ['get', 'color'],
  'text-halo-color': '#ffffff',
  'text-halo-width': 1.5,
};
const NAME_FONT = ['Open Sans Semibold'];

/**
 * An area's name, at its pin, which stands on the outline's surface. Read off
 * a point of its own rather than the polygon: the source cuts a polygon at
 * every tile edge, and a name placed per piece was written once per tile the
 * square crosses.
 */
export const groundAreaNameLayer: SymbolLayerSpecification = {
  id: LAYER_GROUND_AREA_NAME,
  type: 'symbol',
  source: SOURCE_GROUND,
  filter: ['all', AN_AREA, ['==', ['geometry-type'], 'Point']],
  layout: {
    'text-field': ['get', 'name'],
    'text-font': NAME_FONT,
    'text-size': 13,
    'text-max-width': 8,
    // Just under the pin, so the hover's ring there leaves its name readable.
    'text-anchor': 'top',
    'text-offset': [0, 0.9],
  },
  paint: NAME_PAINT,
};

/** A line's name, along the line, set above it so the stroke stays readable. */
export const groundLineNameLayer: SymbolLayerSpecification = {
  id: LAYER_GROUND_LINE_NAME,
  type: 'symbol',
  source: SOURCE_GROUND,
  filter: A_LINE,
  layout: {
    'symbol-placement': 'line',
    'text-field': ['get', 'name'],
    'text-font': NAME_FONT,
    'text-size': 14,
    'text-offset': [0, -1],
  },
  paint: NAME_PAINT,
};

/**
 * A place's ground, bottom to top: the wash, the edge, the line, the selected
 * place's edge or line, then the names. Both maps add these before the pins, so a place standing on the edge
 * of a square keeps its pin over the outline.
 */
export const GROUND_ORDER = [
  groundFillLayer, groundEdgeLayer, groundLineLayer, groundSelectedEdgeLayer, groundSelectedLineLayer,
  groundAreaNameLayer, groundLineNameLayer,
] as const;

/** A place drawn as its ground: which place, its name, the colour its pin takes, and its ground. */
export interface GroundedPlace {
  experienceId: number;
  name: string;
  color: string;
  ground: DrawnGround;
}

/**
 * The ground source's payload: one feature per place drawn as its outline or
 * line, and for an area a point at its pin that carries its name. A serial
 * object's outline is drawn without one (`AN_OUTLINE`). The selected place's
 * features say so, which is what draws it stronger.
 */
export function buildGroundFeatures(
  places: ReadonlyArray<GroundedPlace>,
  selectedExperienceId: number | null = null,
): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: places.flatMap(place => {
      const properties = {
        experienceId: place.experienceId,
        name: place.name,
        color: place.color,
        shape: place.ground.shape,
        fromZoom: place.ground.shape_min_zoom,
        selected: place.experienceId === selectedExperienceId,
      };
      const ground = { type: 'Feature' as const, geometry: place.ground.geometry as GeoJSON.Geometry, properties };
      const { pin } = place.ground;
      if (place.ground.shape !== 'area' || !pin) return [ground];
      const label = { type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: pin }, properties };
      return [ground, label];
    }),
  };
}
