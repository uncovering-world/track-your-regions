import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, renderHook } from '@testing-library/react';

const arrived = vi.fn();

beforeEach(() => { vi.resetModules(); arrived.mockClear(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

/** The hook, from a module that has fetched nothing yet, and the browser's word that it is idle. */
async function look(regionIsOpen: boolean, placeIsNamed: boolean) {
  vi.doMock('./OpenPlace', () => { arrived(); return { OpenPlace: () => null }; });
  const waiting: (() => void)[] = [];
  vi.stubGlobal('requestIdleCallback', (tell: () => void) => waiting.push(tell));
  vi.stubGlobal('cancelIdleCallback', () => { waiting.length = 0; });
  const { usePlacePageAhead, openPlaceHere } = await import('./placePageAhead');
  const { unmount } = renderHook(() => usePlacePageAhead(regionIsOpen, placeIsNamed));
  return { waiting, unmount, openPlaceHere };
}

it('fetches nothing on the map of the world', async () => {
  const { waiting } = await look(false, false);
  expect(waiting).toHaveLength(0);
  expect(arrived).not.toHaveBeenCalled();
});

it('fetches the page of a place once a region is open and the browser is idle', async () => {
  const { waiting, openPlaceHere } = await look(true, false);
  expect(arrived).not.toHaveBeenCalled();
  expect(openPlaceHere()).toBeNull();
  waiting[0]();
  await vi.waitFor(() => expect(openPlaceHere()).not.toBeNull());
  expect(arrived).toHaveBeenCalledOnce();
});

it('fetches it at once where the address names a place', async () => {
  await look(true, true);
  await vi.waitFor(() => expect(arrived).toHaveBeenCalledOnce());
});

it('drops the fetch where the region is left first', async () => {
  const { waiting, unmount } = await look(true, false);
  unmount();
  expect(waiting).toHaveLength(0);
});
