import { beforeEach, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { HEAT_SLOT, NAMES_SLOT, STREETS_FROM } from '../../constants/atlasStyle';
import { ShapeNames, waterLines } from './ShapeNames';

const under = new Map<string, string | undefined>();
const filters = new Map<string, unknown>();
vi.mock('react-map-gl/maplibre', () => ({
  Source: ({ children }: { children: ReactNode }) => <>{children}</>,
  useMap: () => ({ current: { getMap: () => ({ hasImage: () => true, on: () => undefined, off: () => undefined }) } }),
  Layer: ({ id, beforeId, filter }: { id: string; beforeId?: string; filter?: unknown }) => { under.set(id, beforeId); filters.set(id, filter); return null; },
}));
const font = vi.hoisted(() => ({ isHere: true, isNear: false, isRegionsHere: true, areTownsIn: true, asked: '' }));
vi.mock('./nameFont', async (real) => ({ ...await real<object>(), useNameFont: () => font.isHere, useLettersIn: (letters: string) => {
  // The towns' letters are asked for as these; a region's are its own.
  if (letters !== 'A' && letters !== 'Aā') return font.isRegionsHere ? letters : '';
  font.asked = letters;
  return font.isHere ? letters : '';
} }));
vi.mock('./middle', async (real) => ({ ...await real<object>(), useMiddle: () => [10, 50], useBeenNear: () => font.isNear }));
// Its turn has come (`inPieces.test.tsx` tells how).
vi.mock('./inPieces', async (real) => ({ ...await real<object>(), useTurn: () => true }));
vi.mock('./greatTowns', async (real) => ({ ...await real<object>(), useGreatTowns: () => (font.areTownsIn ? [] : undefined) }));

const list = vi.hoisted(() => ({ regions: [] as unknown[] }));
vi.mock('../../hooks/useNavigation', () => ({ useNavigation: () => ({ rootRegions: [] }) }));
vi.mock('@tanstack/react-query', async (real) => ({ ...await real<object>(), useQueries: () => list.regions }));

beforeEach(() => { under.clear(); font.isHere = true; font.isNear = false; font.isRegionsHere = true; font.areTownsIn = true; list.regions = []; });

const BERLIN = { id: 2, name: 'Berlin', closed: false, nameSpot: { point: [13.4, 52.5], size: 6_000, spacing: 0.38, rows: [{ text: 'Berlin', line: Array.from({ length: 13 }, (_, i) => [13.4 + 0.05 * (i - 6), 52.5]) }], room: [0, 0] } };

it('takes no town off the map for a region whose name waits for the other towns', () => {
  list.regions = [BERLIN];
  font.areTownsIn = false;
  render(<ShapeNames parentId={7} />);
  expect(JSON.stringify(filters.get('great-towns'))).not.toContain('Berlin');
});

it('takes no town off the map for a region whose letters are still on their way', () => {
  list.regions = [BERLIN];
  font.isRegionsHere = false;
  const { rerender } = render(<ShapeNames parentId={7} />);
  expect(JSON.stringify(filters.get('great-towns'))).not.toContain('Berlin');
  font.isRegionsHere = true;
  list.regions = [...list.regions];
  rerender(<ShapeNames parentId={7} />);
  expect(JSON.stringify(filters.get('great-towns'))).toContain('Berlin');
});

it("puts the names of water and land under the regions' names, which they give way to", () => {
  render(<ShapeNames />);
  expect([under.get('land-names'), under.get('water-names')]).toEqual([NAMES_SLOT, NAMES_SLOT]);
});

it("puts the great towns under the seas' names and over the mountains', the small ones under the mountains', and under the regions', which have stepped off the great ones", () => {
  render(<ShapeNames />);
  expect([under.get('great-towns'), under.get('small-towns')]).toEqual(['water-names', 'land-names']);
  under.clear();
  list.regions = [{ id: 1, name: 'France', closed: false, nameSpot: { point: [2.2, 48.1], size: 145_000, spacing: 0.38, rows: [{ text: 'France', line: Array.from({ length: 13 }, (_, i) => [2.2 + 0.7 * (i - 6), 48.1]) }], room: [0, 0] } }];
  render(<ShapeNames parentId={7} />);
  expect([under.get('great-towns'), under.get('small-towns')]).toEqual(['water-names', 'land-names']);
});

it('asks for the larger file of letters only once the map has been near', () => {
  const { rerender } = render(<ShapeNames />);
  expect(font.asked).toBe('A');
  font.isNear = true;
  rerender(<ShapeNames />);
  expect(font.asked).toBe('Aā');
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
