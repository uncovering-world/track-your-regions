/**
 * What windowing and the hover store must hold for Discover's card list.
 *
 * Two failures are being pinned. The unwindowed list mounted every card the
 * response held — up to 683 `ExperienceCard`s, each with an image, a chip row
 * and a control — so opening a large region froze the tab. And hover as state
 * in the view re-rendered the map's owner and every card per pointer move;
 * `hoverStore.test.tsx` states the invariant generically, this pins it on the
 * surface: a hover re-renders the row it names and the row it left, and no
 * other, while the list component itself renders no more for it.
 *
 * The card is mocked to a counter: what is being asserted is who re-renders,
 * not what a card looks like — and the fast version and the slow one render
 * identical output, which is exactly how the slow one went unnoticed.
 */

import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import type { Experience, NoLongerExperience } from '../../api/experiences';
import { HoverProvider, useHoverActions } from '../../hooks/useHoverContext';
import { DiscoverExperienceList, DiscoverExperienceRow } from './DiscoverExperienceList';
import type { TailSection } from '../ExperienceList/tailRows';

// happy-dom has no layout, and its ResizeObserver never reports, so without
// these the virtualiser reads a 0-height scroll container (`offsetHeight`, via
// its `getRect`) and mounts nothing — which would let every assertion below
// pass vacuously against an empty list. A `li` is a row (84 px, the row estimate); anything
// else is the 600 px scroll container.
const realOffsetHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
const realOffsetWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth');
const realRequestAnimationFrame = globalThis.requestAnimationFrame;
const realCancelAnimationFrame = globalThis.cancelAnimationFrame;
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get(this: HTMLElement) { return this.tagName === 'LI' ? 84 : 600; },
  });
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
    configurable: true,
    get() { return 400; },
  });
  // Synchronous, so the virtualiser's scroll-verify chain (`scrollToIndex`
  // re-checks the offset over up to ten animation frames) runs to completion
  // inside the act() that triggered it. Left asynchronous, happy-dom fires the
  // leftover frames after the test has unmounted the list, where virtual-core
  // dereferences its nulled `targetWindow` — an unhandled error that failed
  // the CI run while every test in it passed, and raced too tightly to show
  // locally.
  globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => { cb(performance.now()); return 0; }) as typeof requestAnimationFrame;
  globalThis.cancelAnimationFrame = (() => {}) as typeof cancelAnimationFrame;
});
afterAll(() => {
  if (realOffsetHeight) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', realOffsetHeight);
  if (realOffsetWidth) Object.defineProperty(HTMLElement.prototype, 'offsetWidth', realOffsetWidth);
  globalThis.requestAnimationFrame = realRequestAnimationFrame;
  globalThis.cancelAnimationFrame = realCancelAnimationFrame;
});

vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({ user: undefined }),
}));

const cardRenders: Record<number, number> = {};

vi.mock('./ExperienceCard', () => ({
  ExperienceCard: ({ experience, isHovered, mark }: { experience: Experience; isHovered?: boolean; mark?: { cause: string } }) => {
    cardRenders[experience.id] = (cardRenders[experience.id] ?? 0) + 1;
    return <span data-testid={`card-${experience.id}`} data-mark={mark?.cause}>{isHovered ? 'on' : 'off'}</span>;
  },
}));

const experienceOf = (id: number): Experience => ({
  id,
  name: `Experience ${id}`,
  longitude: 0,
  latitude: 0,
} as Experience);

let actions: ReturnType<typeof useHoverActions>;
function GrabActions() {
  actions = useHoverActions();
  return null;
}

function renderList(
  count: number,
  ended: { noLonger?: ComponentProps<typeof DiscoverExperienceList>['sections'][number]; onNoLongerToggle?: (key: string) => void } = {},
  typed: {
    types?: { type: string; count: number }[];
    typeFilter?: string | null;
    /** How many of the rows are of people known worldwide, and whether only they are left. */
    worldwide?: number;
    only?: boolean;
    onNarrow?: ComponentProps<typeof DiscoverExperienceList>['onNarrow'];
    /** How many of the rows the narrowing keeps; all of them unless given. */
    kept?: number;
  } = {},
  tailed: { tail?: TailSection | null; onTailToggle?: (kindId: number) => void } = {},
  search = '',
) {
  for (const key of Object.keys(cardRenders)) delete cardRenders[Number(key)];
  const experiences = Array.from({ length: count }, (_, i) => experienceOf(i + 1));
  const noop = () => {};
  return render(
    <HoverProvider>
      <GrabActions />
      <DiscoverExperienceList
        activeView={{ regionId: 1, regionName: 'Europe', kindId: 1, kindName: 'UNESCO World Heritage Sites' }}
        experiences={experiences}
        listTotal={count}
        filteredExperiences={experiences.slice(0, typed.kept ?? count)}
        tail={tailed.tail ?? null}
        onTailToggle={tailed.onTailToggle ?? noop}
        offer={{
          types: typed.types ?? [], size: count, worldwide: typed.worldwide ?? null, total: count,
          active: { type: typed.typeFilter ?? null, worldwide: typed.only ?? false },
        }}
        onNarrow={typed.onNarrow ?? noop}
        isLoading={false}
        sections={ended.noLonger ? [ended.noLonger] : []}
        onNoLongerToggle={ended.onNoLongerToggle ?? noop}
        listYear={null}
        search={search}
        setSearch={noop}
        shortKindName="UNESCO"
        rejectedCount={0}
        hasCuratorScope={false}
        isAuthenticated={false}
        visitedIds={new Set()}
        progressOf={() => undefined}
        visitWritePending={false}
        selectedExperienceId={null}
        onBack={noop}
        onSelectExperience={noop}
        onCardMouseEnter={noop}
        onCardMouseLeave={noop}
        onVisitedToggle={noop}
        onCurate={noop}
        onAdd={noop}
      />
    </HoverProvider>,
  );
}

describe("the list's types (#589)", () => {
  it('offers each type with the rows it keeps, and narrows to the one pressed', () => {
    const onNarrow = vi.fn();
    renderList(12, {}, { types: [{ type: 'cultural', count: 9 }, { type: 'natural', count: 3 }], onNarrow });

    expect(screen.getByRole('button', { name: 'All 12' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Natural 3' }));
    expect(onNarrow).toHaveBeenCalledWith({ type: 'natural', worldwide: false });
  });

  it('says how many rows the type keeps of the whole list, and offers the way back', () => {
    const onNarrow = vi.fn();
    renderList(12, {}, { types: [{ type: 'cultural', count: 9 }, { type: 'natural', count: 3 }], typeFilter: 'natural', onNarrow, kept: 3 });

    expect(screen.getByText(/^3 of 12 experiences/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Natural 3' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Natural 3' }));
    expect(onNarrow).toHaveBeenCalledWith({ type: null, worldwide: false });
  });

  it('leaves only people known worldwide on a tick, and says of how many (#3361)', () => {
    const onNarrow = vi.fn();
    renderList(12, {}, { worldwide: 5, only: true, kept: 5, onNarrow });

    expect(screen.getByText(/^5 of 12 experiences/)).toBeInTheDocument();
    const box = screen.getByRole('checkbox', { name: 'Only places of people known worldwide (5 of 12)' });
    expect(box).toBeChecked();
    fireEvent.click(box);
    expect(onNarrow).toHaveBeenCalledWith({ type: null, worldwide: false });
  });

  it('says that somebody the box leaves out has the name typed (#3487)', () => {
    const name = experienceOf(9).name;
    renderList(12, {}, { worldwide: 5, only: true, kept: 0 }, {}, name);
    expect(screen.getByText('Nobody known worldwide matches. Untick the box above to see who else does.')).toBeInTheDocument();
  });

  it('says nothing of the box where nobody at all has the name typed', () => {
    renderList(12, {}, { worldwide: 5, only: true, kept: 0 }, {}, 'Zanzibar');
    expect(screen.getByText('No experiences match your filter.')).toBeInTheDocument();
  });

  it('offers no types where the kind has none to choose between', () => {
    renderList(5);
    expect(screen.queryByRole('group', { name: 'Narrow the list' })).toBeNull();
  });
});

describe('the windowed Discover card list', () => {
  it('mounts the window, not the region: 683 experiences, a handful of rows', () => {
    // 683 is the largest region on the live database. Before windowing every
    // one of them mounted; the window plus `overscan` is what may now.
    const { container } = renderList(683);
    const rows = container.querySelectorAll('li');
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.length).toBeLessThanOrEqual(30);
  });

  it('memoises the row, so a hover elsewhere cannot re-render it', () => {
    // The subscription makes a hover cheap; the memo is what keeps the list's
    // own renders from reaching every mounted row's card. Unwrap it and every
    // test here still passes while the hover reaches everything again — which
    // is how the map-mode list regressed once (`hoverIsolation.test.tsx`).
    const isMemo = (component: unknown) =>
      (component as { $$typeof: symbol }).$$typeof === Symbol.for('react.memo');
    expect(isMemo(DiscoverExperienceRow)).toBe(true);
  });

  it('re-renders only the row a marker hover names, and the row it leaves', () => {
    renderList(20);
    const first = screen.getByTestId('card-1');
    expect(first.textContent).toBe('off');
    const before = { ...cardRenders };

    act(() => { actions.setHoveredFromMarker(1); });
    expect(screen.getByTestId('card-1').textContent).toBe('on');
    expect(cardRenders[1]).toBe(before[1] + 1);
    expect(cardRenders[2]).toBe(before[2]);

    // The pointer moves on: the row left and the row entered, and no other.
    act(() => { actions.setHoveredFromMarker(2); });
    expect(screen.getByTestId('card-1').textContent).toBe('off');
    expect(screen.getByTestId('card-2').textContent).toBe('on');
    expect(cardRenders[1]).toBe(before[1] + 2);
    expect(cardRenders[2]).toBe(before[2] + 1);
    expect(cardRenders[3]).toBe(before[3]);
  });
});

describe("the Discover list's section of what no longer stands (ADR-0217 decision 7, #2649)", () => {
  const pillar = {
    ...experienceOf(90),
    name: "Nelson's Pillar",
    no_longer: { cause: 'place', ending: 'destroyed', until: { year: 1966, month: 3, day: 8, span: null, circa: false }, tickable: true, kept_outside: false },
  } as unknown as NoLongerExperience;
  const section = (open: boolean) => ({
    key: '1:no-longer', section: 'no-longer' as const, heading: 'No longer there', info: 'Places that stood here once. Opening this shows them on the map.',
    count: 1, open, places: [pillar],
  });

  it('draws no section where the kind holds none', () => {
    renderList(3);
    expect(screen.queryByText(/No longer/)).toBeNull();
  });

  it('ends the list with the folded section, its count beside the heading, and opens it on a click', () => {
    const onNoLongerToggle = vi.fn();
    renderList(3, { noLonger: section(false), onNoLongerToggle });
    expect(screen.getByText('No longer there · 1')).toBeInTheDocument();
    expect(screen.queryByTestId('card-90')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /No longer there/ }));
    expect(onNoLongerToggle).toHaveBeenCalledWith('1:no-longer');
  });

  it('draws its places under it while open, marked with what ended', () => {
    renderList(3, { noLonger: section(true) });
    expect(screen.getByTestId('card-90')).toHaveAttribute('data-mark', 'place');
    expect(screen.getByTestId('card-1')).not.toHaveAttribute('data-mark');
  });
});

describe("the Discover list's tail of a crowded city (#2224)", () => {
  // Lazio's places of worship on the development catalogue, 2026-11-01: 37
  // churches the ten best known within 10 km of each leave out of the list.
  const folded: TailSection = { kindId: 4, label: '37 shadowed churches', open: false, places: [], failed: false };

  it('ends the list with the folded row, and opens it on a press', () => {
    const onTailToggle = vi.fn();
    renderList(3, {}, {}, { tail: folded, onTailToggle });
    const row = screen.getByRole('button', { name: '37 shadowed churches' });
    expect(row).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(row);
    expect(onTailToggle).toHaveBeenCalledWith(4);
  });

  it('shows the tail in place with Discover’s own cards, never inside the list', () => {
    const tail = { ...folded, open: true, places: [experienceOf(901), experienceOf(902)] };
    renderList(3, {}, {}, { tail });
    expect(screen.getByRole('button', { name: '37 shadowed churches' })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('card-901')).toBeInTheDocument();
    expect(screen.getByTestId('card-902')).toBeInTheDocument();
  });

  it('windows an opened tail with the list, so a country-wide tail mounts a handful of cards', () => {
    // Read with the subregions, Italy's tail holds every crowded city's places at once.
    const places = Array.from({ length: 400 }, (_, i) => experienceOf(1000 + i));
    renderList(3, {}, {}, { tail: { ...folded, label: '400 shadowed churches', open: true, places } });
    expect(Object.keys(cardRenders).length).toBeLessThan(40);
  });

  it('says no list is empty while its tail holds the places a filter matches', () => {
    renderList(3, {}, { kept: 0 }, { tail: folded });
    expect(screen.queryByText(/No experiences/)).toBeNull();
    expect(screen.getByRole('button', { name: '37 shadowed churches' })).toBeInTheDocument();
  });

  it('says a typed name matches nothing where neither the list nor the opened tail shows it', () => {
    renderList(3, {}, { kept: 0 }, { tail: { ...folded, open: true, places: [] } }, 'Sant’Ignazio');
    expect(screen.getByText('No experiences match your filter.')).toBeInTheDocument();
    cleanup();
    // Folded, the tail shows nothing either, so the list still says the name matches nothing.
    renderList(3, {}, { kept: 0 }, { tail: folded }, 'Sant’Ignazio');
    expect(screen.getByText('No experiences match your filter.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '37 shadowed churches' })).toBeInTheDocument();
  });

  it('keeps the name filter over a short list a tail extends', () => {
    renderList(3, {}, {}, { tail: folded });
    expect(screen.getByPlaceholderText('Filter by name...')).toBeInTheDocument();
  });

  it('offers no row where the crowded city leaves nothing out', () => {
    renderList(3);
    expect(screen.queryByText(/shadowed/)).toBeNull();
  });
});
