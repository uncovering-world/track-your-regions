import { expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { ListRow } from './wallRows';
import { useCardsOfRows } from './useCardsOfRows';

const { ahead } = vi.hoisted(() => ({ ahead: vi.fn() }));
vi.mock('../../hooks/usePlaceCard', () => ({ useCardsAhead: ahead }));

/** Rows of one place each, by their ids, a house of two people under each of them. */
const rowsOf = (ids: number[]) => ids.map(id => ({ kind: 'place', key: `${id}`, place: { id } })) as unknown as ListRow[];

it('counts from the rows on screen where a house is listed under two people', () => {
  renderHook(() => useCardsOfRows(rowsOf([5, 6, 7, 8, 5, 9]), { startIndex: 4, endIndex: 5 }));
  expect(ahead.mock.lastCall?.slice(1)).toEqual([4, 5]);
});

it('names no row while none is drawn', () => {
  renderHook(() => useCardsOfRows(rowsOf([5, 6]), null));
  expect(ahead.mock.lastCall?.slice(1)).toEqual([0, -1]);
});
