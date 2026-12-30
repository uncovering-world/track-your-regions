/**
 * Layer style configurations for RegionMapVT.
 *
 * Paint/layout config objects as factory functions taking selectedId.
 *
 * Priority: selected > hovered > visited > default, except the fill of a
 * counted region, which a hover does not lighten: the hover shows in the
 * outline. Selected must always be the most prominent region on the map,
 * even when siblings are hovered.
 *
 * A region the traveller has been to reads by its `visited` feature state
 * (`useMapFeatureState`, ADR-0219 decisions 3 to 5 and 9, ADR-0350): `counted`,
 * a pale watercolour with a band along the border (Toscana); `holds`, the
 * border alone (Italy above it); or `somewhere`, a faint even fill with the
 * same outline (France ticked as a whole, or Europe holding the Øresund
 * Bridge, whose side is not said). The watercolour is `CountedWash`'s, since
 * MapLibre cannot drive `fill-pattern` from a feature state. The list's row and the hover box say the same in words, so
 * no legend is needed.
 *
 * No region wears the colour its world view gave it in the editor: on this map a
 * colour says "I was here" (ADR-0314), and the rest is ink and a quiet border.
 */

import type { ExpressionSpecification, FillLayerSpecification, LineLayerSpecification } from 'maplibre-gl';
import { MAP, type MapTokens } from '../../theme/tokens';
import { BARE_EDGE } from '../../constants/paintPattern';

type FillPaint = FillLayerSpecification['paint'];
type LinePaint = LineLayerSpecification['paint'];

/** The traveller's visit counts in the region. */
const COUNTED: ExpressionSpecification = ['==', ['feature-state', 'visited'], 'counted'];
/** The traveller was somewhere in the region and has not said where on the counting layer. */
const SOMEWHERE: ExpressionSpecification = ['==', ['feature-state', 'visited'], 'somewhere'];
/** A visited region lies under this one, which is not itself what was visited (`visitPaint.ts`). */
const HOLDS: ExpressionSpecification = ['==', ['feature-state', 'visited'], 'holds'];
/** Any of them: the traveller has been in the region. */
const VISITED: ExpressionSpecification = ['any', COUNTED, SOMEWHERE, HOLDS];

/** Nothing to see, and still a fill the pointer finds. */
const UNTINTED = 0;

export interface ExploringParams {
  active: boolean;
  hasSubregions: boolean;
}

/**
 * How strong a visit's flat fill is, `counted` for a hull alone. With no region open the heat of all the places lies on the land,
 * whose reds turn a light green to brown, so the fill is stronger there (ADR-0333).
 */
const visitFill = (overShading: boolean) =>
  (overShading ? { counted: 0.35, somewhere: 0.12 } : { counted: 0.19, somewhere: 0.07 });

/** How strong the band along a counted region's border is. */
const COUNTED_BAND = 0.5;

/** A hull's fill beside a region's own: lighter, since it covers the water between islands too. */
const HULL_SHARE = 0.8;

/**
 * Hull fill paint (for regions using hull geometries)
 */
export function hullFillPaint(selectedId: number | undefined, c: MapTokens = MAP.light): FillPaint {
  const fill = visitFill(selectedId === undefined);
  return {
    ...BARE_EDGE,
    'fill-color': [
      'case',
      // A visit keeps its green on the open region too: the outline says which one is open.
      VISITED,
      c.been,
      ['==', ['id'], selectedId ?? -1],
      c.ink,
      c.border,
    ],
    'fill-opacity': [
      'case',
      COUNTED,
      HULL_SHARE * fill.counted,
      // The ground under the open region reads as it is; its outline says it is open
      ['==', ['id'], selectedId ?? -1],
      UNTINTED,
      // Hover on another region
      ['boolean', ['feature-state', 'hovered'], false],
      0.12,
      SOMEWHERE,
      HULL_SHARE * fill.somewhere,
      UNTINTED,
    ],
  };
}

/**
 * Regular region fill paint. A counted region is not filled here, hovered or not: the watercolour of `CountedWash` lies on it.
 */
export function regionFillPaint(selectedId: number | undefined, c: MapTokens = MAP.light): FillPaint {
  const fill = visitFill(selectedId === undefined);
  return {
    ...BARE_EDGE,
    'fill-color': [
      'case',
      // A visit keeps its green on the open region too: the outline says which one is open.
      VISITED,
      c.been,
      ['==', ['id'], selectedId ?? -1],
      c.ink,
      c.border,
    ],
    'fill-opacity': [
      'case',
      COUNTED,
      UNTINTED,
      // The ground under the open region reads as it is; its outline says it is open
      ['==', ['id'], selectedId ?? -1],
      UNTINTED,
      // Hover on another region
      ['boolean', ['feature-state', 'hovered'], false],
      0.16,
      // Somewhere in it: light, its green outline saying "been here"
      SOMEWHERE,
      fill.somewhere,
      UNTINTED,
    ],
  };
}

const FAR = 3.5;
const NEAR = 4.7;
const BAND_WIDTH: ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], 2, 1.2, FAR, 1.3, NEAR, 3.4, 6, 4.5];
const BAND_BLUR: ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], FAR, 0.2, NEAR, 0.8];
const bandColour = (c: MapTokens): ExpressionSpecification => ['interpolate', ['linear'], ['zoom'], FAR, c.been, NEAR, c.wash];
const bandOpacity = (of: (counted: number) => number | ExpressionSpecification): ExpressionSpecification =>
  ['interpolate', ['linear'], ['zoom'], FAR, of(0.9), NEAR, of(COUNTED_BAND)];

/**
 * A deeper band of the visit's green along its border, as an atlas tints a country's edge: the
 * fill inside can then stay light enough for the relief. It lies on the border, not inside it: moved
 * in by half its width it would turn every islet narrower than that into a star. A visited region only,
 * since round every country the bands of a fjord coast or an archipelago run together into blots.
 *
 * On a continent or the globe a small region is little but its border, so there the band is a thin sharp
 * line of the deeper green, and by the zoom of a country it has widened into the wash (#3695).
 */
export const visitedBandPaint = (c: MapTokens = MAP.light): LinePaint => ({
  'line-color': bandColour(c),
  'line-width': BAND_WIDTH,
  'line-blur': BAND_BLUR,
  'line-opacity': bandOpacity(counted => ['case', COUNTED, counted, ['any', SOMEWHERE, HOLDS], 0.24, 0]),
});

/** The name the map asks for the watercolour's picture by, one for each theme's pigment. */
const washName = (c: MapTokens) => `wash-${c.wash}`;

/** The pigment a picture's name asks for, or nothing where it is no watercolour's. */
export const pigmentOf = (name: string) => /^wash-(#[0-9a-f]{6})$/.exec(name)?.[1];

/** The watercolour over a counted region: thicker where the shading of the places lies under it. */
export const countedWashPaint = (overShading: boolean, c: MapTokens = MAP.light): FillPaint => ({
  ...BARE_EDGE, 'fill-pattern': washName(c), 'fill-opacity': overShading ? 0.42 : 0.22,
});

/** The fill of a counted region known by its hull alone and drawn from tiles of its own, as `hullFillPaint` fills one of the open level. */
export const countedHullPaint = (overShading: boolean, c: MapTokens = MAP.light): FillPaint => ({
  ...BARE_EDGE, 'fill-color': c.been, 'fill-opacity': HULL_SHARE * visitFill(overShading).counted,
});

/** The band of a counted region drawn from tiles of its own, as `visitedBandPaint` draws one of the open level. */
export const countedBandPaint = (c: MapTokens = MAP.light): LinePaint => ({
  'line-color': bandColour(c), 'line-width': BAND_WIDTH, 'line-blur': BAND_BLUR, 'line-opacity': bandOpacity(counted => counted),
});

/** The edge of bare land under that band on the map of the world, without which the band is lost where the shading is deepest. */
export const visitedEdgePaint = (c: MapTokens = MAP.light): LinePaint => ({
  'line-color': c.land, 'line-width': 3, 'line-opacity': ['interpolate', ['linear'], ['zoom'], FAR, ['case', COUNTED, 0.9, 0], NEAR, 0],
});

/** How strong a border is, `rest` being one nothing is said about. */
const lineOpacity = (rest: number, selectedId = -1): ExpressionSpecification => [
  'case', ['==', ['id'], selectedId], 0.75, ['boolean', ['feature-state', 'hovered'], false], 0.8, VISITED, 0.5, rest,
];

/**
 * One value for every region, still asked of each. The paint it takes turns with asks what is hovered and
 * visited, and MapLibre throws in the middle of a frame where such a state changes before the tiles are
 * rebuilt for a plain value (`updatePaintArray` evaluates what is no expression).
 */
const alike = (value: string | number): ExpressionSpecification => ['case', ['boolean', ['feature-state', 'hovered'], false], value, value];

/**
 * Shared outline paint logic for both region and hull outlines.
 * Selected region always dominates; hovered siblings are visible but subordinate.
 */
function outlinePaint(
  selectedId: number | undefined,
  exploring?: ExploringParams,
  c: MapTokens = MAP.light,
): LinePaint {
  if (exploring?.active) {
    const isSelected = ['==', ['id'], selectedId ?? -1] as ExpressionSpecification;
    if (exploring.hasSubregions) {
      // Non-leaf: children collectively form parent border — show all
      return {
        'line-color': alike(c.ink),
        'line-width': alike(1.5),
        'line-opacity': alike(0.6),
      };
    }
    // Leaf: only the selected region outline is visible
    return {
      'line-color': alike(c.ink),
      'line-width': ['case', isSelected, 1.8, 0] as ExpressionSpecification,
      'line-opacity': ['case', isSelected, 0.75, 0] as ExpressionSpecification,
    };
  }

  // With a region open the lines part the regions its list names, Toscana from Lazio, so they are
  // drawn to be read. Over the whole world they are the map's own grain, and stay under everything.
  // Two neighbours each draw the border between them, so it reads twice as strong as a coast,
  // which the ground draws already.
  return {
    'line-color': [
      'case',
      // Selected checked first — always prominent
      ['==', ['id'], selectedId ?? -1],
      c.ink,
      ['boolean', ['feature-state', 'hovered'], false],
      c.ink,
      VISITED,
      c.been,
      c.border,
    ],
    'line-width': [
      'case',
      // Selected gets thickest border
      ['==', ['id'], selectedId ?? -1],
      2,
      ['boolean', ['feature-state', 'hovered'], false],
      1.5,
      VISITED,
      1.2,
      selectedId !== undefined ? 1.5 : 0.6,
    ],
    'line-blur': 0.5,
    'line-opacity': selectedId !== undefined ? lineOpacity(0.36, selectedId) : ['interpolate', ['linear'], ['zoom'], 3, lineOpacity(0), 5, lineOpacity(0.35)],
  };
}

/**
 * Region outline paint — normal and exploration modes.
 * In exploration mode, shows a visible neutral border for geographic context.
 */
export function regionOutlinePaint(
  selectedId: number | undefined,
  exploring?: ExploringParams,
  c: MapTokens = MAP.light,
): LinePaint {
  return outlinePaint(selectedId, exploring, c);
}

/**
 * Hull outline paint (for hull region boundaries).
 * Mirrors regionOutlinePaint logic for hull features.
 */
export function hullOutlinePaint(
  selectedId: number | undefined,
  exploring?: ExploringParams,
  c: MapTokens = MAP.light,
): LinePaint {
  return outlinePaint(selectedId, exploring, c);
}

/**
 * Sibling context fill paint (dimmed background behind children tiles)
 */
export function contextFillPaint(selectedId: number | undefined, c: MapTokens = MAP.light): FillPaint {
  return {
    ...BARE_EDGE,
    'fill-color': alike(c.land),
    'fill-opacity': [
      'case',
      // What the open region lies in keeps the ground as it is
      ['==', ['id'], selectedId ?? -1],
      UNTINTED,
      ['boolean', ['feature-state', 'hovered'], false],
      0.2,
      // Its neighbours stand back under a wash of paper
      0.5,
    ],
  };
}

/**
 * Sibling context outline paint (thin border behind children tiles)
 */
export function contextOutlinePaint(selectedId: number | undefined, c: MapTokens = MAP.light): LinePaint {
  const isSelected: ExpressionSpecification = ['==', ['id'], selectedId ?? -1];
  const isHovered: ExpressionSpecification = ['boolean', ['feature-state', 'hovered'], false];
  return {
    'line-color': ['case', isHovered, c.ink, c.border],
    'line-width': ['case', isSelected, 2.2, isHovered, 1.5, 0.8],
    // Wider than a province's border and faint, so a country's stands out on land and its coast stays one line
    'line-opacity': ['case', isSelected, 0.28, isHovered, 0.5, 0.3],
  };
}

/**
 * Island fill paint (hull region detail boundaries)
 */
export const islandFillPaint = (c: MapTokens = MAP.light): FillPaint => ({
  ...BARE_EDGE,
  'fill-color': c.border,
  'fill-opacity': 0.06,
});

/**
 * Island outline paint
 */
export const islandOutlinePaint = (c: MapTokens = MAP.light): LinePaint => ({
  'line-color': c.border,
  'line-width': 0.5,
  'line-opacity': 0.5,
});

const SHOWN_IF_HOVERED: ExpressionSpecification = ['case', ['boolean', ['feature-state', 'hovered'], false], 1, 0];

/**
 * Root region border paint (hover-only overlay at root level)
 */
export const rootRegionBorderPaint = (c: MapTokens = MAP.light): LinePaint => ({
  'line-color': [
    'case',
    ['boolean', ['feature-state', 'hovered'], false],
    c.ink,
    'transparent',  // Invisible when not hovered
  ],
  'line-width': [
    'case',
    ['boolean', ['feature-state', 'hovered'], false],
    2.5,
    0,
  ],
  // Written over the zoom, though it hangs on none, as the regions' lines on the same map are: they share a drawing program.
  'line-opacity': ['interpolate', ['linear'], ['zoom'], 0, SHOWN_IF_HOVERED, 1, SHOWN_IF_HOVERED],
});
