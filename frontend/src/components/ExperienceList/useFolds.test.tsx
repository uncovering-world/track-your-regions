/** The folds that end the list: what a fold keeps back is counted whole, and opened it lists what the reader chose. */

import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Experience } from '../../api/experiences';
import type { RegionTail } from '../../hooks/useRegionTail';

const chosen = vi.hoisted(() => ({ name: '', kindId: null as number | null }));
vi.mock('../../hooks/useRegionWorks', () => ({ useWorkVenueIds: () => null }));
vi.mock('@tanstack/react-query', () => ({ useQuery: () => ({ data: undefined }) }));
vi.mock('../shared/pastYear', () => ({ usePastYear: () => null }));
vi.mock('../../hooks/useVisitedExperiences', () => ({ useVisitedExperiences: () => ({ visitedStatusOf: () => 'not_visited' }) }));
vi.mock('../../hooks/useExperienceContext', () => ({
  useExperienceContext: () => ({
    placeFilter: { kindId: chosen.kindId, notSeen: false, onlyNew: false, name: chosen.name },
    kindNarrowings: new Map(), kindTypeIndex: new Map([['Places of worship', { kindId: 4, offer: { types: [], worldwide: false }, size: 2 }]]), selectedExperienceId: null,
    noLonger: { open: new Set(), toggle: vi.fn() },
  }),
}));

import { useFolds } from './useFolds';

const place = (id: number, name: string) => ({ id, name, kind_id: 4, kinds: [] }) as unknown as Experience;
const input = {
  tail: { counts: [], open: new Set(), places: new Map(), failed: new Set(), toggle: vi.fn() } as unknown as RegionTail,
  tailCountState: 'ready' as const, gone: [], rejected: [place(1, 'Karlskirche'), place(2, 'Votivkirche')],
};
const opened = () => {
  const { result } = renderHook(() => useFolds(input));
  act(() => result.current[0].onToggle());
  return result.current[0];
};

describe('useFolds', () => {
  beforeEach(() => { chosen.name = ''; chosen.kindId = null; });

  it('keeps of what was rejected the chosen kind alone', () => {
    chosen.kindId = 4;
    expect(opened()).toMatchObject({ label: 'Rejected (2)' });
    chosen.kindId = 2;
    expect(renderHook(() => useFolds(input)).result.current).toEqual([]);
  });

  it('folds a crowded kind the list names, though the kinds were not read', () => {
    const tail = { ...input.tail, counts: [{ kindId: 4, type: 'church', count: 3 }] } as RegionTail;
    expect(renderHook(() => useFolds({ ...input, tail })).result.current[0]).toMatchObject({ key: 'tail:4' });
  });

  it('lists all it keeps back while nothing is chosen', () => {
    expect(opened()).toMatchObject({ label: 'Rejected (2)', open: true, places: [{ id: 1 }, { id: 2 }] });
  });

  it('lists of it what the reader looks for, by the same name as the list above', () => {
    chosen.name = 'votiv';
    expect(opened()).toMatchObject({ label: 'Rejected (2)', places: [{ id: 2 }] });
  });

  it('says why an opened fold is empty', () => {
    chosen.name = 'albertina';
    expect(opened()).toMatchObject({ places: [], note: 'None of these is what you chose.' });
  });
});
