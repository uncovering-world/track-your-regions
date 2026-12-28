/** The picker's pin follows its value while the basemap is still loading, or never does (#651). */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';

const { map, markers } = vi.hoisted(() => ({
  map: { addControl: vi.fn(), on: vi.fn(), resize: vi.fn(), remove: vi.fn(), flyTo: vi.fn(), getZoom: () => 6, loaded: () => false },
  markers: [] as { at: [number, number] | null; removed: boolean }[],
}));
vi.mock('../../utils/webgl', () => ({ isWebGLAvailable: () => true }));
vi.mock('maplibre-gl', () => ({
  addProtocol: vi.fn(),
  Map: vi.fn(function FakeMap() { return map; }),
  NavigationControl: vi.fn(),
  Marker: vi.fn(function FakeMarker() {
    const state = { at: null as [number, number] | null, removed: false };
    markers.push(state);
    const marker = {
      setLngLat: (at: [number, number]) => { state.at = at; return marker; },
      addTo: () => marker, on: () => marker, remove: () => { state.removed = true; },
    };
    return marker;
  }),
}));

import { LocationPicker } from './LocationPicker';

const JAM = { lat: 34.3964, lng: 64.5161 };
const HERAT = { lat: 34.3529, lng: 62.2040 };

beforeEach(() => { markers.length = 0; map.flyTo.mockClear(); });

describe('LocationPicker on a map that has not loaded', () => {
  it('stands its pin on the value, and moves it as the value moves', () => {
    const { rerender } = render(<LocationPicker value={JAM} onChange={vi.fn()} />);
    expect(markers).toEqual([{ at: [JAM.lng, JAM.lat], removed: false }]);
    rerender(<LocationPicker value={HERAT} onChange={vi.fn()} />);
    expect(markers).toEqual([{ at: [HERAT.lng, HERAT.lat], removed: false }]);
    expect(map.flyTo).toHaveBeenLastCalledWith({ center: [HERAT.lng, HERAT.lat], zoom: 6 });
  });
});
