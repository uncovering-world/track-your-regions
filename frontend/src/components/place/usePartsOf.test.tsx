import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Experience } from '../../api/experiences';
import { usePartsOf } from './usePartsOf';

const LISTED = { id: 1, name: 'Belvedere' } as Experience;
const LEFT_OUT = { id: 2, name: 'Pestsäule' } as Experience;
const part = (id: number, experienceId: number) => ({ id, experience_id: experienceId, name: null, in_region: true });

const context = vi.hoisted(() => ({
  regionId: 5, selectedPointId: null as number | null, tail: { card: null as unknown }, tailPoints: {} as Record<number, unknown[]>,
  getExperienceById: () => undefined,
}));
const batch = vi.hoisted(() => ({ locationsByExperience: {} as Record<number, unknown[]>, locationsResolved: true }));
const cardPlaces = vi.hoisted(() => ({ read: async (): Promise<unknown> => ({ locations: [] }) }));
vi.mock('../../api/experienceCardQueries', () => ({
  cardPlacesQuery: (id: number) => ({ queryKey: ['card-places', id], queryFn: () => cardPlaces.read() }),
}));
vi.mock('../../hooks/useExperienceContext', () => ({ useExperienceContext: () => context }));
vi.mock('../../hooks/useNavigation', () => ({ useNavigation: () => ({ selectedRegion: { id: 5, name: 'Wien' } }) }));
vi.mock('../../hooks/useRegionLocations', () => ({ useRegionLocations: () => batch }));

/** One client for as long as a hook is on screen, since a new one at each render reads everything again. */
const client = () => {
  const held = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return function Client({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={held}>{children}</QueryClientProvider>;
  };
};
const read = (place: Experience) => renderHook(() => usePartsOf(place), { wrapper: client() }).result.current;

describe('usePartsOf', () => {
  beforeEach(() => {
    Object.assign(context, { tail: { card: null }, tailPoints: {}, selectedPointId: null });
    Object.assign(batch, { locationsByExperience: { 1: [part(11, 1)] }, locationsResolved: true });
  });

  it("answers a listed place from the region's own points, once they are in", () => {
    expect(read(LISTED)).toMatchObject({ locations: [{ id: 11 }], locationsResolved: true });

    batch.locationsResolved = false;
    expect(read(LISTED).locationsResolved).toBe(false);
  });

  it('waits for the points of a place the list leaves out, which the region does not hold', () => {
    context.tail = { card: LEFT_OUT };
    expect(read(LEFT_OUT).locationsResolved).toBe(false);

    context.tailPoints = { 2: [part(21, 2)] };
    expect(read(LEFT_OUT)).toMatchObject({ locations: [{ id: 21 }], locationsResolved: true });
  });

  it('waits for nothing more of a place the list leaves out and the region holds', () => {
    context.tail = { card: LISTED };
    expect(read(LISTED)).toMatchObject({ locations: [{ id: 11 }], locationsResolved: true });
  });

  it('has no step to take from a part outside the region until the groups of a long list are read', async () => {
    const outside = Array.from({ length: 11 }, (_, i) => ({ ...part(100 + i, 1), in_region: false }));
    batch.locationsByExperience = { 1: [part(11, 1), ...outside] };
    context.selectedPointId = 100;
    let answer: (places: unknown) => void = () => {};
    cardPlaces.read = () => new Promise(resolve => { answer = resolve; });
    const { result } = renderHook(() => usePartsOf(LISTED), { wrapper: client() });
    expect(result.current).toMatchObject({ pointSteps: null, stepsPending: true });

    answer({ locations: outside.map((loc, i) => ({ id: loc.id, region_path: i < 3 ? 'Italy' : 'France' })) });
    await waitFor(() => expect(result.current.stepsPending).toBe(false));
    expect(result.current.pointSteps?.ids).toEqual([100, 101, 102]);
  });

  it('knows the steps of a part in the region at once', () => {
    batch.locationsByExperience = { 1: Array.from({ length: 12 }, (_, i) => part(100 + i, 1)) };
    context.selectedPointId = 100;
    cardPlaces.read = () => new Promise(() => {});
    const { result } = renderHook(() => usePartsOf(LISTED), { wrapper: client() });
    expect(result.current.pointSteps?.ids).toHaveLength(12);
    expect(result.current.stepsPending).toBe(false);
  });

  it('calls a listed place with no point in the region settled', () => {
    batch.locationsByExperience = {};
    expect(read(LISTED).locationsResolved).toBe(true);
  });
});
