import { beforeEach, describe, it, expect, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { NAMES_SLOT, nearNames, STREETS, STREETS_FROM, STREETS_SLOT, streetLayers } from '../../constants/atlasStyle';
import { AtlasStreets } from './AtlasLayers';
import { RECKONED } from './useMapInteractions';

const under = new Map<string, string | undefined>();
const camera = vi.hoisted(() => ({ zoom: 12, moving: false, names: [] as string[], heard: new Map<string, (event: object) => void>() }));
const asked = vi.hoisted(() => [] as string[]);
const sources = vi.hoisted(() => new Set<string>());
const redrawn = vi.hoisted(() => vi.fn());
const MAP = vi.hoisted(() => ({
  getZoom: () => camera.zoom, isMoving: () => camera.moving, getSource: () => ({}), isSourceLoaded: () => true,
  querySourceFeatures: (_source: string, { sourceLayer }: { sourceLayer: string }) =>
    (sourceLayer === 'place' ? camera.names.map(name => ({ properties: { 'name:latin': name } })) : []),
  on: (event: string, go: (event: object) => void) => { camera.heard.set(event, go); },
  once: (event: string, go: (event: object) => void) => { camera.heard.set(event, go); },
  off: () => undefined,
  getMap: () => ({ getGlyphs: () => null, setGlyphs: redrawn }),
}));
vi.mock('react-map-gl/maplibre', () => ({
  useMap: () => ({ current: MAP }),
  Source: ({ id, children }: { id: string; children: ReactNode }) => { sources.add(id); return <>{children}</>; },
  Layer: ({ id, beforeId }: { id: string; beforeId?: string }) => { under.set(id, beforeId); return null; },
}));
vi.mock('./nameFont', () => ({ useNameFont: (letters: string) => { asked.push(letters); return letters !== ''; } }));

beforeEach(() => {
  camera.zoom = 12;
  camera.moving = false;
  camera.names = ['Chamberí'];
  camera.heard.clear();
  asked.length = 0;
  redrawn.mockReset();
  under.clear();
});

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

describe('the files the names are written with', () => {
  it('are those of the names in view while the map stands where its page opened, and all of them once it moves', () => {
    render(<AtlasStreets />);
    expect(asked.at(-1)).toBe('Chamberí');
    expect(redrawn).not.toHaveBeenCalled();
    act(() => camera.heard.get('movestart')?.({}));
    expect(asked.at(-1)).toMatch(/Ł/);
    // A tile may have come before the files, and its letters are kept in another face until drawn anew.
    expect(redrawn).toHaveBeenCalledOnce();
  });

  it('are not asked for by a step the map takes to reckon a frame, nor missed at the move after it', () => {
    render(<AtlasStreets />);
    act(() => camera.heard.get('movestart')?.(RECKONED));
    expect(asked.at(-1)).toBe('Chamberí');
    act(() => camera.heard.get('movestart')?.({}));
    expect(asked.at(-1)).toMatch(/Ł/);
  });

  it('are asked for whole on a map that is on its way', () => {
    camera.moving = true;
    render(<AtlasStreets />);
    expect(asked.at(-1)).toMatch(/Ł/);
    expect(redrawn).not.toHaveBeenCalled();
  });
});

describe('the names of the ground', () => {
  it('puts the streets and their names under the pins, though a city opened by its address draws the pins first', () => {
    render(<AtlasStreets />);
    for (const { id } of streetLayers('light')) expect(under.get(id)).toBe(STREETS_SLOT);
    for (const { id } of nearNames('light')) expect(under.get(id)).toBe(NAMES_SLOT);
  });
});
