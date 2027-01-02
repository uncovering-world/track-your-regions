/** Whose places the map shows together: how it begins, and everything that ends it (#3462). */

import { act, fireEvent, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Experience } from '../api/experiences';

const life = (qid: string, label: string) => ({ qid, label, who: null, acts: ['lived'], near: false, from_year: null, until_year: null });
const [MARY, BURNS] = [life('Q131412', 'Mary, Queen of Scots'), life('Q81960', 'Robert Burns')];
const place = (id: number, lives: object[], over: object = {}) => ({ id, name: `Place ${id}`, kinds: [], marked_lives: lives, ...over }) as unknown as Experience;
const SCOTLAND = [place(1, [MARY]), place(2, [MARY, BURNS]), place(3, [BURNS]), place(4, [life('Q9682', 'Elizabeth II')])];
const START = {
  experiences: SCOTLAND, experiencesLoading: false, kindAwaited: false, listCut: null as { retry: (() => Promise<unknown>) | null } | null, regionId: 3082 as number | null,
  isExploring: true, placeFilter: { kindId: 11 as number | null }, selectedExperienceId: null as number | null,
};
const screenOf = vi.hoisted(() => ({ now: {} as Record<string, unknown> }));
vi.mock('./useExperienceContext', () => ({ useExperienceContext: () => screenOf.now }));
vi.mock('./useShownPlaces', () => ({ useShownPlaces: (places: unknown) => places }));

import { ShownPersonProvider, useShownPerson } from './useShownPerson';

function open() {
  const { result, rerender } = renderHook(() => useShownPerson(), { wrapper: ShownPersonProvider });
  return {
    get: () => result.current,
    press: (qid = MARY.qid) => act(() => result.current.toggle(qid)),
    becomes: (over: Partial<typeof START>) => { screenOf.now = { ...screenOf.now, ...over }; rerender(); },
  };
}
beforeEach(() => { screenOf.now = START; });

describe("a person's places shown together", () => {
  it('is offered for the people with several places in the region', () => {
    expect([...open().get().people.keys()]).toEqual([MARY.qid, BURNS.qid]);
  });

  it('is offered for nobody in the list of another kind', () => {
    screenOf.now = { ...START, placeFilter: { kindId: null } };
    expect(open().get().people.size).toBe(0);
  });

  it('leaves out a place a curator rejected', () => {
    screenOf.now = { ...START, experiences: [place(1, [MARY]), place(2, [MARY], { is_rejected: true })] };
    expect(open().get().people.size).toBe(0);
  });

  it('begins with a press, ends with a second, and goes over to another person', () => {
    const { get, press } = open();
    press();
    expect(get().shown).toMatchObject({ qid: MARY.qid, name: 'Mary, Queen of Scots', placeIds: new Set([1, 2]), isWhole: true });
    const first = get().shown?.press;
    press(BURNS.qid);
    expect(get().shown).toMatchObject({ qid: BURNS.qid, placeIds: new Set([2, 3]) });
    expect(get().shown?.press).not.toBe(first);
    press(BURNS.qid);
    expect(get().shown).toBeNull();
  });

  it('ends with Escape, but for one that closed something else', () => {
    const { get, press } = open();
    press();
    const closesAMenu = (event: KeyboardEvent) => event.preventDefault();
    document.body.addEventListener('keydown', closesAMenu);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    document.body.removeEventListener('keydown', closesAMenu);
    expect(get().shown).not.toBeNull();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(get().shown).toBeNull();
  });

  it('goes on with a place of theirs open, and ends with one that is not', () => {
    const { get, press, becomes } = open();
    press();
    becomes({ selectedExperienceId: 2 });
    expect(get().shown).not.toBeNull();
    becomes({ selectedExperienceId: 3 });
    expect(get().shown).toBeNull();
    becomes({ selectedExperienceId: null });
    expect(get().shown).toBeNull();
  });

  it.each([
    ['the region', { regionId: 2428 }],
    ['the kind', { placeFilter: { kindId: 1 } }],
    ['the list', { isExploring: false }],
    ['a filter that leaves them one place', { experiences: SCOTLAND.slice(1) }],
  ])('ends with %s, and does not come back with it', (_, over) => {
    const { get, press, becomes } = open();
    press();
    becomes(over);
    expect(get().shown).toBeNull();
    becomes(START);
    expect(get().shown).toBeNull();
  });

  it('waits for the list of another year, and ends where they are not in it', () => {
    const { get, press, becomes } = open();
    press();
    const { press: pressed } = get().shown!;
    becomes({ experiences: [], experiencesLoading: true });
    expect(get().shown).toBeNull();
    becomes({ experiences: SCOTLAND, experiencesLoading: false });
    expect(get().shown?.press).toBe(pressed);
    becomes({ experiences: [], experiencesLoading: true });
    becomes({ experiences: SCOTLAND.slice(2), experiencesLoading: false });
    expect(get().shown).toBeNull();
  });
});

describe('where the list of the region is cut', () => {
  it("is not whole until the kind's own rows are read", () => {
    const { get, press, becomes } = open();
    becomes({ kindAwaited: true });
    press();
    expect(get().shown?.isWhole).toBe(false);
    becomes({ kindAwaited: false });
    expect(get().shown?.isWhole).toBe(true);
  });

  it.each([['come', true], ['fail again', false]])('asks for them again where they did not load, and goes on once they %s', async (_, loads) => {
    let settle = () => {};
    const retry = vi.fn(() => new Promise((resolve, reject) => { settle = () => (loads ? resolve(null) : reject(new Error('offline'))); }));
    screenOf.now = { ...START, listCut: { retry } };
    const { get, press } = open();
    press();
    expect(retry).toHaveBeenCalledOnce();
    expect(get().shown?.isWhole).toBe(false);
    await act(async () => settle());
    expect(get().shown?.isWhole).toBe(true);
  });
});
