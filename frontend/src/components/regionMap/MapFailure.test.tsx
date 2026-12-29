/**
 * The map that did not load says so: Martin down leaves Europe without its borders, OpenFreeMap down
 * leaves Vienna without its streets, and neither is drawn as a map that is merely empty.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

type Listener = (event: Record<string, unknown>) => void;
const listeners = new Map<string, Set<Listener>>();
const sources: Record<string, { id: string; type: string; url?: string; setUrl?: (url: string) => void }> = {};
const refreshTiles = vi.fn();
const canvas = { focus: vi.fn() };
const map = {
  on: (type: string, does: Listener) => { listeners.set(type, (listeners.get(type) ?? new Set()).add(does)); },
  off: (type: string, does: Listener) => { listeners.get(type)?.delete(does); },
  getSource: (id: string) => sources[id],
  refreshTiles,
  getCanvas: () => canvas,
};
const emit = (type: string, event = {}) => act(() => { listeners.get(type)?.forEach(does => does(event)); });
vi.mock('react-map-gl/maplibre', () => ({ useMap: () => ({ current: { getMap: () => map } }) }));

import { MapFailure } from './MapFailure';

const piece = (x: number) => ({ uses: 1, tileID: { canonical: { x, y: 5, z: 4 } } });
const setUrl = vi.fn();
const onChange = vi.fn();
const SAID = 'Part of the map did not load.';

beforeEach(() => {
  listeners.clear();
  vi.clearAllMocks();
  sources['regions-vt'] = { id: 'regions-vt', type: 'vector' };
  sources.streets = { id: 'streets', type: 'vector', url: 'https://tiles.example/planet', setUrl };
  sources.places = { id: 'places', type: 'geojson' };
  render(<MapFailure onChange={onChange} />);
});

it('says nothing while every piece comes', () => {
  emit('sourcedata', { sourceId: 'regions-vt', tile: piece(8) });
  expect(screen.queryByText(SAID)).not.toBeInTheDocument();
});

it('asks again for the pieces that failed and for no other, and is quiet once they come', () => {
  const failed = piece(8);
  emit('error', { sourceId: 'regions-vt', tile: failed });
  expect(screen.getByRole('alert')).toHaveTextContent(SAID);
  expect(onChange).toHaveBeenLastCalledWith(true);

  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(canvas.focus).toHaveBeenCalled();
  expect(refreshTiles.mock.calls).toEqual([['regions-vt', [failed.tileID.canonical]]]);
  expect(screen.queryByText(SAID)).not.toBeInTheDocument();

  emit('error', { sourceId: 'regions-vt', tile: failed });
  expect(screen.getByText(SAID)).toBeInTheDocument();
  emit('sourcedata', { sourceId: 'regions-vt', tile: failed });
  expect(screen.queryByText(SAID)).not.toBeInTheDocument();
  expect(onChange).toHaveBeenLastCalledWith(false);
});

it('asks the streets for their own description again where that did not come', () => {
  emit('error', { sourceId: 'streets' });
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(setUrl).toHaveBeenCalledWith('https://tiles.example/planet');
});

it('asks again by itself once the device is back on the network', () => {
  emit('error', { sourceId: 'regions-vt', tile: piece(8) });
  act(() => { window.dispatchEvent(new Event('online')); });
  expect(refreshTiles.mock.calls).toEqual([['regions-vt', [piece(8).tileID.canonical]]]);
});

it.each([
  ['the map moved away from it', (tile: ReturnType<typeof piece>) => { tile.uses = 0; }],
  ['another level of regions took its place', () => { sources['regions-vt'] = { id: 'regions-vt', type: 'vector' }; }],
])('misses no piece once %s', (_, happens) => {
  const tile = piece(8);
  emit('error', { sourceId: 'regions-vt', tile });
  happens(tile);
  emit('idle');
  expect(screen.queryByText(SAID)).not.toBeInTheDocument();
});

it('does not wait for the new pieces to drop one the map moved away from, and keeps one it still shows', () => {
  const [left, shown] = [piece(8), piece(9)];
  emit('error', { sourceId: 'regions-vt', tile: left });
  emit('error', { sourceId: 'regions-vt', tile: shown });
  left.uses = 0;
  emit('moveend');
  expect(screen.getByText(SAID)).toBeInTheDocument();
  shown.uses = 0;
  emit('moveend');
  expect(screen.queryByText(SAID)).not.toBeInTheDocument();
});

it('keeps to what a server sends', () => {
  emit('error', { sourceId: 'places' });
  emit('error', {});
  expect(screen.queryByText(SAID)).not.toBeInTheDocument();
});
