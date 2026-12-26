/** The places a region's list ends before, read as the map comes near them. */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { WHOLE_REGION_LIMIT } from '@tyr/shared/catalogue';
import type { Experience } from '../api/experiences';
import type { MapView } from '../utils/viewBounds';

const { mockFetchByRegion } = vi.hoisted(() => ({ mockFetchByRegion: vi.fn() }));
vi.mock('../api/experiences', async (importOriginal) => ({
  ...await importOriginal<typeof import('../api/experiences')>(), fetchExperiencesByRegion: mockFetchByRegion,
}));

import { useRowsInView } from './useRowsInView';

const EUROPE = 2428;
const MOLDOVA: MapView = { west: 26.6, south: 45.4, east: 30.2, north: 48.5, zoom: 7 };
const CHISINAU: MapView = { west: 28.7, south: 46.9, east: 29, north: 47.1, zoom: 11 };
const ESTONIA: MapView = { west: 23.5, south: 57.5, east: 28.2, north: 59.7, zoom: 7 };
const FROM_AFAR: MapView = { west: -25, south: 33, east: 60, north: 72, zoom: 3 };
const answer = (ids: number[], total = ids.length, region = EUROPE) => ({
  region: { id: region }, experiences: ids.map(id => ({ id, name: `Place ${id}` }) as Experience), total, noLonger: [], crowdedOut: [],
});

function show(first: { regionId?: number; view: MapView | null; asked?: boolean }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return renderHook(({ regionId = EUROPE, view, asked = true }: typeof first) => useRowsInView({ regionId, view, asked }), { wrapper, initialProps: first });
}

describe('the places in view a long list ends before', () => {
  beforeEach(() => { mockFetchByRegion.mockReset().mockResolvedValue(answer([1, 2])); });

  it.each([
    ['from afar', { view: FROM_AFAR }],
    ['of a list that is whole', { view: MOLDOVA, asked: false }],
    ['before the map has a view', { view: null }],
  ])('asks nothing %s', (_when, props) => {
    const { result } = show(props);
    expect(result.current).toMatchObject({ rows: [], whole: false });
    expect(mockFetchByRegion).not.toHaveBeenCalled();
  });

  it('reads what the map shows once, however near it then comes', async () => {
    const { result, rerender } = show({ view: MOLDOVA });
    await waitFor(() => expect(result.current).toMatchObject({ whole: true, rows: [{ id: 1 }, { id: 2 }] }));
    const { box, limit } = mockFetchByRegion.mock.calls[0][1];
    expect(limit).toBe(WHOLE_REGION_LIMIT);
    expect(box.west).toBeLessThanOrEqual(MOLDOVA.west);
    expect(box.north).toBeGreaterThanOrEqual(MOLDOVA.north);

    rerender({ view: CHISINAU });
    expect(result.current.whole).toBe(true);
    expect(mockFetchByRegion).toHaveBeenCalledTimes(1);
  });

  it('reads again where the map goes past what was read, and is not whole until it has', async () => {
    const { result, rerender } = show({ view: MOLDOVA });
    await waitFor(() => expect(result.current.whole).toBe(true));
    mockFetchByRegion.mockResolvedValue(answer([3]));
    rerender({ view: ESTONIA });
    expect(result.current.whole).toBe(false);
    await waitFor(() => expect(result.current).toMatchObject({ whole: true, rows: [{ id: 1 }, { id: 2 }, { id: 3 }] }));
  });

  it('keeps the rows somebody may be reading when the map goes elsewhere or far out, and asks nothing when it comes back', async () => {
    const { result, rerender } = show({ view: MOLDOVA });
    await waitFor(() => expect(result.current.rows).toHaveLength(2));
    rerender({ view: FROM_AFAR });
    expect(result.current).toMatchObject({ whole: false, rows: [{ id: 1 }, { id: 2 }] });
    mockFetchByRegion.mockResolvedValue(answer([3]));
    rerender({ view: ESTONIA });
    await waitFor(() => expect(result.current.rows).toHaveLength(3));
    rerender({ view: MOLDOVA });
    expect(result.current.whole).toBe(true);
    expect(mockFetchByRegion).toHaveBeenCalledTimes(2);
  });

  it('reads a nearer view again where the one read was itself too full', async () => {
    mockFetchByRegion.mockResolvedValue(answer([1], 6000));
    const { result, rerender } = show({ view: MOLDOVA });
    await waitFor(() => expect(result.current.rows).toHaveLength(1));
    expect(result.current.whole).toBe(false);
    mockFetchByRegion.mockResolvedValue(answer([1, 9]));
    rerender({ view: CHISINAU });
    await waitFor(() => expect(result.current).toMatchObject({ whole: true, rows: [{ id: 1 }, { id: 9 }] }));
  });

  it("never hands one region another's places", async () => {
    const { result, rerender } = show({ view: MOLDOVA });
    await waitFor(() => expect(result.current.whole).toBe(true));
    mockFetchByRegion.mockReturnValue(new Promise(() => {}));
    rerender({ regionId: 903, view: MOLDOVA });
    expect(result.current).toMatchObject({ rows: [], whole: false });
  });
});
