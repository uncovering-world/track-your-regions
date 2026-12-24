/** What of a region the list and the map both draw, by what the reader chose. */

import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Experience } from '../api/experiences';
import { useShownPlaces } from './useShownPlaces';

const chosen = vi.hoisted(() => ({
  placeFilter: { kindId: null as number | null, notSeen: false, onlyNew: false, name: '' },
  kindNarrowings: new Map<string, { type: string | null }>(),
  selectedExperienceId: null as number | null,
}));
vi.mock('./useExperienceContext', () => ({ useExperienceContext: () => chosen }));
vi.mock('./useVisitedExperiences', () => ({
  useVisitedExperiences: () => ({ visitedStatusOf: (id: number) => (id === 1 ? 'visited' : 'not_visited') }),
}));

const place = (id: number, name: string, kindId: number, type: string | null, isNew = false) => ({
  id, name, kind_id: kindId, type, is_new: isNew,
  kinds: [{ kind_id: kindId, kind_name: `Kind ${kindId}`, kind_priority: kindId, type }],
}) as unknown as Experience;

const VIENNA = [
  place(1, 'Karlskirche', 4, 'church'),
  place(2, "St. Stephen's Cathedral", 4, 'cathedral', true),
  place(3, 'Albertina', 2, null),
];
const shown = () => renderHook(() => useShownPlaces(VIENNA)).result.current.map(each => each.id);

beforeEach(() => {
  chosen.placeFilter = { kindId: null, notSeen: false, onlyNew: false, name: '' };
  chosen.kindNarrowings = new Map();
  chosen.selectedExperienceId = null;
});

describe('useShownPlaces', () => {
  it('shows every place until the reader chooses', () => { expect(shown()).toEqual([1, 2, 3]); });

  it.each([
    ['one kind', { kindId: 4 }, [1, 2]],
    ['what they have not seen', { notSeen: true }, [2, 3]],
    ['what is new', { onlyNew: true }, [2]],
    ['a name', { name: 'albert' }, [3]],
  ])('shows %s', (_what, filter, ids) => {
    chosen.placeFilter = { ...chosen.placeFilter, ...filter };
    expect(shown()).toEqual(ids);
  });

  it('shows one type of a kind, and the other kinds as they were', () => {
    chosen.kindNarrowings = new Map([['Kind 4', { type: 'cathedral' }]]);
    expect(shown()).toEqual([2, 3]);
  });

  it('keeps the open place whatever is chosen', () => {
    chosen.placeFilter = { ...chosen.placeFilter, kindId: 2 };
    chosen.selectedExperienceId = 1;
    expect(shown()).toEqual([1, 3]);
  });
});
