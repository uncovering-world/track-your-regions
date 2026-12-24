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

interface At { lng: number; lat: number; zoom: number }

/** A camera that ends one flight before it begins the next, as MapLibre's does. */
function fakeMap() {
  let view: At = { lng: 16.37, lat: 48.2, zoom: 10.6 };
  let bound: At | null = null;
  const heard: Record<string, Array<{ then: (e: object) => void; once: boolean }>> = { movestart: [], moveend: [] };
  const fire = (event: string, e: object = {}) => {
    const now = heard[event];
    heard[event] = now.filter(each => !each.once);
    now.forEach(each => each.then(e));
  };
  const stop = () => { if (bound) { bound = null; fire('moveend'); } };
  const flyTo = vi.fn(({ center, zoom }: { center: { lng: number; lat: number }; zoom: number }) => {
    stop();
    bound = { ...center, zoom };
    fire('movestart');
  });
  const map = {
    getCenter: () => ({ lng: view.lng, lat: view.lat }), getZoom: () => view.zoom, flyTo, stop,
    on: (event: string, then: () => void) => { heard[event].push({ then, once: false }); },
    once: (event: string, then: () => void) => { heard[event].push({ then, once: true }); },
    off: (event: string, then: () => void) => { heard[event] = heard[event].filter(each => each.then !== then); },
  } as unknown as maplibregl.Map;
  return {
    map, flyTo,
    land: () => { if (bound) { view = bound; stop(); } },
    /** Half the way to where the map is bound. */
    fly: () => { if (bound) view = { lng: (view.lng + bound.lng) / 2, lat: (view.lat + bound.lat) / 2, zoom: (view.zoom + bound.zoom) / 2 }; },
    drag: (to: At) => { stop(); fire('movestart', { originalEvent: {} }); view = to; fire('moveend'); },
    view: () => view,
  };
}

function tripTo(fake: ReturnType<typeof fakeMap>) {
  const at = { regionId: 2459 as number | null, placeId: null as number | null, partId: null as number | null, isLeaving: false };
  const hook = renderHook(open => useWayBack(fake.map, open), { initialProps: at });
  const open = (placeId: number, { lng, lat, zoom }: At, partId: number | null = null) => {
    hook.result.current(partId !== null);
    fake.map.flyTo({ center: { lng, lat }, zoom });
    hook.rerender({ ...at, placeId, partId });
  };
  const close = () => hook.rerender(at);
  const closePart = (placeId: number) => hook.rerender({ ...at, placeId });
  return { ...hook, at, open, close, closePart };
}

const VIENNA = { lng: 16.37, lat: 48.2, zoom: 10.6 };
const AT_KHM = { lng: 16.3617, lat: 48.2038, zoom: 13.2 };
const AT_BELVEDERE = { lng: 16.3809, lat: 48.1915, zoom: 13.2 };

describe('the way back from a place the map was built on', () => {
  const EUROPE = { lng: 12, lat: 52, zoom: 3 };
  const openedOn = { placeId: 16597, partId: null, isPart: false, region: { center: { lng: EUROPE.lng, lat: EUROPE.lat } as maplibregl.LngLat, zoom: EUROPE.zoom } };
  const closed = (before: (fake: ReturnType<typeof fakeMap>) => void) => {
    const fake = fakeMap();
    const { rerender } = renderHook(({ placeId }) => useWayBack(fake.map, { regionId: 2428, placeId, partId: null, isLeaving: false }, openedOn), { initialProps: { placeId: 16597 as number | null } });
    before(fake);
    rerender({ placeId: null });
    fake.land();
    return fake.view();
  };

  it('leads to its region, which the map has not shown yet', () => {
    expect(closed(() => undefined)).toEqual(EUROPE);
  });

  it('is kept while a part a link named, which the place no longer holds, leaves the address', () => {
    const fake = fakeMap();
    const toNoPart = { ...openedOn, partId: 99 };
    const { rerender } = renderHook(({ partId }) => useWayBack(
      fake.map, { regionId: 2428, placeId: 16597, partId, isLeaving: false }, toNoPart,
    ), { initialProps: { partId: 99 as number | null } });
    rerender({ partId: null });
    expect(fake.flyTo).not.toHaveBeenCalled();
  });

  it('is not taken once the reader has moved the map', () => {
    expect(closed(fake => fake.drag(AT_BELVEDERE))).toEqual(AT_BELVEDERE);
  });
});

describe('the way back from it', () => {
  it('returns the map to the view it left once the place is closed', () => {
    const fake = fakeMap();
    const { open, close } = tripTo(fake);
    open(16597, AT_KHM);
    fake.land();
    close();
    fake.land();
    expect(fake.view()).toEqual(VIENNA);
  });

  it('returns to the first view from the second place', () => {
    const fake = fakeMap();
    const { open, close } = tripTo(fake);
    open(16597, AT_KHM);
    fake.land();
    open(16588, AT_BELVEDERE);
    fake.land();
    close();
    fake.land();
    expect(fake.view()).toEqual(VIENNA);
  });

  it('returns from a place closed before the map has come to it', () => {
    const fake = fakeMap();
    const { open, close } = tripTo(fake);
    open(16597, AT_KHM);
    fake.fly();
    close();
    fake.land();
    expect(fake.view()).toEqual(VIENNA);
  });

  it('returns to the first view from a place opened while the map was on its way, there or back', () => {
    const fake = fakeMap();
    const { open, close } = tripTo(fake);
    open(16597, AT_KHM);
    fake.fly();
    open(16588, AT_BELVEDERE);
    fake.land();
    close();
    fake.fly();
    open(16597, AT_KHM);
    fake.land();
    close();
    fake.land();
    expect(fake.view()).toEqual(VIENNA);
  });

  it('leaves a map the reader has moved where they put it, on the way too', () => {
    for (const before of ['land', 'fly'] as const) {
      const fake = fakeMap();
      const { open, close } = tripTo(fake);
      open(16597, AT_KHM);
      fake[before]();
      fake.drag({ ...AT_KHM, lng: 16.4 });
      close();
      expect(fake.flyTo).toHaveBeenCalledTimes(1);
    }
  });

  it('leaves a map taken elsewhere since, as back to what the list shows', () => {
    const fake = fakeMap();
    const { open, close } = tripTo(fake);
    open(16597, AT_KHM);
    fake.land();
    fake.map.flyTo({ center: { lng: 16.2, lat: 48.1 }, zoom: 11 });
    fake.land();
    close();
    expect(fake.flyTo).toHaveBeenCalledTimes(2);
  });

  it('leaves a map on its way to another region alone', () => {
    const fake = fakeMap();
    const { at, open, rerender } = tripTo(fake);
    open(16597, AT_KHM);
    rerender({ ...at, regionId: 2450, placeId: 16597 });
    rerender({ ...at, regionId: 2450 });
    expect(fake.flyTo).toHaveBeenCalledTimes(1);
  });

  it('leaves the map where it is once the address names another region, which the map does not show yet', () => {
    const fake = fakeMap();
    const { at, open, rerender } = tripTo(fake);
    open(16597, AT_KHM);
    fake.land();
    rerender({ ...at, isLeaving: true });
    expect(fake.flyTo).toHaveBeenCalledTimes(1);
  });
});

describe('the way back from a part of a place', () => {
  const NECROPOLISES = 3395;
  const BOTH = { lng: 11.94, lat: 42.13, zoom: 9 };
  const AT_MONTEROZZI = { lng: 11.77, lat: 42.25, zoom: 13 };
  const AT_BANDITACCIA = { lng: 12.1, lat: 42, zoom: 13 };

  it('leads to the view of its place, and from there to the one before', () => {
    const fake = fakeMap();
    const { open, close, closePart } = tripTo(fake);
    open(NECROPOLISES, BOTH);
    fake.land();
    open(NECROPOLISES, AT_MONTEROZZI, 3396);
    fake.land();
    open(NECROPOLISES, AT_BANDITACCIA, 3397);
    fake.land();
    closePart(NECROPOLISES);
    fake.land();
    expect(fake.view()).toEqual(BOTH);
    close();
    fake.land();
    expect(fake.view()).toEqual(VIENNA);
  });

  it('leads to the first view where the part was opened from it, and where both are left at once', () => {
    const direct = fakeMap();
    const straight = tripTo(direct);
    straight.open(NECROPOLISES, AT_MONTEROZZI, 3396);
    direct.land();
    straight.closePart(NECROPOLISES);
    direct.land();
    expect(direct.view()).toEqual(VIENNA);

    const fake = fakeMap();
    const { open, close } = tripTo(fake);
    open(NECROPOLISES, BOTH);
    fake.land();
    open(NECROPOLISES, AT_MONTEROZZI, 3396);
    fake.land();
    close();
    fake.land();
    expect(fake.view()).toEqual(VIENNA);
  });

  it('is not taken once the reader has moved the map', () => {
    const fake = fakeMap();
    const { open, closePart } = tripTo(fake);
    open(NECROPOLISES, AT_MONTEROZZI, 3396);
    fake.land();
    fake.drag(AT_BANDITACCIA);
    closePart(NECROPOLISES);
    expect(fake.view()).toEqual(AT_BANDITACCIA);
  });
});
