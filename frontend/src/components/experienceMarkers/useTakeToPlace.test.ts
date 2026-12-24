import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import type * as maplibregl from 'maplibre-gl';
import { canBeTold, useWayBack, zoomToTellApart } from './useTakeToPlace';

const KHM = [16.3617, 48.2038] as const;
const NATURAL_HISTORY = [16.3597, 48.2052] as const;
const SCHONBRUNN = [16.3122, 48.1845] as const;

describe('how close the list takes the reader to a place', () => {
  it('comes near enough to tell the Kunsthistorisches Museum from the museum across the square', () => {
    const zoom = zoomToTellApart(KHM, [SCHONBRUNN, NATURAL_HISTORY], 10.6);
    expect(zoom).toBeGreaterThan(12.5);
    expect(zoom).toBeLessThan(14.5);
  });

  it('stays where the reader is when the place is clear of the rest already', () => {
    expect(zoomToTellApart(KHM, [SCHONBRUNN], 12)).toBe(12);
    expect(zoomToTellApart(KHM, [NATURAL_HISTORY], 17)).toBe(17);
  });

  it('stops at the streets for two places in one building, and at the land round a place alone', () => {
    expect(zoomToTellApart(KHM, [KHM], 10)).toBe(15);
    expect(zoomToTellApart(KHM, [], 4)).toBe(8);
  });

  it('measures the short way across the antimeridian', () => {
    expect(zoomToTellApart([179.99, -16.8], [[-179.99, -16.8]], 5)).toBeCloseTo(zoomToTellApart([10, -16.8], [[10.02, -16.8]], 5), 5);
  });
});

describe('whether the place can be told already', () => {
  const at = (zoom: number, x: number, y: number, covered = 0) => ({
    getZoom: () => zoom, project: () => ({ x, y }), getPadding: () => ({ bottom: covered }),
    getContainer: () => ({ clientWidth: 390, clientHeight: 844 }),
  }) as unknown as maplibregl.Map;

  it('can, where its dot is in view and clear of the rest, so the map stays still', () => {
    expect(canBeTold(at(15, 200, 300), KHM, [NATURAL_HISTORY])).toBe(true);
    expect(canBeTold(at(9, 200, 300), KHM, [])).toBe(true);
  });

  it('cannot in a crowd, off the screen, or where the heat stands for the dots', () => {
    expect(canBeTold(at(11, 200, 300), KHM, [NATURAL_HISTORY])).toBe(false);
    expect(canBeTold(at(15, 500, 300), KHM, [NATURAL_HISTORY])).toBe(false);
    expect(canBeTold(at(1, 200, 300), KHM, [])).toBe(false);
  });

  it('cannot under the sheet a phone holds over the map', () => {
    expect(canBeTold(at(15, 200, 600), KHM, [])).toBe(true);
    expect(canBeTold(at(15, 200, 600, 420), KHM, [])).toBe(false);
  });
});

function fakeMap() {
  let view = { lng: 16.37, lat: 48.2, zoom: 10.6 };
  let ended: (() => void) | null = null;
  const flyTo = vi.fn();
  const map = {
    getCenter: () => ({ lng: view.lng, lat: view.lat }), getZoom: () => view.zoom,
    once: (_: string, then: () => void) => { ended = then; }, flyTo,
  } as unknown as maplibregl.Map;
  return { map, flyTo, moveTo: (next: typeof view) => { view = next; }, land: () => { ended?.(); ended = null; } };
}

function tripTo(fake: ReturnType<typeof fakeMap>) {
  const hook = renderHook(({ regionId, openId }) => useWayBack(fake.map, regionId, openId), {
    initialProps: { regionId: 2459 as number | null, openId: null as number | null },
  });
  const open = (openId: number, view: { lng: number; lat: number; zoom: number }) => {
    hook.result.current();
    hook.rerender({ regionId: 2459, openId });
    fake.moveTo(view);
    fake.land();
  };
  return { ...hook, open };
}

const AT_KHM = { lng: 16.3617, lat: 48.2038, zoom: 13.2 };
const AT_BELVEDERE = { lng: 16.3809, lat: 48.1915, zoom: 13.2 };

describe('the way back from it', () => {
  it('returns the map to the view it left once the place is closed', () => {
    const fake = fakeMap();
    const { open, rerender } = tripTo(fake);
    open(16597, AT_KHM);
    rerender({ regionId: 2459, openId: null });
    expect(fake.flyTo).toHaveBeenCalledWith({ center: { lng: 16.37, lat: 48.2 }, zoom: 10.6, duration: 800 });
  });

  it('returns to the first view from the second place', () => {
    const fake = fakeMap();
    const { open, rerender } = tripTo(fake);
    open(16597, AT_KHM);
    open(16588, AT_BELVEDERE);
    rerender({ regionId: 2459, openId: null });
    expect(fake.flyTo).toHaveBeenCalledWith(expect.objectContaining({ zoom: 10.6 }));
  });

  it('leaves a map the reader has moved where they put it', () => {
    const fake = fakeMap();
    const { open, rerender } = tripTo(fake);
    open(16597, AT_KHM);
    fake.moveTo({ ...AT_KHM, lng: 16.4 });
    rerender({ regionId: 2459, openId: null });
    expect(fake.flyTo).not.toHaveBeenCalled();
  });

  it('leaves a map on its way to another region alone', () => {
    const fake = fakeMap();
    const { open, rerender } = tripTo(fake);
    open(16597, AT_KHM);
    rerender({ regionId: 2450, openId: 16597 });
    rerender({ regionId: 2450, openId: null });
    expect(fake.flyTo).not.toHaveBeenCalled();
  });
});
