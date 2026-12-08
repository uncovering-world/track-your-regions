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
 * (`useMapFeatureState`, ADR-0219 decisions 3 to 5 and 9): `counted`, a strong
 * emerald fill (Toscana, and Italy and Europe above it), or `somewhere`, a
 * light one with the same emerald outline (France ticked as a whole, or
 * Europe holding the Øresund Bridge, whose side is not said). Light rather
 * than hatched: MapLibre cannot drive `fill-pattern` or `line-dasharray` from
 * a feature state. The list's row and the hover box say the same in words, so
 * no legend is needed.
 */

import type { ExpressionSpecification, FillLayerSpecification, LineLayerSpecification } from 'maplibre-gl';

type FillPaint = FillLayerSpecification['paint'];
type LinePaint = LineLayerSpecification['paint'];

/** The traveller's visit counts in the region. */
const COUNTED: ExpressionSpecification = ['==', ['feature-state', 'visited'], 'counted'];
/** The traveller was somewhere in the region and has not said where on the counting layer. */
const SOMEWHERE: ExpressionSpecification = ['==', ['feature-state', 'visited'], 'somewhere'];
/** Either: the traveller has been in the region. */
const VISITED: ExpressionSpecification = ['any', COUNTED, SOMEWHERE];

export interface ExploringParams {
  active: boolean;
  hasSubregions: boolean;
}

/**
 * Hull fill paint (for regions using hull geometries)
 */
export function hullFillPaint(selectedId: number | undefined): FillPaint {
  return {
    'fill-color': [
      'case',
      ['==', ['id'], selectedId ?? -1],
      '#6366f1', // Indigo for selected
      VISITED,
      '#10b981', // Emerald for visited
      ['has', 'color'],
      ['coalesce', ['get', 'color'], '#6366f1'],
      '#6366f1',
    ],
    'fill-opacity': [
      'case',
      // Selected always wins — strongest fill
      ['==', ['id'], selectedId ?? -1],
      0.18,
      COUNTED,
      0.36,
      // Hover on non-selected — below selected
      ['boolean', ['feature-state', 'hovered'], false],
      0.12,
      SOMEWHERE,
      0.10,
      0.04,
    ],
  };
}

/**
 * Regular region fill paint
 */
export function regionFillPaint(selectedId: number | undefined): FillPaint {
  return {
    'fill-color': [
      'case',
      ['==', ['id'], selectedId ?? -1],
      '#6366f1', // Indigo for selected
      VISITED,
      '#10b981', // Emerald for visited
      ['has', 'color'],
      ['coalesce', ['get', 'color'], '#6366f1'],
      '#6366f1',
    ],
    'fill-opacity': [
      'case',
      // Selected always wins — strongest fill
      ['==', ['id'], selectedId ?? -1],
      0.22,
      // Counted reads strong, hovered or not: told apart from somewhere at a glance
      COUNTED,
      0.48,
      // Hover on non-selected — noticeably below selected
      ['boolean', ['feature-state', 'hovered'], false],
      0.16,
      // Somewhere in it: light, its emerald outline saying "been here"
      SOMEWHERE,
      0.14,
      0.08,
    ],
  };
}

/**
 * Shared outline paint logic for both region and hull outlines.
 * Selected region always dominates; hovered siblings are visible but subordinate.
 */
function outlinePaint(
  selectedId: number | undefined,
  exploring?: ExploringParams,
): LinePaint {
  if (exploring?.active) {
    const isSelected = ['==', ['id'], selectedId ?? -1] as ExpressionSpecification;
    if (exploring.hasSubregions) {
      // Non-leaf: children collectively form parent border — show all
      return {
        'line-color': '#475569',
        'line-width': 1.5,
        'line-opacity': 0.6,
      };
    }
    // Leaf: only the selected region outline is visible
    return {
      'line-color': '#475569',
      'line-width': ['case', isSelected, 2.5, 0] as ExpressionSpecification,
      'line-opacity': ['case', isSelected, 0.85, 0] as ExpressionSpecification,
    };
  }

  return {
    'line-color': [
      'case',
      // Selected checked first — always prominent
      ['==', ['id'], selectedId ?? -1],
      '#4f46e5', // Darker indigo for selected outline
      ['boolean', ['feature-state', 'hovered'], false],
      '#0ea5e9', // Sky blue for hover
      VISITED,
      '#059669', // Darker emerald for visited, counted or somewhere
      ['has', 'color'],
      ['coalesce', ['get', 'color'], '#6366f1'],
      '#6366f1',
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
      0.75,
    ],
    'line-opacity': [
      'case',
      ['==', ['id'], selectedId ?? -1],
      0.7,
      ['boolean', ['feature-state', 'hovered'], false],
      0.6,
      VISITED,
      0.6,
      0.35,
    ],
  };
}

/**
 * Region outline paint — normal and exploration modes.
 * In exploration mode, shows a visible neutral border for geographic context.
 */
export function regionOutlinePaint(
  selectedId: number | undefined,
  exploring?: ExploringParams,
): LinePaint {
  return outlinePaint(selectedId, exploring);
}

/**
 * Hull outline paint (for hull region boundaries).
 * Mirrors regionOutlinePaint logic for hull features.
 */
export function hullOutlinePaint(
  selectedId: number | undefined,
  exploring?: ExploringParams,
): LinePaint {
  return outlinePaint(selectedId, exploring);
}

/**
 * Sibling context fill paint (dimmed background behind children tiles)
 */
export function contextFillPaint(selectedId: number | undefined): FillPaint {
  return {
    'fill-color': [
      'case',
      ['==', ['id'], selectedId ?? -1],
      '#6366f1', // Indigo for the selected region
      ['has', 'color'],
      ['coalesce', ['get', 'color'], '#94a3b8'],
      '#94a3b8', // Slate for siblings
    ],
    'fill-opacity': [
      'case',
      // Selected: subtle "you are here" wash
      ['==', ['id'], selectedId ?? -1],
      0.10,
      // Hovered (non-selected): slightly stronger
      ['boolean', ['feature-state', 'hovered'], false],
      0.08,
      // Default siblings: barely visible
      0.03,
    ],
  };
}

/**
 * Sibling context outline paint (thin border behind children tiles)
 */
export function contextOutlinePaint(selectedId: number | undefined): LinePaint {
  return {
    'line-color': [
      'case',
      ['==', ['id'], selectedId ?? -1],
      '#6366f1', // Indigo for selected
      ['boolean', ['feature-state', 'hovered'], false],
      '#0ea5e9', // Sky blue for hovered
      '#94a3b8', // Slate for siblings
    ],
    'line-width': [
      'case',
      ['==', ['id'], selectedId ?? -1],
      1.5,
      ['boolean', ['feature-state', 'hovered'], false],
      1.5,
      0.5,
    ],
    'line-opacity': [
      'case',
      ['==', ['id'], selectedId ?? -1],
      0.5,
      ['boolean', ['feature-state', 'hovered'], false],
      0.5,
      0.2,
    ],
  };
}

/**
 * Island fill paint (hull region detail boundaries)
 */
export const islandFillPaint: FillPaint = {
  'fill-color': [
    'case',
    ['has', 'color'],
    ['coalesce', ['get', 'color'], '#6366f1'],
    '#6366f1',
  ],
  'fill-opacity': 0.06,
};

/**
 * Island outline paint
 */
export const islandOutlinePaint: LinePaint = {
  'line-color': [
    'case',
    ['has', 'color'],
    ['coalesce', ['get', 'color'], '#6366f1'],
    '#6366f1',
  ],
  'line-width': 0.5,
  'line-opacity': 0.5,
};

/**
 * Root region border paint (hover-only overlay at root level)
 */
export const rootRegionBorderPaint: LinePaint = {
  'line-color': [
    'case',
    ['boolean', ['feature-state', 'hovered'], false],
    '#0ea5e9',  // Sky blue on hover
    'transparent',  // Invisible when not hovered
  ],
  'line-width': [
    'case',
    ['boolean', ['feature-state', 'hovered'], false],
    2.5,
    0,
  ],
  'line-opacity': [
    'case',
    ['boolean', ['feature-state', 'hovered'], false],
    1,
    0,
  ],
};
