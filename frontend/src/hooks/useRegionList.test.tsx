/**
 * Europe holds more places than a list may be read to, so its list keeps the
 * best known of each kind and leaves out the Theatre of Marcellus. With
 * Archaeology chosen, that kind is read for itself and joined to what is there
 * (#3410).
 */
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Experience } from '../api/experiences';

const { read } = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock('../api/experiences', () => ({ fetchExperiencesByRegion: read, fetchPastRegionList: vi.fn() }));

import { useRegionList } from './useRegionList';

const place = (id: number, name: string) => ({ id, name }) as Experience;
const ACROPOLIS = place(1, 'Acropolis');
const POMPEII = place(2, 'Pompeii');
const MARCELLUS = place(3, 'Theatre of Marcellus');

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
const names = (places: readonly Experience[]) => places.map(each => each.name);

describe('useRegionList', () => {
  beforeEach(() => {
    read.mockReset();
    read.mockImplementation(async (_region: number, { kindId }: { kindId?: number }) => (kindId === undefined
      ? { experiences: [ACROPOLIS, POMPEII], total: 8625, noLonger: [] }
      : { experiences: [POMPEII, MARCELLUS], total: 2, noLonger: [] }));
  });

  it('holds the portraits of the people of the kind chosen beside those of the cut list', async () => {
    const [mozart, zweig] = [{ image_url: 'Mozart.jpg' }, { image_url: 'Zweig.jpg' }];
    read.mockImplementation(async (_region: number, { kindId }: { kindId?: number }) => (kindId === undefined
      ? { experiences: [ACROPOLIS], total: 8625, noLonger: [], portraits: { Q254: mozart } }
      : { experiences: [POMPEII], total: 1, noLonger: [], portraits: { Q78491: zweig } }));
    const { result } = renderHook(() => useRegionList(6737, null, 11), { wrapper });
    await waitFor(() => expect(result.current.portraits).toEqual({ Q254: mozart, Q78491: zweig }));
  });

  it('says how much of a cut list is here', async () => {
    const { result } = renderHook(() => useRegionList(6737, null, null), { wrapper });
    await waitFor(() => expect(result.current.listCut).toEqual({ shown: 2, total: 8625, zoomReads: true, kindChosen: false, retry: null }));
    expect(result.current.allKindsCut).toBe(true);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('reads the kind chosen whole, each place once', async () => {
    const { result } = renderHook(() => useRegionList(6737, null, 1), { wrapper });
    await waitFor(() => expect(names(result.current.listed)).toEqual(['Acropolis', 'Pompeii', 'Theatre of Marcellus']));
    expect(result.current.listCut).toBeNull();
    // The region's own list still ends early, whatever kind is chosen: the count on *Places* asks this.
    expect(result.current.allKindsCut).toBe(true);
    expect(result.current.regionCut).toBe(false);
  });

  it.each([
    ['from afar', null],
    ['zoomed in, with every place in view read', { west: 23, south: 37, east: 24, north: 38, zoom: 11 }],
  ])('keeps the best known places where the kind chosen did not load, and reads it again when asked: %s', async (_seen, view) => {
    let down = true;
    read.mockImplementation(async (_region: number, { kindId, box }: { kindId?: number; box?: object }) => {
      if (box) return { experiences: [ACROPOLIS], total: 1, noLonger: [] };
      if (kindId === undefined) return { experiences: [ACROPOLIS, POMPEII], total: 8625, noLonger: [] };
      if (down) throw new Error('down');
      return { experiences: [POMPEII, MARCELLUS], total: 2, noLonger: [] };
    });
    const { result } = renderHook(() => useRegionList(6737, view, 1), { wrapper });
    await waitFor(() => expect(result.current.listCut?.retry).toBeTruthy());
    if (view) await waitFor(() => expect(read).toHaveBeenCalledWith(6737, expect.objectContaining({ box: expect.anything() })));
    await waitFor(() => expect(result.current.listCut?.retry).toBeTruthy());
    expect(names(result.current.listed)).toEqual(['Acropolis', 'Pompeii']);
    down = false;
    act(() => result.current.listCut!.retry!());
    await waitFor(() => expect(names(result.current.listed)).toContain('Theatre of Marcellus'));
    expect(result.current.listCut).toBeNull();
  });

  it('asks once for a region whose list is whole', async () => {
    read.mockResolvedValue({ experiences: [ACROPOLIS], total: 1, noLonger: [] });
    const { result } = renderHook(() => useRegionList(6959, null, 1), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(read).toHaveBeenCalledTimes(1);
    expect(result.current.listCut).toBeNull();
  });
});
