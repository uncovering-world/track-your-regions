import { describe, expect, it } from 'vitest';
import { featureFilter, validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import type { SymbolLayerSpecification } from 'maplibre-gl';
import type { Subregions } from '../../api/client.generated';
import { STREETS_FROM } from '../../constants/atlasStyle';
import { farTowns } from './FarTowns';
import { type NamedCity, namedFrom } from './RegionNames';

/** Natural Earth's own zooms, as `martin/names/` writes them. */
const TOWNS = { Paris: 0.7, Berlin: 1.7, Lyon: 3.7, Dijon: 5 };
/** A globe turned to 0° N 0° E, and a town in its middle. */
const MIDDLE = [0, 0] as const;
const HERE = { x: 1, y: 0, z: 0 };
const NO_REGION = new Map<string, NamedCity>();

const shownAt = (zoom: number, layer: SymbolLayerSpecification) => {
  const { filter } = featureFilter(layer.filter as never, 'layer.filter' as never);
  return Object.entries(TOWNS).filter(([name, enters]) => filter({ zoom } as never, { type: 1, properties: { name, enters, order: enters * 100, ...HERE } } as never)).map(([name]) => name);
};

it('takes the great towns and the small ones apart, each in one layer', () => {
  expect([shownAt(5, farTowns('light', NO_REGION, MIDDLE, 'great')), shownAt(5, farTowns('light', NO_REGION, MIDDLE, 'small'))])
    .toEqual([['Paris', 'Berlin', 'Lyon'], ['Dijon']]);
});

it('gives every named town its ring among regions, and lets a dot stand for it among places', () => {
  const isOptional = (regions?: ReadonlyMap<string, NamedCity>) => farTowns('light', regions, MIDDLE, 'great').layout!['icon-optional'];
  expect([isOptional(NO_REGION), isOptional(new Map([['Berlin', { zooms: [5], point: [0, 0] as const }]])), isOptional()]).toEqual([false, false, true]);
});

it('holds back a name past plain Latin until its letters have come', () => {
  const has = (hasRare: boolean, properties: object) => featureFilter(farTowns('light', NO_REGION, MIDDLE, 'small', hasRare).filter as never, 'layer.filter' as never)
    .filter({ zoom: 5 } as never, { type: 1, properties: { enters: 4, order: 500, ...HERE, ...properties } } as never);
  expect([has(false, { name: 'Łódź', rare: 1 }), has(true, { name: 'Łódź', rare: 1 }), has(false, { name: 'Lyon' })]).toEqual([false, true, true]);
});

const named = (zoom: number, regions = NO_REGION) => (['great', 'small'] as const).flatMap(of => shownAt(zoom, farTowns('light', regions, MIDDLE, of)));

describe('the towns from afar', () => {
  it.each(['light', 'dark'] as const)('are a layer MapLibre can read in the %s theme', (mode) => {
    const style = { version: 8, glyphs: 'https://example.com/{fontstack}/{range}.pbf', sources: { 'shape-names': { type: 'vector', url: 'https://example.com/names' } }, layers: [farTowns(mode, undefined, MIDDLE, 'great'), farTowns(mode, NO_REGION, MIDDLE, 'great'), farTowns(mode, new Map([['Berlin', { zooms: [5, 7], point: [0, 0] as const }]]), MIDDLE, 'great')].map((layer, i) => ({ ...layer, id: `towns-${i}` })) };
    expect(validateStyleMin(style as never).map(({ message }) => message)).toEqual([]);
  });

  it('come in the greater the sooner', () => {
    expect(named(0)).toEqual([]);
    expect(named(1)).toEqual(['Paris']);
    expect(named(4)).toEqual(['Paris', 'Berlin', 'Lyon']);
    expect(named(5)).toEqual(['Paris', 'Berlin', 'Lyon', 'Dijon']);
  });

  it('leave a town to the region that bears its name only at the zooms that region is named at', () => {
    const regions = new Map([['Berlin', { zooms: [4, 6], point: [0, 0] as const }]]);
    expect([3, 4, 5, 6, 7].filter(zoom => named(zoom, regions).includes('Berlin'))).toEqual([3, 5, 7]);
    // A town of the same name on another continent keeps its own.
    expect(named(6, new Map([['Berlin', { zooms: [6], point: [-71, 44] as const }]]))).toContain('Berlin');
    // So does one across a sea, as Greece's Tripoli stands from Libya's.
    expect(named(6, new Map([['Berlin', { zooms: [6], point: [8.8, 0] as const }]]))).toContain('Berlin');
  });

  it('leave Bremen to its region too, whose tile says its place in rounded steps', () => {
    const at = [8.8, 53.08] as const;
    const { filter } = featureFilter(farTowns('light', new Map([['Bremen', { zooms: [6], point: at }]]), at, 'great').filter as never, 'layer.filter' as never);
    const isShown = (zoom: number) => filter({ zoom } as never, { type: 1, properties: { name: 'Bremen', enters: 4.5, order: 450, x: 76 / 128, y: 12 / 128, z: 102 / 128 } } as never);
    expect([isShown(5), isShown(6)]).toEqual([true, false]);
  });

  it('are not named near the edge of the globe', () => {
    const { filter } = featureFilter(farTowns('light', NO_REGION, MIDDLE, 'great').filter as never, 'layer.filter' as never);
    const isNamed = (degrees: number) => filter({ zoom: 2 } as never, { type: 1, properties: { name: 'Paris', enters: 0.7, order: 70, x: Math.cos(degrees * Math.PI / 180), y: Math.sin(degrees * Math.PI / 180), z: 0 } } as never);
    expect([isNamed(50), isNamed(60)]).toEqual([true, false]);
  });

  it('stand up and to the right of their ring first, and a port at the corner that lies on the water', () => {
    const [, , ...sides] = farTowns('light', NO_REGION, MIDDLE, 'great').layout!['text-variable-anchor-offset' as never] as [string, unknown, ...unknown[]];
    const first = (places: unknown) => (places as [string, string[]])[1][0];
    expect(first(sides[sides.length - 1])).toBe('bottom-left');
    expect([first(sides[sides.indexOf('sw') + 1]), first(sides[sides.indexOf('nw') + 1])]).toEqual(['top-right', 'bottom-right']);
    // Level with the ring the two run together: every corner is tried before.
    expect((sides[1] as [string, string[]])[1].filter(place => typeof place === 'string').slice(0, 8).slice(-2)).toEqual(['left', 'right']);
  });

  it('end where the streets bring their own names', () => {
    // Zoom 8's own tiles are drawn a little before zoom 8, and a layer that ends at 8 leaves them out.
    const { maxzoom } = farTowns('light', NO_REGION, MIDDLE, 'great');
    expect(maxzoom).toBeGreaterThan(STREETS_FROM);
    expect(maxzoom).toBeLessThan(STREETS_FROM + 0.05);
  });
});

it('knows from where a region that is a city is named, and no state or land on the far side of the globe', () => {
  const region = (name: string, point: [number, number], size: number) => ({ id: 1, name, closed: false, nameSpot: { point, size, spacing: 0.38, rows: [{ text: name, line: Array.from({ length: 13 }, (_, i) => [point[0] + size / 60_000 * (i - 6), point[1]]) }], room: [0, 0] } }) as unknown as Subregions[number];
  const named = namedFrom([region('São Paulo', [2.2, 48.1], 63_000), region('Berlin', [13.4, 52.5], 6_000), region('Tokyo', [139, 35], 11_000)], [10, 50]);
  expect([...named.keys()]).toEqual(['Berlin']);
});

it('leaves a town its own name where another town keeps its region from being named', () => {
  const at = (towns?: Parameters<typeof namedFrom>[2]) => namedFrom([tokyo], [140, 35], towns).get('Tokyo')?.zooms ?? [];
  const tokyo = { id: 1, name: 'Tokyo', closed: false, nameSpot: { point: [139.4, 35.7], size: 6_000, spacing: 0.38, rows: [{ text: 'Tokyo', line: Array.from({ length: 13 }, (_, i) => [139.4 + 0.03 * (i - 6), 35.7]) }], room: [0, 0] } } as unknown as Subregions[number];
  const yokohama = { name: 'Yokohama', at: [139.42, 35.7] as const, enters: 3, order: 300 };
  expect(at([yokohama]).length).toBeLessThan(at().length);
  // One that comes in between two zooms the region is named at takes the zoom between them alone.
  const first = at()[0];
  const later = { ...yokohama, at: [139.4, 35.7] as const, enters: first + 0.5, order: 400 };
  expect(at([later])).toEqual(at().filter(zoom => zoom !== first + 1));
});
