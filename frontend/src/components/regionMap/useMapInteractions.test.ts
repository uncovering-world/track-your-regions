import { describe, expect, it, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { MapLayerMouseEvent, MapRef } from 'react-map-gl/maplibre';
import { openingView, unframedView, selectionDuration, useMapInteractions, wholeWorldZoom, WORLD_MIDDLE, WORLD_ZOOM } from './useMapInteractions';

const mockNavigation = {
  selectedDivision: null,
  selectedWorldView: { id: 9001 },
  setSelectedDivision: vi.fn(),
  isCustomWorldView: true,
  selectedRegion: null as Record<string, unknown> | null,
  setSelectedRegion: vi.fn(),
  regionBreadcrumbs: [],
};

vi.mock('../../hooks/useNavigation', () => ({ useNavigation: () => mockNavigation }));
const hovered = vi.hoisted(() => vi.fn());
vi.mock('../../hooks/useRegionHover', () => ({ useRegionHoverActions: () => ({ setHoveredRegionId: hovered }) }));
vi.mock('../../api', () => ({ fetchDivision: vi.fn() }));
vi.mock('../../utils/mapUtils', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../utils/mapUtils')>()), smartFitBounds: vi.fn(),
}));

import { MARKER_LAYERS } from '../experienceMarkers/scene';
import { onAGlobe, smartFitBounds } from '../../utils/mapUtils';

const mockedFit = smartFitBounds as unknown as ReturnType<typeof vi.fn>;

/** A map whose camera stands at `zoom` in a container of these CSS pixels. */
const at = (zoom: number, height = 800, width = 900, covered = 0) => ({
  getZoom: () => zoom,
  getBearing: () => 0,
  getCenter: () => ({ lng: 15, lat: 45 }),
  getContainer: () => ({ clientHeight: height, clientWidth: width }) as HTMLElement,
  getPadding: () => ({ top: 0, right: 0, bottom: covered, left: 0 }),
});

/** The map the hook is handed, with the listeners its hover effect adds. */
function mapAt(zoom: number, height = 800): MapRef {
  const container = { addEventListener: vi.fn(), removeEventListener: vi.fn() };
  return { ...at(zoom, height), getMap: () => ({ getContainer: () => container }), flyTo: vi.fn(), fitBounds: vi.fn() } as unknown as MapRef;
}

/** Open the map on Testland, as a page opened on its address does. */
function openOnRegion(map: MapRef, mapLoaded = true, isOnPlace = false) {
  mockNavigation.selectedRegion = {
    id: 9001, name: 'Testland', focusBbox: [10, 40, 20, 50], anchorPoint: [15, 45],
  };
  const mapRef = { current: map };
  return renderHook(({ loaded, onPlace = isOnPlace }: { loaded: boolean; onPlace?: boolean }) => useMapInteractions({
    mapRef, mapLoaded: loaded, metadataById: {}, viewingRegionId: 9001, contextLayerCount: 0, areRegionsHidden: false, arePlacesDrawn: false, isOnPlace: onPlace, isBuiltOnPlace: isOnPlace,
  }), { initialProps: { loaded: mapLoaded } as { loaded: boolean; onPlace?: boolean } });
}

beforeEach(() => {
  mockedFit.mockReset();
  mockNavigation.selectedRegion = null;
});

describe('the flight to a selection (#1842)', () => {
  it('frames the region at once from the whole world the map opens on', () => {
    expect(selectionDuration(at(WORLD_ZOOM), 400)).toBe(0);
    expect(selectionDuration(at(0.4), 500)).toBe(0);
  });

  it('frames it at once from the whole globe, whatever the size of the map it fills', () => {
    const whole = wholeWorldZoom({ clientWidth: 1600, clientHeight: 1440 });
    expect(selectionDuration(at(whole, 1440, 1600), 400)).toBe(0);
    expect(selectionDuration(at(whole + 0.2, 1440, 1600), 400)).toBe(400);
  });

  it('opens the globe as large as the shorter side of the map lets it be', () => {
    expect(wholeWorldZoom({ clientWidth: 390, clientHeight: 100 })).toBe(0);
    const wide = wholeWorldZoom({ clientWidth: 2048, clientHeight: 900 });
    expect(wholeWorldZoom({ clientWidth: 900, clientHeight: 2048 })).toBe(wide);
    expect(wholeWorldZoom({ clientWidth: 2048, clientHeight: 1800 })).toBeCloseTo(wide + 1, 5);
  });

  it('opens the globe whole over a phone\'s sheet, and frames a region at once from there', () => {
    const phone = { clientWidth: 390, clientHeight: 720 };
    const whole = wholeWorldZoom(phone, 447);
    // The room left is lower than the map is wide, so the globe is as large as a map of that height lets it be.
    expect(whole).toBe(wholeWorldZoom({ clientWidth: 390, clientHeight: 720 - 447 }));
    expect(whole).toBeLessThan(wholeWorldZoom(phone));
    expect(openingView(phone as HTMLElement, null, 447)).toMatchObject({ zoom: whole });
    expect(selectionDuration(at(whole, 720, 390, 447), 400)).toBe(0);
    expect(selectionDuration(at(whole + 0.2, 720, 390, 447), 400)).toBe(400);
  });

  it('flies from a region, so the movement says where the next one lies', () => {
    expect(selectionDuration(at(4.2), 400)).toBe(400);
    expect(selectionDuration(at(3), 500)).toBe(500);
  });

  it('is the duration the region selection is framed with', () => {
    for (const [zoom, duration] of [[WORLD_ZOOM, 0], [5, 400]]) {
      mockedFit.mockReset();
      mockNavigation.selectedRegion = null;
      const { rerender } = renderHook(() => useMapInteractions({
        mapRef: { current: mapAt(zoom) }, mapLoaded: true, metadataById: {}, viewingRegionId: 9001, contextLayerCount: 0, areRegionsHidden: false, arePlacesDrawn: false, isOnPlace: false, isBuiltOnPlace: false,
      }));
      mockNavigation.selectedRegion = { id: 9001, name: 'Testland', focusBbox: [10, 40, 20, 50], anchorPoint: [15, 45] };
      rerender();
      expect(mockedFit).toHaveBeenCalledWith(expect.anything(), [10, 40, 20, 50], expect.objectContaining({ duration }));
    }
  });
});

describe('the region a page is opened on', () => {
  const area = { clientWidth: 780, clientHeight: 870 } as HTMLElement;

  it('is the view the map is built with, so no tile of the whole world is asked for', () => {
    expect(openingView(area, [10, 40, 20, 50])).toEqual({
      bounds: [[10, 40], [20, 50]],
      fitBoundsOptions: { padding: { top: 60, right: 60, bottom: 60, left: 60 }, maxZoom: 12 },
      padding: { top: 0, right: 0, bottom: 0, left: 0 },
    });
  });

  it('is only the middle of its box where the map is framed once it is a globe', () => {
    expect(unframedView([10, 40, 20, 50], 300)).toEqual({ longitude: 15, latitude: 45, zoom: WORLD_ZOOM, padding: { top: 0, right: 0, bottom: 300, left: 0 } });
  });

  it("fits the box to what a phone's sheet leaves of the map", () => {
    expect(openingView(area, [10, 40, 20, 50], 300)).toMatchObject({
      fitBoundsOptions: { padding: { top: 210, right: 60, bottom: 210, left: 60 } },
      padding: { top: 0, right: 0, bottom: 300, left: 0 },
    });
  });

  it('is measured the short way round where it crosses the antimeridian', () => {
    expect(openingView(area, [170, -20, -170, -10])).toMatchObject({ bounds: [[170, -20], [190, -10]] });
  });

  it('settles Fiji, over the dateline, by the frame it was built with and not by its anchor', () => {
    const map = mapAt(7);
    mockNavigation.selectedRegion = { id: 3505, name: 'Fiji', focusBbox: [177, -21, -178, -12], anchorPoint: [179.5, -16.5] };
    renderHook(() => useMapInteractions({
      mapRef: { current: map }, mapLoaded: true, metadataById: {}, viewingRegionId: 3505, contextLayerCount: 0, areRegionsHidden: false, arePlacesDrawn: false, isOnPlace: false, isBuiltOnPlace: false,
    }));
    expect(map.fitBounds).toHaveBeenCalledExactlyOnceWith([[177, -21], [182, -12]], expect.objectContaining({ duration: 0 }));
    expect(mockedFit).not.toHaveBeenCalled();
  });

  it('frames a continent as a globe shows it, as the framing at the load does', () => {
    const [west, south, east, north] = onAGlobe([-25, 34, 69, 82]);
    expect(openingView(area, [-25, 34, 69, 82])).toMatchObject({ bounds: [[west, south], [east, north]] });
    expect([north, east - west < 94]).toEqual([72, true]);
  });

  it('leaves the whole world where the address names no region, or its box is not known', () => {
    expect(openingView(area, null)).toMatchObject({ ...WORLD_MIDDLE, zoom: wholeWorldZoom(area) });
    expect(openingView(null, [10, 40, 20, 50])).toMatchObject({ ...WORLD_MIDDLE, zoom: WORLD_ZOOM });
  });

  it('is not framed on a map built on a place of it, and the next region is flown to', () => {
    expect(openingView(area, [-3.69, 40.41, -3.69, 40.41], 0, 14)).toMatchObject({ fitBoundsOptions: { maxZoom: 14 } });
    const map = mapAt(14);
    const { rerender } = openOnRegion(map, false, true);
    rerender({ loaded: true });
    expect(map.fitBounds).not.toHaveBeenCalled();
    expect(mockedFit).not.toHaveBeenCalled();
    mockNavigation.selectedRegion = { id: 9002, name: 'Otherland', focusBbox: [30, 40, 40, 50], anchorPoint: [35, 45] };
    rerender({ loaded: true });
    expect(mockedFit).toHaveBeenCalledOnce();
  });

  it('is framed at the load where its place was closed before it, and not once more where it is closed after', () => {
    const early = mapAt(14);
    openOnRegion(early, false, true).rerender({ loaded: true, onPlace: false });
    expect(early.fitBounds).toHaveBeenCalledOnce();
    const late = mapAt(14);
    const { rerender } = openOnRegion(late, false, true);
    rerender({ loaded: true, onPlace: true });
    rerender({ loaded: true, onPlace: false });
    expect(late.fitBounds).not.toHaveBeenCalled();
    expect(mockedFit).not.toHaveBeenCalled();
  });

  it('gives way to the world at the load where the reader had left for it from a place the map was built on', () => {
    for (const onPlace of [true, false]) {
      const map = mapAt(14);
      const { rerender } = openOnRegion(map, false, onPlace);
      mockNavigation.selectedRegion = null;
      rerender({ loaded: true, onPlace: false });
      expect(map.flyTo).toHaveBeenCalledTimes(onPlace ? 1 : 0);
    }
  });

  it('gives way to the world at the load where it has no box and its place was closed before it', () => {
    const map = mapAt(14);
    const { rerender } = openOnRegion(map, false, true);
    mockNavigation.selectedRegion = { id: 9001, name: 'Testland', focusBbox: null, anchorPoint: null };
    rerender({ loaded: true, onPlace: false });
    expect(map.flyTo).toHaveBeenCalledOnce();
  });

  it('is settled at the load without a flight, and the next region is flown to', () => {
    const map = mapAt(5);
    const { rerender } = openOnRegion(map, false);
    expect(mockedFit).not.toHaveBeenCalled();
    rerender({ loaded: true });
    expect(map.fitBounds).toHaveBeenCalledExactlyOnceWith([[10, 40], [20, 50]], { padding: 60, maxZoom: 12, duration: 0 });
    expect(mockedFit).not.toHaveBeenCalled();

    mockNavigation.selectedRegion = { id: 9002, name: 'Otherland', focusBbox: [30, 40, 40, 50], anchorPoint: [35, 45] };
    rerender({ loaded: true });
    expect(mockedFit).toHaveBeenLastCalledWith(map, [30, 40, 40, 50], expect.objectContaining({ duration: 400 }));
  });
});

describe('the regions round one whose places are drawn', () => {
  const VIENNA = 2459;
  const LOWER_AUSTRIA = 2454;

  /** Point at, and press, `regionId`, with a dot drawn there or not. */
  function pointAt(regionId: number, { hidden = false, dot = false } = {}) {
    const canvas = { style: { cursor: 'unset' } };
    const map = mapAt(9);
    const pin = { layer: { id: MARKER_LAYERS[0] }, properties: { experienceId: 4954 }, geometry: { type: 'Point', coordinates: [16, 48] } };
    Object.assign(map, {
      getCanvas: () => canvas,
      getMap: () => ({
        getContainer: () => ({ addEventListener: vi.fn(), removeEventListener: vi.fn() }),
        getLayer: (id: string) => (id === MARKER_LAYERS[0] ? {} : undefined),
        queryRenderedFeatures: () => (dot ? [pin] : []),
      }),
    });
    mockNavigation.selectedRegion = { id: VIENNA, name: 'Vienna', hasSubregions: false, focusBbox: null };
    const { result } = renderHook(() => useMapInteractions({
      mapRef: { current: map }, mapLoaded: true, metadataById: {}, viewingRegionId: 2450, contextLayerCount: 0,
      areRegionsHidden: hidden, arePlacesDrawn: true, isOnPlace: false, isBuiltOnPlace: false,
    }));
    hovered.mockClear();
    mockNavigation.setSelectedRegion.mockClear();
    const event = {
      point: { x: 1, y: 1 }, features: [{ layer: { id: 'region-fill' }, properties: { region_id: regionId, name: 'Somewhere' } }],
    } as unknown as MapLayerMouseEvent;
    result.current.handleMouseMove(event);
    result.current.handleMapClick(event);
    return { cursor: canvas.style.cursor, named: hovered.mock.lastCall?.[0], opened: mockNavigation.setSelectedRegion.mock.lastCall?.[0]?.id };
  }

  it('names the region next door and goes to it: Lower Austria from Vienna', () => {
    expect(pointAt(LOWER_AUSTRIA)).toEqual({ cursor: 'pointer', named: LOWER_AUSTRIA, opened: LOWER_AUSTRIA });
  });

  it('leaves the open region itself alone, so a dot just missed opens nothing', () => {
    expect(pointAt(VIENNA)).toEqual({ cursor: '', named: null, opened: undefined });
  });

  it('gives a dot over the region next door to its place', () => {
    expect(pointAt(LOWER_AUSTRIA, { dot: true })).toMatchObject({ named: null, opened: undefined });
  });

  it('answers for no region where the places have the map to themselves', () => {
    expect(pointAt(LOWER_AUSTRIA, { hidden: true })).toMatchObject({ named: undefined, opened: undefined });
  });
});
