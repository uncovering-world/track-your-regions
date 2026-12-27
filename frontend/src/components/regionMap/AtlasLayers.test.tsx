import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { NAMES_SLOT, nearNames, seaNames, STREETS, STREETS_FROM, STREETS_SLOT, streetLayers } from '../../constants/atlasStyle';
import { AtlasStreets, SeaNames } from './AtlasLayers';

const under = new Map<string, string | undefined>();
const camera = vi.hoisted(() => ({ zoom: 12 }));
const sources = vi.hoisted(() => new Set<string>());
vi.mock('react-map-gl/maplibre', () => ({
  useMap: () => ({ current: { getZoom: () => camera.zoom, on: vi.fn(), off: vi.fn() } }),
  Source: ({ id, children }: { id: string; children: ReactNode }) => { sources.add(id); return <>{children}</>; },
  Layer: ({ id, beforeId }: { id: string; beforeId?: string }) => { under.set(id, beforeId); return null; },
}));
vi.mock('./nameFont', () => ({ useNameFont: () => true }));

describe('the streets', () => {
  it('ask no server outside before the zoom they are drawn from (ADR-0315 decision 3)', () => {
    camera.zoom = STREETS_FROM - 0.1;
    render(<AtlasStreets />);
    expect(sources.has(STREETS)).toBe(false);
    camera.zoom = STREETS_FROM;
    render(<AtlasStreets />);
    expect(sources.has(STREETS)).toBe(true);
  });
});

describe('the names of the ground', () => {
  it('puts the streets and their names under the pins, though a city opened by its address draws the pins first', () => {
    render(<AtlasStreets />);
    for (const { id } of streetLayers('light')) expect(under.get(id)).toBe(STREETS_SLOT);
    for (const { id } of nearNames('light')) expect(under.get(id)).toBe(NAMES_SLOT);
  });

  it('puts the seas\' names there too, under the regions\' own', () => {
    render(<SeaNames />);
    expect(under.get(seaNames('light').id)).toBe(NAMES_SLOT);
  });
});
