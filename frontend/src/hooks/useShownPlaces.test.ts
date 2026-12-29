/** What of a region the list and the map both draw, by what the reader chose. */

import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Experience } from '../api/experiences';
import { useShownPlaces } from './useShownPlaces';

const chosen = vi.hoisted(() => ({
  placeFilter: { kindId: null as number | null, notSeen: false, onlyNew: false, name: '' },
  kindNarrowings: new Map<string, { type: string | null }>(),
  selectedExperienceId: null as number | null,
  workVenues: null as ReadonlySet<number> | null,
  getExperienceById: (_id: number): Experience | undefined => undefined,
}));
vi.mock('./useRegionWorks', () => ({ useWorkVenueIds: () => chosen.workVenues }));
vi.mock('./useExperienceContext', () => ({ useExperienceContext: () => chosen }));
vi.mock('./useVisitedExperiences', () => {
  const visits = { visitedStatusOf: (id: number) => (id === 1 ? 'visited' : 'not_visited') };
  return { useVisitedExperiences: () => visits };
});

const place = (id: number, name: string, kindId: number, type: string | null, isNew = false) => ({
  id, name, kind_id: kindId, type, is_new: isNew,
  kinds: [{ kind_id: kindId, kind_name: `Kind ${kindId}`, kind_priority: kindId, type }],
}) as unknown as Experience;

const VIENNA = [
  place(1, 'Karlskirche', 4, 'church'),
  place(2, "St. Stephen's Cathedral", 4, 'cathedral', true),
  place(3, 'Albertina', 2, null),
];
chosen.getExperienceById = id => VIENNA.find(each => each.id === id);
const shown = () => renderHook(() => useShownPlaces(VIENNA)).result.current.map(each => each.id);

beforeEach(() => {
  chosen.placeFilter = { kindId: null, notSeen: false, onlyNew: false, name: '' };
  chosen.kindNarrowings = new Map();
  chosen.selectedExperienceId = null;
  chosen.workVenues = null;
});

describe('useShownPlaces', () => {
  it('finds a place by the person who lived there, with their kind chosen', () => {
    chosen.placeFilter = { ...chosen.placeFilter, kindId: 11, name: 'isaac newton' };
    const manor = {
      ...place(9, 'Woolsthorpe Manor', 6, null),
      kinds: [{ kind_id: 6, kind_name: 'Museums', kind_priority: 6, type: null },
        { kind_id: 11, kind_name: "Famous people's places", kind_priority: 11, type: null }],
      marked_lives: [{ label: 'Isaac Newton', acts: ['born'] }],
    } as unknown as Experience;
    expect(renderHook(() => useShownPlaces([manor])).result.current).toHaveLength(1);
  });

  it('hands back the same list as another place opens, so no dot is worked out again', () => {
    const { result, rerender } = renderHook(() => useShownPlaces(VIENNA));
    const before = result.current;
    chosen.selectedExperienceId = 2;
    rerender();
    expect(result.current).toBe(before);
  });

  it('shows every place until the reader chooses', () => { expect(shown()).toEqual([1, 2, 3]); });

  it('shows the places that hold a work while works are listed, whatever was chosen among the places', () => {
    chosen.placeFilter = { ...chosen.placeFilter, notSeen: true, name: 'karl' };
    chosen.workVenues = new Set([1, 3]);
    expect(shown()).toEqual([1, 3]);
  });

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
