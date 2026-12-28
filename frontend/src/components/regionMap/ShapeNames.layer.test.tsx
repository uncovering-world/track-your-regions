import { beforeEach, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { HEAT_SLOT, NAMES_SLOT, STREETS_FROM } from '../../constants/atlasStyle';
import { ShapeNames, waterLines } from './ShapeNames';

const under = new Map<string, string | undefined>();
vi.mock('react-map-gl/maplibre', () => ({
  Source: ({ children }: { children: ReactNode }) => <>{children}</>,
  Layer: ({ id, beforeId }: { id: string; beforeId?: string }) => { under.set(id, beforeId); return null; },
}));
const font = vi.hoisted(() => ({ isHere: true }));
vi.mock('./nameFont', () => ({ useNameFont: () => font.isHere }));
vi.mock('./middle', async (real) => ({ ...await real<object>(), useMiddle: () => [10, 50] }));

beforeEach(() => { under.clear(); font.isHere = true; });

it("puts the names of water and land under the regions' names, which they give way to", () => {
  render(<ShapeNames />);
  expect(under.get('shape-names')).toBe(NAMES_SLOT);
});

it('draws the rivers and the shores before the letters of the names have come, under the heat', () => {
  font.isHere = false;
  render(<ShapeNames />);
  expect(under.has('shape-names')).toBe(false);
  expect([under.get('river-lines'), under.get('shore-lines')]).toEqual([HEAT_SLOT, HEAT_SLOT]);
});

it("lets the lines go only once the streets' own water is due", () => {
  for (const line of waterLines('light')) {
    expect(line.maxzoom).toBeGreaterThan(STREETS_FROM);
    expect(line.paint?.['line-opacity']).toEqual(['interpolate', ['linear'], ['zoom'], STREETS_FROM, expect.any(Number), line.maxzoom, 0]);
  }
});
