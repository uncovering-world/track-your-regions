/**
 * The world layer's layers.
 *
 * What these pin is the part that is easy to get wrong twice: the world layer
 * borrows the region layer's paint, so anything it restates instead of
 * borrowing is a second answer waiting to drift, and anything it mounts that
 * the first screen cannot use is work the map's budgets pay for.
 */

import { describe, it, expect } from 'vitest';
import {
  SOURCE_WORLD_POINTS, WORLD_MARKER_LAYERS,
  worldCappedMarkerLayer, worldHeatmapLayer, worldLayersFor,
  worldMarkerLayer, worldHoverGlowLayer, worldHoverRingLayer,
  worldSplitMarkerLayer, worldSplitIconFor,
} from './worldPointLayers';
import {
  MARKER_FADE_START,
  heatmapLayer, markerLayer, markerSplitLayer, onGround,
} from './layers';
import { splitPinIcon } from './scene';
import { experienceColor } from '../../utils/kindColors';

/**
 * A layer read as a plain record.
 *
 * `LayerProps` is the union of every layer kind the style spec has, and only
 * some of them carry `paint`, `filter`, `layout` or a zoom range — so reading
 * any of those off the union needs a cast.
 */
const asRecord = (layer: unknown) => layer as Record<string, unknown>;

describe('the world layer borrows the region layer\'s paint', () => {
  it('keeps the heat\'s radius and palette, changing only how hard the ramp is driven and what a point weighs', () => {
    // The two layers hold different amounts of world, so the intensity cannot
    // be shared, and an overview point is a cell of places (#3100); everything
    // else must be, or the handover at the fade band reads as two different
    // things being shown.
    const shared = asRecord(asRecord(heatmapLayer).paint);
    const world = asRecord(asRecord(worldHeatmapLayer).paint);
    for (const property of Object.keys(shared)) {
      if (property === 'heatmap-intensity' || property === 'heatmap-weight') continue;
      expect(world[property]).toEqual(shared[property]);
    }
    expect(world['heatmap-intensity']).not.toEqual(shared['heatmap-intensity']);
  });

  it('keeps the marker\'s radius and fade, changing only the colours it has to derive', () => {
    const shared = asRecord(asRecord(markerLayer).paint);
    const world = asRecord(asRecord(worldMarkerLayer).paint);
    const derived = ['circle-color', 'circle-stroke-color'];
    for (const property of Object.keys(shared)) {
      if (derived.includes(property)) continue;
      expect(world[property]).toEqual(shared[property]);
    }
    expect(world['circle-color']).not.toEqual(shared['circle-color']);
    // The ring of a point placed only roughly, in the kind's colour (#1912).
    expect(JSON.stringify(world['circle-stroke-color'])).toContain('"approximate"');
  });

  it('turns the heat over on the dark ground, where its strong end is the light one', () => {
    const strongest = (mode: 'light' | 'dark') => {
      const ramp = asRecord(asRecord(onGround(worldHeatmapLayer, mode)).paint)['heatmap-color'] as string[];
      return Number(/rgba\((\d+)/.exec(ramp[ramp.length - 1])![1]);
    };
    expect(strongest('dark')).toBeGreaterThan(200);
    expect(strongest('light')).toBeLessThan(60);
    // Every other layer reads on both grounds, and is handed back as it is.
    expect(onGround(worldMarkerLayer, 'dark')).toBe(worldMarkerLayer);
  });

  it('keeps the cross-fade zooms, so the heat and the pins hand over together', () => {
    expect(asRecord(worldHeatmapLayer).maxzoom).toBe(asRecord(heatmapLayer).maxzoom);
    expect(asRecord(worldMarkerLayer).minzoom).toBe(asRecord(markerLayer).minzoom);
  });
});

describe('the layer ids', () => {
  it('are the world layer\'s own, although the two layers are never mounted together', () => {
    // A duplicate layer id is a MapLibre error at add time, and "they cannot
    // both be on screen" is a fact about this app that the style does not know.
    const idOf = (layer: unknown) => String(asRecord(layer).id);
    const ids = [
      idOf(worldHeatmapLayer), idOf(worldMarkerLayer),
      idOf(worldHoverGlowLayer), idOf(worldHoverRingLayer),
    ];
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^world-/);
    for (const id of ids) {
      expect(id).not.toBe(idOf(heatmapLayer));
      expect(id).not.toBe(idOf(markerLayer));
    }
  });

  it('names every pin layer this module can draw, so none is left unanswerable', () => {
    // Derived from the module's exports rather than written out, because the
    // failure this guards is exactly a layer being added and not listed: the
    // capped layer was, and in the truncated state it is the only visible pin
    // layer, so every pin would have fallen through to the region under it.
    // `useMapInteractions` returns false when nothing listed here is drawn,
    // which is what lets a click reach the map.
    const pinLayers = [worldMarkerLayer, worldSplitMarkerLayer, worldCappedMarkerLayer]
      .map(layer => String(asRecord(layer).id));
    expect([...WORLD_MARKER_LAYERS].sort()).toEqual(pinLayers.sort());
  });

  it('names no layer a pointer is never over', () => {
    // The heat is not hoverable — a pointer is over a density, not a place —
    // and the hover ring is drawn *in answer to* a hover rather than queried.
    for (const layer of [worldHeatmapLayer, worldHoverGlowLayer, worldHoverRingLayer]) {
      expect([...WORLD_MARKER_LAYERS]).not.toContain(String(asRecord(layer).id));
    }
  });
});

describe('what a capped read draws', () => {
  it('draws its pins at every zoom, because the tier that gets capped is below the band', () => {
    // The overview is the unboxed whole-world read and the first to reach the
    // cap, and it is served entirely below MARKER_FADE_START. A layer inheriting
    // the band's minzoom would draw nothing there, which is the blank map this
    // definition exists to avoid.
    expect(asRecord(worldCappedMarkerLayer).minzoom).toBe(0);
    expect(asRecord(worldMarkerLayer).minzoom).toBe(MARKER_FADE_START);
  });

  it('is opaque rather than ramped, since the band\'s ramp is zero below the band', () => {
    const paint = asRecord(asRecord(worldCappedMarkerLayer).paint);
    expect(paint['circle-opacity']).toBeCloseTo(0.85, 4);
    expect(paint['circle-stroke-opacity']).toBeCloseTo(0.85, 4);
  });

  it('asks the colour the same way as the ordinary pins, and the radius too', () => {
    // The *expression* is shared, which is all this can assert: below the band
    // the features carry no `kindId` — a coordinate is the whole of an overview
    // point — so the same expression resolves to the unknown colour there and
    // to the kind's colour above the band. The comment beside the layer says
    // so; a test claiming "the same colours" would be claiming the tier's data
    // rather than the layer's definition.
    const capped = asRecord(asRecord(worldCappedMarkerLayer).paint);
    const world = asRecord(asRecord(worldMarkerLayer).paint);
    expect(capped['circle-color']).toEqual(world['circle-color']);
    expect(capped['circle-radius']).toEqual(world['circle-radius']);
  });

  it('has an id of its own, so it can sit beside the others without colliding', () => {
    const ids = [worldHeatmapLayer, worldMarkerLayer, worldCappedMarkerLayer]
      .map(layer => String(asRecord(layer).id));
    expect(new Set(ids).size).toBe(3);
  });
});

describe('worldLayersFor', () => {
  const ids = (answer: Parameters<typeof worldLayersFor>[0]) =>
    worldLayersFor(answer).map(layer => String(asRecord(layer).id));
  const heat = String(asRecord(worldHeatmapLayer).id);
  const pins = String(asRecord(worldMarkerLayer).id);
  const split = String(asRecord(worldSplitMarkerLayer).id);
  const capped = String(asRecord(worldCappedMarkerLayer).id);

  it('draws an overview through the heat alone — its features have no identity to pin', () => {
    expect(ids({ detail: 'overview' })).toEqual([heat]);
  });

  it('draws a markers answer through the heat and the pins, so the band cross-fades', () => {
    // Both span MARKER_FADE_START → HEATMAP_MAX_ZOOM on purpose; dropping either
    // inside the band makes the handover a cutoff instead of a fade.
    expect(ids({ detail: 'markers' })).toEqual([heat, pins, split]);
  });

  it('replaces the heat with the capped pins when a marker read was capped, never an overview (#3100)', () => {
    expect(ids({ detail: 'markers', truncated: true })).toEqual([capped, pins, split]);
    // The overview's points carry no identity, only their cell's weight, so a pin drawn from one would answer nothing.
    expect(ids({ detail: 'overview', truncated: true })).toEqual([heat]);
  });

  it('weighs a point by the places its cell holds, and a pin as one (#3100)', () => {
    expect(asRecord(worldHeatmapLayer).paint).toMatchObject({ 'heatmap-weight': ['coalesce', ['get', 'w'], 1] });
  });

  it('draws nothing at all without an answer, so the style stays empty until there is one', () => {
    expect(ids(undefined)).toEqual([]);
  });

  it('mounts no layer that reads a property against an overview answer', () => {
    // The invariant behind all of the above: an overview point is a cell's
    // coordinate and weight, which only the heat reads. That is what makes the
    // previous tier safe to keep drawing while the next read is in flight.
    for (const truncated of [undefined, true as const]) {
      expect(ids({ detail: 'overview', truncated })).toEqual([heat]);
    }
  });
});

describe('a place in several kinds on the world map (#1262)', () => {
  it("draws its split disc with the region layer's own layer, on this source", () => {
    const { id, source, ...rest } = asRecord(worldSplitMarkerLayer);
    const { id: regionId, source: regionSource, ...regionRest } = asRecord(markerSplitLayer);
    expect(source).toBe(SOURCE_WORLD_POINTS);
    expect(id).not.toBe(regionId);
    expect(regionSource).not.toBe(SOURCE_WORLD_POINTS);
    expect(rest).toEqual(regionRest);
  });

  it('splits the Capitoline Museums by their kinds, each in its colour for the type there', () => {
    const icon = worldSplitIconFor([{ kindId: 2, type: null }, { kindId: 5, type: 'museum' }]);
    expect(icon).toBe(splitPinIcon([experienceColor(2, null), experienceColor(5, 'museum')]));
  });

  it('draws no split where every slice would be one colour', () => {
    expect(worldSplitIconFor([{ kindId: 5, type: 'museum' }, { kindId: 5, type: 'museum' }])).toBeUndefined();
  });
});
