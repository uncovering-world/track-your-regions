/** The folds that end the list: what a fold keeps back is counted whole, and opened it lists what the reader chose. */

import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Experience } from '../../api/experiences';
import type { RegionTail } from '../../hooks/useRegionTail';

const chosen = vi.hoisted(() => ({ name: '' }));
vi.mock('@tanstack/react-query', () => ({ useQuery: () => ({ data: undefined }) }));
vi.mock('../shared/pastYear', () => ({ usePastYear: () => null }));
vi.mock('../../hooks/useVisitedExperiences', () => ({ useVisitedExperiences: () => ({ visitedStatusOf: () => 'not_visited' }) }));
vi.mock('../../hooks/useExperienceContext', () => ({
  useExperienceContext: () => ({
    placeFilter: { kindId: null, notSeen: false, onlyNew: false, name: chosen.name },
    kindNarrowings: new Map(), kindTypeIndex: new Map(), selectedExperienceId: null,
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
  beforeEach(() => { chosen.name = ''; });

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
