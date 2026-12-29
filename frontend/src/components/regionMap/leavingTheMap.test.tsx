/**
 * The pointer goes from the map straight onto a row of the list of regions. The browser says `mouseout`,
 * on which React marks the row, and only then `mouseleave`, so what the map forgets it forgets before.
 */
import { createRef } from 'react';
import { expect, it, vi } from 'vitest';
import { render, renderHook, screen } from '@testing-library/react';
import type { MapRef } from 'react-map-gl/maplibre';
import { useMapInteractions } from './useMapInteractions';

const hover = vi.hoisted(() => ({ id: null as number | null }));
vi.mock('../../hooks/useRegionHover', () => ({ useRegionHoverActions: () => ({ setHoveredRegionId: (id: number | null) => { hover.id = id; } }) }));
vi.mock('../../hooks/useNavigation', () => ({
  useNavigation: () => ({
    selectedDivision: null, selectedWorldView: { id: 5 }, setSelectedDivision: () => {}, isCustomWorldView: true, selectedRegion: null, setSelectedRegion: () => {}, regionBreadcrumbs: [],
  }),
}));
vi.mock('../../api', () => ({ fetchDivision: vi.fn() }));

const ALBANIA = 101;

/** What a browser sends as the pointer leaves `from` for `to`, in its order. */
function pass(from: Element, map: Element, to: Element) {
  from.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: to }));
  if (!map.contains(to)) map.dispatchEvent(new MouseEvent('mouseleave', { relatedTarget: to }));
}

function openMap() {
  const box = createRef<HTMLDivElement>();
  render(<div><div ref={box}><canvas data-testid="canvas" /><button>Zoom in</button></div><p onMouseEnter={() => { hover.id = ALBANIA; }}>Albania</p><p>Header</p></div>);
  const map = box.current!;
  const mapRef = { current: { getMap: () => ({ getContainer: () => map }) } as unknown as MapRef };
  renderHook(() => useMapInteractions({
    mapRef, mapLoaded: true, metadataById: {}, viewingRegionId: 'all-leaf', contextLayerCount: 0, areRegionsHidden: false, arePlacesDrawn: false, isOnPlace: false, isBuiltOnPlace: false,
  }));
  return map;
}

it('leaves the row marked that the pointer went to', () => {
  const map = openMap();
  pass(screen.getByTestId('canvas'), map, screen.getByText('Albania'));
  expect(hover.id).toBe(ALBANIA);
});

it('forgets the region it left, and none while the pointer is on the map', () => {
  const map = openMap();
  hover.id = 7;
  pass(screen.getByTestId('canvas'), map, screen.getByText('Zoom in'));
  expect(hover.id).toBe(7);
  pass(screen.getByText('Zoom in'), map, screen.getByText('Header'));
  expect(hover.id).toBeNull();
});
