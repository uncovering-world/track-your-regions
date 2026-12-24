/**
 * A card the region's list ends before: Europe holds more places than one list
 * takes, and a link to one it does not reach has to open that place, not Europe.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router';
import { CARDS_WITH_LIST, WHOLE_REGION_LIMIT } from '@tyr/shared/catalogue';
import type { Experience } from '../api/experiences';
import { ApiError } from '../api/fetchUtils';

const { mockFetchByRegion, mockFetchOne } = vi.hoisted(() => ({ mockFetchByRegion: vi.fn(), mockFetchOne: vi.fn() }));
vi.mock('../api/experiences', async (importOriginal) => ({
  ...await importOriginal<typeof import('../api/experiences')>(),
  fetchExperiencesByRegion: mockFetchByRegion, fetchExperience: mockFetchOne,
}));

import { ExperienceProvider, useExperienceContext } from './useExperienceContext';

const WORSHIP = 4;
const EUROPE = 2428;
const place = (id: number, name: string) => ({ id, name, type: 'church', kind_id: WORSHIP, kind_name: 'Places of worship' }) as Experience;
const BORGUND = place(70_001, 'Borgund Stave Church');
const LISTED = Array.from({ length: WHOLE_REGION_LIMIT }, (_, i) => place(i + 1, `Church ${i + 1}`));
const answer = (experiences: Experience[], total = experiences.length) => ({ experiences, total, noLonger: [], crowdedOut: [] });

function open(id: number) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <MemoryRouter initialEntries={[`/wv/2/r/${EUROPE}/e/${id}`]}>
      <QueryClientProvider client={client}>
        <ExperienceProvider regionId={EUROPE} isExploring>{children}</ExperienceProvider>
      </QueryClientProvider>
    </MemoryRouter>
  );
  return renderHook(() => ({ ctx: useExperienceContext(), at: useLocation().pathname }), { wrapper });
}

const ofOneKind = () => mockFetchByRegion.mock.calls.filter(([, options]) => options.kindId !== undefined);

describe("a card past the end of the region's list", () => {
  beforeEach(() => {
    mockFetchByRegion.mockReset();
    mockFetchByRegion.mockImplementation((_region: number, { kindId }: { kindId?: number }) => Promise.resolve(
      kindId === undefined ? answer(LISTED, WHOLE_REGION_LIMIT + 600) : answer([LISTED[0], BORGUND])));
    mockFetchOne.mockReset();
    mockFetchOne.mockImplementation((id: number) => Promise.resolve({ id, name: 'x', kinds: [{ kind_id: WORSHIP }] }));
  });

  it('opens, and is in the list while it is open', async () => {
    const { result } = open(BORGUND.id);

    await waitFor(() => expect(result.current.ctx.getExperienceById(BORGUND.id)).toBe(BORGUND));
    expect(ofOneKind()).toEqual([[EUROPE, { includeChildren: false, limit: WHOLE_REGION_LIMIT, kindId: WORSHIP, cards: CARDS_WITH_LIST }]]);
    expect(result.current.ctx.experiences).toHaveLength(WHOLE_REGION_LIMIT + 1);
    await waitFor(() => expect(result.current.at).toBe(`/wv/2/r/${EUROPE}/e/${BORGUND.id}-borgund-stave-church`));

    act(() => { result.current.ctx.setSelectedExperienceId(null); });
    await waitFor(() => expect(result.current.ctx.experiences).toHaveLength(WHOLE_REGION_LIMIT));
  });

  it("is dropped where the kind's own list lacks it too", async () => {
    const { result } = open(80_002);
    await waitFor(() => expect(result.current.at).toBe(`/wv/2/r/${EUROPE}`));
  });

  it('moves to the place it was folded into', async () => {
    mockFetchOne.mockResolvedValue({ id: BORGUND.id, name: BORGUND.name, kinds: [{ kind_id: WORSHIP }] });
    const { result } = open(80_003);
    await waitFor(() => expect(result.current.at).toBe(`/wv/2/r/${EUROPE}/e/${BORGUND.id}-borgund-stave-church`));
    await waitFor(() => expect(result.current.ctx.getExperienceById(BORGUND.id)).toBe(BORGUND));
  });

  it.each([
    ['the place', () => mockFetchOne.mockRejectedValue(new ApiError('down', 500, 'down', undefined))],
    ["its kind's list", () => mockFetchByRegion.mockImplementation((_region: number, { kindId }: { kindId?: number }) => (
      kindId === undefined ? Promise.resolve(answer(LISTED, WHOLE_REGION_LIMIT + 600)) : Promise.reject(new ApiError('down', 500, 'down', undefined))))],
  ])('keeps its address when the read of %s fails', async (_what, fail) => {
    fail();
    const { result } = open(BORGUND.id);
    await waitFor(() => expect(result.current.ctx.experiences).toHaveLength(WHOLE_REGION_LIMIT));
    await waitFor(() => expect(mockFetchOne).toHaveBeenCalled());
    await new Promise(resolve => { setTimeout(resolve, 50); });
    expect(result.current.at).toBe(`/wv/2/r/${EUROPE}/e/${BORGUND.id}`);
  });

  it('asks nothing more of a list that is whole', async () => {
    mockFetchByRegion.mockResolvedValue(answer(LISTED.slice(0, 3)));
    const { result } = open(BORGUND.id);
    await waitFor(() => expect(result.current.at).toBe(`/wv/2/r/${EUROPE}`));
    expect(ofOneKind()).toEqual([]);
  });
});
