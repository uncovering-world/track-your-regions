import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { describe, expect, it } from 'vitest';
import { ATLAS_ATTRIBUTION_CONTROL, ATLAS_MAP_STYLES, groundTiles, HEAT_SLOT, NAMES_SLOT, nearNames, PINS_SLOT, PLACES_SLOT, REGION_NAMES_SLOT, STREETS, STREETS_FROM, STREETS_SLOT, streetLayers } from './atlasStyle';
import { MAPLIBRE_ATTRIBUTION, OPENFREEMAP_ATTRIBUTION } from './mapStyles';

describe.each(['light', 'dark'] as const)("the traveller's map in the %s theme (ADR-0315)", (mode) => {
  const style = ATLAS_MAP_STYLES[mode];

  it('is a style MapLibre can read, with the streets and the names on it', () => {
    const layers = [...style.layers, ...streetLayers(mode), ...nearNames(mode)];
    const sources = { ...style.sources, [STREETS]: { type: 'vector', url: 'https://example.com/planet' } };
    expect(validateStyleMin({ ...style, sources, glyphs: 'https://example.com/{fontstack}/{range}.pbf', layers } as never).map(({ message }) => message)).toEqual([]);
  });

  it('asks nobody outside for anything until the map comes near', () => {
    expect(JSON.stringify(style.sources)).not.toContain('openfreemap');
    expect(style.sources.relief.tiles[0]).toContain(`/ground-${mode}/`);
    for (const layer of [...streetLayers(mode), ...nearNames(mode)]) expect([layer.id, layer.minzoom! >= STREETS_FROM]).toEqual([layer.id, true]);
  });

  it('draws the woods and the parks over the quarters, whose area in the data runs on under them', () => {
    const order = streetLayers(mode).map(({ id }) => id);
    expect(order.indexOf('woods')).toBeGreaterThan(order.indexOf('towns'));
    expect(order.indexOf('parks')).toBeGreaterThan(order.indexOf('towns'));
  });

  it('names no fountain or pond before the streets are close, then small and after every other name', () => {
    const names = nearNames(mode);
    const waters = names.filter(layer => layer['source-layer'] === 'water_name');
    expect(waters.map(({ id, minzoom, maxzoom }) => ({ id, minzoom, maxzoom }))).toEqual([
      { id: 'pond-names', minzoom: 15.5, maxzoom: undefined }, { id: 'lake-names', minzoom: 9, maxzoom: 14 },
    ]);
    expect(names[0].id).toBe('pond-names');
  });

  it('keeps the relief until the streets have come in, so no zoom shows neither', () => {
    const relief = style.layers.find(({ id }) => id === 'relief')!;
    expect(relief.maxzoom).toBeGreaterThan(STREETS_FROM + 1);
  });

  it('keeps the heat on the relief, the streets over it, the regions under the names, and the pins over them', () => {
    expect(style.layers.slice(-7).map(({ id }) => id)).toEqual(['relief', HEAT_SLOT, STREETS_SLOT, PLACES_SLOT, NAMES_SLOT, PINS_SLOT, REGION_NAMES_SLOT]);
  });
});

describe('the address of the ground\'s tiles', () => {
  it('is another one for each file and each release of it, so no map is pieced together from two', () => {
    const sums = (['names', 'light', 'dark'] as const).map(of => /\?v=([0-9a-f]{12})$/.exec(groundTiles(of))?.[1]);
    expect(new Set(sums).size).toBe(3);
    expect(sums).not.toContain(undefined);
  });
});

describe('the credits of the traveller\'s map', () => {
  it("are in the corner from the map's creation (#2364)", () => {
    expect(ATLAS_ATTRIBUTION_CONTROL).toEqual({ compact: false, customAttribution: [MAPLIBRE_ATTRIBUTION, OPENFREEMAP_ATTRIBUTION] });
  });
});
