import { beforeEach, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { HEAT_SLOT, NAMES_SLOT, STREETS_FROM } from '../../constants/atlasStyle';
import { ShapeNames, waterLines } from './ShapeNames';

const under = new Map<string, string | undefined>();
vi.mock('react-map-gl/maplibre', () => ({
  Source: ({ children }: { children: ReactNode }) => <>{children}</>,
  useMap: () => ({ current: { getMap: () => ({ hasImage: () => true, on: () => undefined, off: () => undefined }) } }),
  Layer: ({ id, beforeId }: { id: string; beforeId?: string }) => { under.set(id, beforeId); return null; },
}));
const font = vi.hoisted(() => ({ isHere: true }));
vi.mock('./nameFont', () => ({ useNameFont: () => font.isHere }));
vi.mock('./middle', async (real) => ({ ...await real<object>(), useMiddle: () => [10, 50] }));
vi.mock('./greatTowns', async (real) => ({ ...await real<object>(), useGreatTowns: () => [] }));

const list = vi.hoisted(() => ({ regions: [] as unknown[] }));
vi.mock('./RegionNames', async (real) => ({ ...await real<object>(), useNamedRegions: () => list.regions }));

beforeEach(() => { under.clear(); font.isHere = true; list.regions = []; });

it("puts the names of water and land under the regions' names, which they give way to", () => {
  render(<ShapeNames />);
  expect([under.get('land-names'), under.get('water-names')]).toEqual([NAMES_SLOT, NAMES_SLOT]);
});

it("puts the towns under the seas' names and over the mountains', and under the regions', which have stepped off the great ones", () => {
  render(<ShapeNames />);
  expect(under.get('far-towns')).toBe('water-names');
  under.clear();
  list.regions = [{ id: 1, name: 'France', closed: false, nameSpot: { point: [2.2, 48.1], size: 145_000, spacing: 0.38, rows: [{ text: 'France', line: Array.from({ length: 13 }, (_, i) => [2.2 + 0.7 * (i - 6), 48.1]) }], room: [0, 0] } }];
  render(<ShapeNames parentId={7} />);
  expect(under.get('far-towns')).toBe('water-names');
});

it('draws the rivers and the shores before the letters of the names have come, under the heat', () => {
  font.isHere = false;
  render(<ShapeNames />);
  expect(under.has('land-names') || under.has('water-names')).toBe(false);
  expect([under.get('river-lines'), under.get('shore-lines')]).toEqual([HEAT_SLOT, HEAT_SLOT]);
});

it("lets the lines go only once the streets' own water is due", () => {
  for (const line of waterLines('light')) {
    expect(line.maxzoom).toBeGreaterThan(STREETS_FROM);
    expect(line.paint?.['line-opacity']).toEqual(['interpolate', ['linear'], ['zoom'], STREETS_FROM, expect.any(Number), line.maxzoom, 0]);
  }
});
