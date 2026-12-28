import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ExperienceLocationsResponse } from '../../api/experiences';

const state = vi.hoisted(() => ({ address: null as { regionId: number | null; experienceId: number | null; pointId?: number | null } | null }));
const read = vi.hoisted(() => vi.fn());
vi.mock('../../hooks/useAppAddress', () => ({ useAppAddress: () => ({ address: state.address }) }));
vi.mock('../../api/experiences', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../api/experiences')>()), fetchExperienceLocations: read,
}));

import { placeFrame, useMapStart, useOpenedOn, useOpeningPlace } from './openingPlace';
import { RECKONED } from './useMapInteractions';

const pin = (id: number, longitude: number, latitude: number, over = {}) => ({ id, experience_id: 1, longitude, latitude, in_region: true, unread: false, ...over });
const answer = (locations: object[], over = {}) => ({ experienceId: 1, locations, ...over }) as unknown as ExperienceLocationsResponse;
const PRADO = answer([pin(21796, -3.692222, 40.413889)]);

const opened = <T = ReturnType<typeof useOpeningPlace>>(read = useOpeningPlace as () => T) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderHook(() => read(), {
    wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
};

beforeEach(() => { read.mockReset(); });

describe('the place a page is opened on', () => {
  it('is waited for, and then is what the map is built on', async () => {
    state.address = { regionId: 2428, experienceId: 21796 };
    read.mockResolvedValue(PRADO);
    const { result } = opened();
    expect(result.current).toBeUndefined();
    await waitFor(() => expect(result.current).toEqual({
      regionId: 2428, placeId: 21796, partId: null, box: [-3.692222, 40.413889, -3.692222, 40.413889], maxZoom: 14, isPart: false,
    }));
    expect(read).toHaveBeenCalledExactlyOnceWith(21796, 2428);
  });

  it('is none where the read fails, and none that is waited for where the address names no place', async () => {
    state.address = { regionId: 2428, experienceId: 21796 };
    read.mockRejectedValue(new Error('down'));
    const { result } = opened();
    await waitFor(() => expect(result.current).toBeNull());
    state.address = { regionId: 2428, experienceId: null };
    expect(opened().result.current).toBeNull();
    expect(read).toHaveBeenCalledOnce();
  });

  it('stays the first one when the reader opens another', async () => {
    state.address = { regionId: 2428, experienceId: 21796 };
    read.mockResolvedValue(PRADO);
    const { result, rerender } = opened();
    await waitFor(() => expect(result.current?.placeId).toBe(21796));
    state.address = { regionId: 2459, experienceId: 16597 };
    rerender();
    expect(result.current?.placeId).toBe(21796);
  });
});

describe('a map built on a place', () => {
  const builtOn = { regionId: 2428, placeId: 21796, partId: null, box: [-3.7, 40.4, -3.7, 40.4] as [number, number, number, number], maxZoom: 14, isPart: false };
  const EUROPE = { id: 2428, focusBbox: [-25, 34, 60, 72] as [number, number, number, number] };
  const PRADO_VIEW = { center: { lng: -3.69, lat: 40.41 }, zoom: 14 };
  // A fit on the globe is reckoned from where the map stands: from the street, Europe comes out too near and too low.
  let at: { center: unknown; zoom: number } = PRADO_VIEW;
  const steps: unknown[] = [];
  const map = {
    getCenter: () => at.center, getZoom: () => at.zoom, getBearing: () => 0, getPitch: () => 0, jumpTo: (to: typeof at, event?: object) => { at = to; steps.push(event); },
    cameraForBounds: () => {
      if (at.zoom > 10) return { center: [17, 58], zoom: 3.6 };
      return at.zoom > 3 ? { center: [17, 53], zoom: 3 } : { center: [17, 54], zoom: 3.2 };
    },
    getContainer: () => ({ clientWidth: 800, clientHeight: 600 }), getPadding: () => ({ bottom: 0 }),
  } as unknown as Parameters<ReturnType<typeof useOpenedOn>['noteLoad']>[0];
  const on = () => renderHook(({ region }) => useOpenedOn(builtOn, region), { initialProps: { region: EUROPE as typeof EUROPE | null } });

  it('says so with the frame of its region from the load on, and no more once the place has been closed, though Back opens it again', () => {
    state.address = { regionId: 2428, experienceId: 21796 };
    const { result, rerender } = on();
    expect(result.current.isOnPlace).toBe(true);
    act(() => result.current.noteLoad(map));
    expect(result.current.openedOn).toMatchObject({ placeId: 21796, region: { center: { lng: 17, lat: 53 }, zoom: 3 } });
    expect(at).toEqual({ ...PRADO_VIEW, bearing: 0, pitch: 0 });
    // None of the steps is the reader's own move.
    expect(steps).toEqual([RECKONED, RECKONED, RECKONED]);
    state.address = { regionId: null, experienceId: null };
    rerender({ region: null });
    expect(result.current.openedOn).toBeNull();
    state.address = { regionId: 2428, experienceId: 21796 };
    rerender({ region: EUROPE });
    expect(result.current.openedOn).toBeNull();
  });

  it('goes back to the whole world where its region has no box of its own', () => {
    state.address = { regionId: 2428, experienceId: 21796 };
    const { result } = renderHook(() => useOpenedOn(builtOn, { id: 2428, focusBbox: null }));
    act(() => result.current.noteLoad(map));
    expect(result.current.openedOn).toMatchObject({ placeId: 21796, region: { center: { lng: 15, lat: 28 } } });
  });

  it('is built on the region where the place was closed while it was read', async () => {
    state.address = { regionId: 2428, experienceId: 21796 };
    let answerNow = (_: ExperienceLocationsResponse) => {};
    read.mockReturnValue(new Promise<ExperienceLocationsResponse>((resolve) => { answerNow = resolve; }));
    const { result, rerender } = opened(() => useMapStart(true, 2428));
    state.address = { regionId: 2428, experienceId: null };
    rerender();
    act(() => answerNow(PRADO));
    await waitFor(() => expect(result.current).toBeNull());
  });

  it('is built on the region where the reader went to another part while the first was read', async () => {
    state.address = { regionId: 2658, experienceId: 3395, pointId: 3396 };
    let answerNow = (_: ExperienceLocationsResponse) => {};
    read.mockReturnValue(new Promise<ExperienceLocationsResponse>((resolve) => { answerNow = resolve; }));
    const { result, rerender } = opened(() => useMapStart(true, 2658));
    state.address = { regionId: 2658, experienceId: 3395, pointId: 3397 };
    rerender();
    act(() => answerNow(answer([pin(3396, 11.77, 42.25), pin(3397, 12.1, 42)])));
    await waitFor(() => expect(result.current).toBeNull());
  });

  it('says nothing where the place was closed before the map had loaded', () => {
    state.address = { regionId: 2428, experienceId: null };
    const { result } = on();
    act(() => result.current.noteLoad(map));
    expect(result.current).toMatchObject({ isOnPlace: false, openedOn: null });
  });
});

describe('what the map frames of it', () => {
  it('is every place of a site, those outside the region and the unread ones left out', () => {
    expect(placeFrame(answer([
      pin(1, 14.48, 40.75), pin(2, 14.35, 40.81), pin(3, 2.3, 48.8, { in_region: false }), pin(4, 14.4, 45, { unread: true }),
    ]))).toEqual({ box: [14.35, 40.75, 14.48, 40.81], maxZoom: 12, isPart: false });
  });

  it('is the one part a link names, and every place where the site shows no such part', () => {
    const site = answer([pin(1, 14.48, 40.75), pin(2, 14.35, 40.81)]);
    expect(placeFrame(site, 2)).toEqual({ box: [14.35, 40.81, 14.35, 40.81], maxZoom: 14, isPart: true });
    expect(placeFrame(site, 9)).toEqual(placeFrame(site));
    const grounds = { ...site, partGrounds: { 2: { extent: [14.34, 40.8, 14.36, 40.82], shape_min_zoom: 13 } } } as unknown as ExperienceLocationsResponse;
    expect(placeFrame(grounds, 2)).toEqual({ box: [14.34, 40.8, 14.36, 40.82], maxZoom: 13, isPart: true });
  });

  it('is an outline or a line whole, and nothing for a place without a point', () => {
    const ground = { shape: 'line', pin: [12.8216, 55.5764], extent: [12.77, 55.563, 12.896, 55.5855], shape_min_zoom: 13 };
    expect(placeFrame(answer([], { ground }))).toEqual({ box: ground.extent, maxZoom: 13, isPart: false });
    expect(placeFrame(answer([]))).toBeNull();
  });

  it('is the short way round for places either side of the antimeridian', () => {
    expect(placeFrame(answer([pin(1, 179.5, -16.5), pin(2, -179.6, -16.8)]))?.box).toEqual([179.5, -16.8, -179.6, -16.5]);
  });
});
