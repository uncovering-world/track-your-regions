import { describe, it, expect } from 'vitest';
import {
  countedBandPaint,
  countedWashPaint,
  pigmentOf,
  regionFillPaint,
  hullFillPaint,
  regionOutlinePaint,
  hullOutlinePaint,
  contextFillPaint,
  contextOutlinePaint,
  islandFillPaint,
  islandOutlinePaint,
  rootRegionBorderPaint,
  visitedBandPaint,
  visitedEdgePaint,
  type ExploringParams,
} from './layerStyles';
import { MAP } from '../../theme/tokens';

// ── Helpers ──────────────────────────────────────────────────────────
// MapLibre case expressions have the shape:
//   ['case', condition1, value1, condition2, value2, ..., fallback]
// These helpers extract the ordered values from the flat array form.

/** Extract numeric values from a MapLibre case expression (skipping conditions). */
function caseValues(expr: unknown): number[] {
  if (typeof expr === 'number') return [expr];
  if (!Array.isArray(expr) || expr[0] !== 'case') return [];
  // items after 'case': [cond1, val1, cond2, val2, ..., fallback]
  const items = expr.slice(1);
  const values: number[] = [];
  for (let i = 0; i < items.length; i++) {
    // conditions are arrays, values are numbers
    if (typeof items[i] === 'number') {
      values.push(items[i]);
    }
  }
  return values;
}

/** Extract string values from a MapLibre case expression. */
function caseStringValues(expr: unknown): string[] {
  if (typeof expr === 'string') return [expr];
  if (!Array.isArray(expr) || expr[0] !== 'case') return [];
  const items = expr.slice(1);
  const values: string[] = [];
  for (let i = 0; i < items.length; i++) {
    if (typeof items[i] === 'string') {
      values.push(items[i]);
    }
  }
  return values;
}

/** Find the condition-value pair that uses ['==', ['id'], selectedId] and return its paired value. */
function selectedValue(expr: unknown, selectedId: number): unknown {
  if (!Array.isArray(expr) || expr[0] !== 'case') return undefined;
  const items = expr.slice(1);
  for (let i = 0; i < items.length - 1; i += 2) {
    const cond = items[i];
    if (
      Array.isArray(cond) &&
      cond[0] === '==' &&
      JSON.stringify(cond[1]) === JSON.stringify(['id']) &&
      cond[2] === selectedId
    ) {
      return items[i + 1];
    }
  }
  return undefined;
}

/** Get the fallback (last element) of a case expression. */
function fallbackValue(expr: unknown): unknown {
  if (typeof expr === 'number' || typeof expr === 'string') return expr;
  if (!Array.isArray(expr) || expr[0] !== 'case') return undefined;
  return expr[expr.length - 1];
}

// ── regionFillPaint ──────────────────────────────────────────────────

describe('regionFillPaint', () => {
  const paint = regionFillPaint(42);

  it('uses ["id"] expression (not ["get","id"]) for selected matching', () => {
    const colorExpr = paint!['fill-color'] as unknown[];
    // Find the equality check — should be ['==', ['id'], 42]
    const hasIdExpr = JSON.stringify(colorExpr).includes(JSON.stringify(['==', ['id'], 42]));
    const hasGetIdExpr = JSON.stringify(colorExpr).includes(JSON.stringify(['==', ['get', 'id'], 42]));
    expect(hasIdExpr).toBe(true);
    expect(hasGetIdExpr).toBe(false);
  });

  it('selected fill is ink', () => {
    expect(selectedValue(paint!['fill-color'], 42)).toBe(MAP.light.ink);
  });

  it('leaves a counted region, hovered or not, to the watercolour and the open one to the ground', () => {
    // Order: counted, selected, hovered, somewhere, default
    expect(caseValues(paint!['fill-opacity'])).toEqual([0, 0, 0.16, 0.07, 0]);
    expect((paint!['fill-opacity'] as unknown[])[1]).toEqual(['==', ['feature-state', 'visited'], 'counted']);
  });

  it('keeps the green of a visit on the open region (ADR-0314)', () => {
    const colours = JSON.stringify(paint!['fill-color']);
    expect(colours.indexOf(MAP.light.been)).toBeLessThan(colours.indexOf(MAP.light.ink));
  });

  it('fills a region visited somewhere lightly, in the green of a visit (#2653)', () => {
    const [, , , somewhere, def] = caseValues(paint!['fill-opacity']);
    expect(somewhere).toBeGreaterThan(def);
    expect(JSON.stringify(paint!['fill-opacity'])).toContain('["==",["feature-state","visited"],"somewhere"]');
    expect(JSON.stringify(paint!['fill-color'])).toContain('["any",["==",["feature-state","visited"],"counted"],["==",["feature-state","visited"],"somewhere"],["==",["feature-state","visited"],"holds"]],' + JSON.stringify(MAP.light.been));
  });

  it('uses -1 as fallback selectedId when undefined', () => {
    const paint2 = regionFillPaint(undefined);
    const expr = paint2!['fill-opacity'] as unknown[];
    expect(JSON.stringify(expr)).toContain('-1');
  });

  it('fills a visit stronger with no region open, where the heat of the places lies under it (ADR-0333)', () => {
    const somewhere = (id?: number) => caseValues(regionFillPaint(id)!['fill-opacity'])[3];
    expect(somewhere()).toBeGreaterThan(1.5 * somewhere(42));
    const wash = (overShading: boolean) => countedWashPaint(overShading)!['fill-opacity'] as number;
    expect(wash(true)).toBeGreaterThan(1.5 * wash(false));
    expect(wash(false)).toBeGreaterThanOrEqual(3 * somewhere(42));
  });
});

describe('countedWashPaint', () => {
  it.each(['light', 'dark'] as const)('names a picture its pigment is read back from (%s)', (mode) => {
    const name = countedWashPaint(false, MAP[mode])!['fill-pattern'] as string;
    expect(pigmentOf(name)).toBe(MAP[mode].wash);
    expect(pigmentOf('marker-15')).toBeUndefined();
  });
});

// ── hullFillPaint ────────────────────────────────────────────────────

describe('hullFillPaint', () => {
  const paint = hullFillPaint(10);

  it('fills a hull as a region, lighter', () => {
    const opacities = caseValues(paint!['fill-opacity']);
    expect(opacities.map(share => +share.toFixed(2))).toEqual([0.15, 0, 0.12, 0.06, 0]);
  });

  it('includes visited state (green)', () => {
    const colors = caseStringValues(paint!['fill-color']);
    expect(colors).toContain(MAP.light.been);
  });
});

// ── regionOutlinePaint (normal mode) ─────────────────────────────────

describe('regionOutlinePaint — normal mode', () => {
  const paint = regionOutlinePaint(5);

  it('selected outline color is ink', () => {
    expect(selectedValue(paint!['line-color'], 5)).toBe(MAP.light.ink);
  });

  it('the open region has the widest line', () => {
    const widths = caseValues(paint!['line-width']);
    expect(widths).toEqual([2, 1.5, 1.2, 1.5]);
  });

  it('draws the lines between the regions of an open one to be read, and leaves them out of the globe', () => {
    expect(caseValues(paint!['line-opacity'])).toEqual([0.75, 0.8, 0.5, 0.36]);
    expect(selectedValue(paint!['line-opacity'], 5)).toBe(0.75);
    const world = regionOutlinePaint(undefined)!;
    expect(caseValues(world['line-width'])).toEqual([2, 1.5, 1.2, 0.6]);
    const [, , , , afar, , near] = world['line-opacity'] as unknown[];
    expect([fallbackValue(afar), fallbackValue(near)]).toEqual([0, 0.35]);
  });

  it('outlines a region visited somewhere in green, as a counted one, so it reads as been there', () => {
    expect(caseStringValues(paint!['line-color'])).toContain(MAP.light.been);
    expect(JSON.stringify(paint!['line-color'])).toContain('"somewhere"');
  });

  it('hullOutlinePaint returns identical output', () => {
    const hullPaint = hullOutlinePaint(5);
    expect(hullPaint).toEqual(paint);
  });
});

// ── regionOutlinePaint (exploration mode) ────────────────────────────

describe('regionOutlinePaint — exploration mode', () => {
  it('non-leaf: shows all children outlines in ink', () => {
    const exploring: ExploringParams = { active: true, hasSubregions: true };
    const paint = regionOutlinePaint(7, exploring);
    expect((paint!['line-color'] as unknown[]).slice(2)).toEqual([MAP.light.ink, MAP.light.ink]);
    expect(caseValues(paint!['line-width'])).toEqual([1.5, 1.5]);
    expect(caseValues(paint!['line-opacity'])).toEqual([0.6, 0.6]);
  });

  it.each([true, false])('asks each region, as the outline it takes turns with does: a plain value makes MapLibre throw on a hover (subregions: %s)', (hasSubregions) => {
    const paint = regionOutlinePaint(7, { active: true, hasSubregions }) as Record<string, unknown>;
    const usual = regionOutlinePaint(7) as Record<string, unknown>;
    const asksEach = Object.keys(usual).filter(property => Array.isArray(usual[property]));
    expect(asksEach).toContain('line-color');
    for (const property of asksEach) expect(Array.isArray(paint[property]), property).toBe(true);
  });

  it('leaf: selected region outline is visible, siblings hidden', () => {
    const exploring: ExploringParams = { active: true, hasSubregions: false };
    const paint = regionOutlinePaint(7, exploring);

    expect((paint!['line-color'] as unknown[]).slice(2)).toEqual([MAP.light.ink, MAP.light.ink]);

    // Width: selected → 1.8, others → 0
    const widths = caseValues(paint!['line-width']);
    expect(widths).toEqual([1.8, 0]);

    // Opacity: selected → 0.75, others → 0
    const opacities = caseValues(paint!['line-opacity']);
    expect(opacities).toEqual([0.75, 0]);
  });

  it('without exploring param, returns normal outline', () => {
    const paint = regionOutlinePaint(7);
    // Normal mode has case expressions, not flat values
    expect(Array.isArray(paint!['line-color'])).toBe(true);
  });
});

// ── contextFillPaint ─────────────────────────────────────────────────

describe('contextFillPaint', () => {
  const paint = contextFillPaint(20);

  it('leaves the ground as it is under what the open region lies in, and pales its neighbours', () => {
    expect((paint!['fill-color'] as unknown[]).slice(2)).toEqual([MAP.light.land, MAP.light.land]);
    // Selected, hovered, the rest: a neighbour comes forward under the pointer.
    expect(caseValues(paint!['fill-opacity'])).toEqual([0, 0.2, 0.5]);
  });
});

// ── contextOutlinePaint ──────────────────────────────────────────────

describe('contextOutlinePaint', () => {
  const paint = contextOutlinePaint(20);

  it('draws what the open region lies in wider than its regions, and faint, so a coast stays one line', () => {
    expect(selectedValue(paint!['line-width'], 20)).toBeGreaterThan(fallbackValue(regionOutlinePaint(5)!['line-width']) as number);
    expect(selectedValue(paint!['line-opacity'], 20)).toBeLessThan(fallbackValue(regionOutlinePaint(5)!['line-opacity']) as number);
  });

  it('default sibling outline is the quiet border', () => {
    expect(fallbackValue(paint!['line-color'])).toBe(MAP.light.border);
  });

  it('draws a hovered neighbour wider and stronger than the rest', () => {
    expect(caseValues(paint!['line-width'])).toEqual([2.2, 1.5, 0.8]);
    expect(caseValues(paint!['line-opacity'])).toEqual([0.28, 0.5, 0.3]);
  });

  it('a neighbour of the open region is drawn thinner than the regions in it', () => {
    const contextWidths = caseValues(paint!['line-width']);
    const regionWidths = caseValues(regionOutlinePaint(20)!['line-width']);
    expect(contextWidths.at(-1)).toBeLessThan(regionWidths.at(-1)!);
  });
});

// ── visitedBandPaint ─────────────────────────────────────────────────

describe('visitedBandPaint', () => {
  /** What an `interpolate` over the zoom ends at from this zoom on, or starts from below its first stop. */
  const drawnAt = (value: unknown, zoom: number) => {
    const [, , , ...stops] = value as [string, unknown, unknown, ...unknown[]];
    let drawn = stops[1];
    for (let i = 0; i < stops.length; i += 2) if ((stops[i] as number) <= zoom) drawn = stops[i + 1];
    return drawn;
  };

  it('is a sharp deeper line from afar, where a small region is little but its border, and the wash by a country', () => {
    for (const paint of [visitedBandPaint(), countedBandPaint()]) {
      expect(drawnAt(paint!['line-color'], 2)).toBe(MAP.light.been);
      expect(drawnAt(paint!['line-color'], 5)).toBe(MAP.light.wash);
      expect(drawnAt(paint!['line-blur'], 2) as number).toBeLessThan(drawnAt(paint!['line-blur'], 5) as number);
    }
    expect(drawnAt(countedBandPaint()!['line-opacity'], 2) as number).toBeGreaterThan(drawnAt(countedBandPaint()!['line-opacity'], 5) as number);
  });

  it('has an edge of bare land on the map of the world, wider than itself, round a counted region alone', () => {
    const edge = visitedEdgePaint()!;
    expect(edge['line-width'] as number).toBeGreaterThan(drawnAt(visitedBandPaint()!['line-width'], 3) as number);
    expect(fallbackValue(drawnAt(edge['line-opacity'], 2))).toBe(0);
    expect(JSON.stringify(edge['line-opacity'])).not.toContain('holds');
    expect(drawnAt(edge['line-opacity'], 5)).toBe(0);
  });

  it('bands a visited region only, in the green of its theme', () => {
    for (const zoom of [2, 5]) expect(fallbackValue(drawnAt(visitedBandPaint()!['line-opacity'], zoom))).toBe(0);
    expect(JSON.stringify(visitedBandPaint()!['line-opacity'])).toContain('"somewhere"');
    expect(drawnAt(visitedBandPaint(MAP.dark)!['line-color'], 5)).toBe(MAP.dark.wash);
  });

  it('lies on the border, so that an islet narrower than the band stays an islet', () => {
    for (const paint of [visitedBandPaint(), countedBandPaint()]) expect(paint).not.toHaveProperty('line-offset');
  });
});

// ── Static paints ────────────────────────────────────────────────────

describe('islandFillPaint', () => {
  it('has a very low static fill opacity (0.06)', () => {
    expect(islandFillPaint()!['fill-opacity']).toBeCloseTo(0.06, 4);
  });
});

describe('islandOutlinePaint', () => {
  it('has thin lines (0.5px)', () => {
    expect(islandOutlinePaint()!['line-width']).toBe(0.5);
  });
});

describe('rootRegionBorderPaint', () => {
  it('is invisible when not hovered (width 0)', () => {
    expect(fallbackValue(rootRegionBorderPaint()!['line-width'])).toBe(0);
  });

  it('shows ink on hover', () => {
    const colors = caseStringValues(rootRegionBorderPaint()!['line-color']);
    expect(colors).toContain(MAP.light.ink);
  });
});

describe('the dark theme', () => {
  it('draws a visited region in its own green, which reads on the dark ground', () => {
    expect(caseStringValues(regionFillPaint(undefined, MAP.dark)!['fill-color'])).toContain(MAP.dark.been);
    expect(caseStringValues(regionOutlinePaint(undefined, undefined, MAP.dark)!['line-color'])).toContain(MAP.dark.been);
  });
});
