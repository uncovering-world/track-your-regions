/**
 * The world layer's layers.
 *
 * What these pin is the part that is easy to get wrong twice: the world layer
 * borrows the region layer's paint, so anything it restates instead of
 * borrowing is a second answer waiting to drift, and anything it mounts that
 * the first screen cannot use is work the map's budgets pay for.
 */

import { MAP } from '../../theme/tokens';
import { describe, it, expect } from 'vitest';
import {
  SOURCE_WORLD_POINTS, WORLD_MARKER_LAYERS,
  worldCappedMarkerLayer, worldHeatmapLayer, worldLayersFor,
  worldMarkerLayer, worldHoverGlowLayer, worldHoverRingLayer,
  worldSplitMarkerLayer, worldSplitIconFor,
} from './worldPointLayers';
import {
  MARKER_FADE_START,
  heatmapLayer, markerLayer, markerSplitLayer, onGround, placesInHeat,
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
  it('draws the region layer\'s heat, so a step means as many places on either map', () => {
    expect(asRecord(worldHeatmapLayer).paint).toEqual(asRecord(heatmapLayer).paint);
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

  it('takes the heat\'s steps from the ground it is drawn on', () => {
    for (const mode of ['light', 'dark'] as const) {
      const ramp = asRecord(asRecord(onGround(worldHeatmapLayer, mode, 1)).paint)['heatmap-color'] as unknown[];
      // ['step', density, nothing, then a bound and its colour for each step]
      expect(ramp.filter((_, at) => at > 3 && at % 2 === 0)).toEqual(MAP[mode].heat);
      const bounds = ramp.filter((_, at) => at >= 3 && at % 2 === 1) as number[];
      expect([...bounds].sort((a, b) => a - b)).toEqual(bounds);
      expect(bounds[0]).toBeGreaterThan(0);
      expect(bounds.at(-1)).toBeLessThan(1);
    }
    // Every other layer reads on both grounds, and is handed back as it is.
    expect(onGround(worldMarkerLayer, 'dark', 1)).toBe(worldMarkerLayer);
  });

  it('counts each of a few places in full from afar, and thins them where there are many', () => {
    const intensity = (places: number) => asRecord(asRecord(onGround(worldHeatmapLayer, 'light', places)).paint)['heatmap-intensity'] as number[];
    const [artMuseums, everyKind] = [intensity(98), intensity(21_081)];
    // [interpolate, curve, zoom, 0, on the whole world, 3.6, from there in]
    expect(artMuseums[4]).toBe(artMuseums[6]);
    expect(everyKind[4]).toBeLessThan(everyKind[6] / 10);
    expect(everyKind[6]).toBe(artMuseums[6]);
  });

  it('counts a heat in places: a part its share, a cell as many as it holds, a pin one', () => {
    const point = (w?: number) => ({ type: 'Feature', properties: w === undefined ? {} : { w }, geometry: { type: 'Point', coordinates: [0, 0] } }) as GeoJSON.Feature;
    expect(placesInHeat({ type: 'FeatureCollection', features: [point(0.5), point(0.5), point(12), point()] })).toBe(14);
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

  it('weighs a point by the places its cell stands for, and a pin as one (#3100)', () => {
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
