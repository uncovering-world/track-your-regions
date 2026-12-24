/**
 * The places of a region in the map's panel (ADR-0314), over Vienna: what a traveller opens,
 * ticks and chooses. The list, its rows and its menus are the real ones; the context is held in a
 * small state here, and the map, the server and the dialogs are out.
 */

import { useMemo, useState } from 'react';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Experience } from '../api/experiences';
import { queryKeys } from '../api/queryKeys';
import { HoverProvider } from '../hooks/useHoverContext';
import type { PlaceFilter } from '../hooks/useExperienceContext';
import { effectiveNarrowings, kindTypeIndex } from '../utils/kindTypeIndex';
import type { Narrowing } from '../utils/typeChoices';
import type { MapView } from '../utils/viewBounds';

const REGION = 3077;
const WORSHIP = 'Places of worship';
const FAMOUS = "Famous people's places";

const place = (id: number, name: string, kind: { kind_id: number; kind_name: string; kind_priority: number }, over: Record<string, unknown> = {}) => {
  const { fame = null, type = null, ...row } = over;
  return {
    id, name, subtitle: null, ...kind, type, kinds: [{ ...kind, type, fame, source_id: 1, source_membership: 'present' }],
    has_parts: false, cast_group: false, location_count: 1, treasure_count: 0, finds_count: 0, is_new: false,
    image_url: `https://commons.wikimedia.org/wiki/Special:FilePath/${id}.jpg`, image_credit: null, longitude: 16.37, latitude: 48.21, ...row,
  } as unknown as Experience;
};
const museums = { kind_id: 2, kind_name: 'Art Museums', kind_priority: 2 };
const worship = { kind_id: 4, kind_name: WORSHIP, kind_priority: 4 };
const famous = { kind_id: 11, kind_name: FAMOUS, kind_priority: 14 };
const schubert = [{ qid: 'Q7312', label: 'Franz Schubert', who: 'Austrian composer', acts: ['lived'], near: false, from_year: 1822, until_year: 1823 }];

const VIENNA = [
  place(1, 'Kunsthistorisches Museum', museums, { treasure_count: 42, subtitle: 'art museum in Vienna, Austria' }),
  place(2, "St. Stephen's Cathedral", worship, { fame: 0.98, type: 'cathedral', is_new: true }),
  place(3, 'Karlskirche', worship, { fame: 0.9, type: 'church' }),
  place(4, 'Votive Church', worship, { fame: 0.7, type: 'church', image_url: null }),
  place(5, 'Franz Schubert: lived here', famous, { image_url: null, marked_lives: schubert }),
];

const reader = vi.hoisted(() => ({
  signedIn: true, curates: false, ticked: new Set<number>(), opensOn: null as number | null, seen: [] as number[], retry: null as (() => void) | null, mark: vi.fn(), open: vi.fn(), close: (() => {}) as () => void,
}));
let context: Record<string, unknown> = {};
vi.mock('../hooks/useExperienceContext', () => ({ useExperienceContext: () => context }));
vi.mock('../hooks/useAuth', () => ({ useAuth: () => ({ isAuthenticated: reader.signedIn, isCurator: reader.curates, user: null }) }));
vi.mock('../hooks/useNavigation', () => ({ useNavigation: () => ({ selectedRegion: { id: REGION, name: 'Vienna' } }) }));
vi.mock('../hooks/useVisitedExperiences', () => ({
  useVisitedExperiences: () => ({
    visitedStatusOf: (id: number) => (reader.ticked.has(id) ? 'visited' : 'not_visited'), progressOf: () => undefined,
    markVisited: reader.mark, unmarkVisited: () => {},
  }),
  useVisitWritePending: () => false,
}));
vi.mock('../hooks/useRegionLocations', () => ({ useRegionLocations: () => ({ locationsByExperience: {}, groundsByExperience: {} }) }));
vi.mock('../hooks/useGroundsInView', () => ({ GROUNDS_SETTLE_MS: 150, useGroundShapes: () => ({}) }));
vi.mock('../hooks/useNewBadgeImpressions', () => ({
  useNewBadgeImpressions: (places: { id: number }[]) => { reader.seen = places.map(each => each.id); },
}));
vi.mock('./shared/PastYearControl', () => ({ PastYearControl: () => <div>As of</div> }));
vi.mock('./shared/pastYear', async (importOriginal) => ({ ...(await importOriginal<object>()), usePastYear: () => null }));
vi.mock('./shared/lazyVisitTrips', () => ({ LazyVisitDateLine: ({ at }: { at: number }) => <div>{`When were you at ${at}?`}</div>, LazyVisitRemovedLine: () => null }));
vi.mock('./shared/lazyCurationDialogs', () => ({ LazyAddExperienceDialog: ({ open }: { open: boolean }) => (open ? <div>Add dialog</div> : null) }));

import { ExperienceList } from './ExperienceList';

// The list is virtualised and the test DOM has no layout: a height mounts its rows.
const real = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get(this: HTMLElement) { return this.tagName === 'LI' ? 50 : 1200; } });
});
afterAll(() => { if (real) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', real); });
beforeEach(() => {
  reader.signedIn = true;
  reader.curates = false;
  reader.ticked.clear();
  reader.opensOn = null;
  reader.retry = null;
  reader.mark.mockClear();
  reader.open.mockClear();
});

const nothing = () => {};
const STILL = {
  experiences: VIENNA, experiencesLoading: false, curatesRegion: true, regionId: REGION,
  noLonger: { rows: [], open: new Set(), toggle: nothing }, triggerFlyTo: nothing, tailPoints: {}, tailGrounds: {},
  tail: { counts: [], open: new Set(), places: new Map(), failed: new Set(), toggle: nothing },
  portraits: {
    Q7312: {
      image_url: 'https://commons.wikimedia.org/wiki/Special:FilePath/Schubert.jpg',
      image_credit: { author: 'A photographer', license: 'CC BY 4.0', licenseUrl: null, detailsUrl: 'https://commons.wikimedia.org/wiki/File:Schubert.jpg', attributionRequired: true },
    },
  },
  getExperienceById: (id: number) => VIENNA.find(each => each.id === id),
};

/** What the list reads of Map mode's context, with the reader's choices in a state. */
function Vienna({ experiences, viewBounds }: { experiences: Experience[]; viewBounds: MapView | null }) {
  const [selected, setSelected] = useState<number | null>(reader.opensOn);
  const [filter, setFilter] = useState<PlaceFilter>({ kindId: null, notSeen: false, onlyNew: false, name: '' });
  const [chosen, setChosen] = useState<ReadonlyMap<string, Narrowing>>(new Map());
  const index = useMemo(() => kindTypeIndex(experiences, chosen), [experiences, chosen]);
  const narrowings = useMemo(() => effectiveNarrowings(index), [index]);
  reader.close = () => setSelected(null);
  context = {
    ...STILL, retryExperiences: reader.retry, experiences, viewBounds, selectedExperienceId: selected, kindTypeIndex: index, kindNarrowings: narrowings, placeFilter: filter,
    setSelectedExperienceId: (id: number) => { reader.open(id); setSelected(id); },
    setPlaceFilter: (to: Partial<PlaceFilter>) => setFilter(held => ({ ...held, ...to })),
    narrowKind: (name: string, to: Narrowing) => setChosen(held => new Map(held).set(name, to)),
  };
  return <ExperienceList />;
}

function show(experiences = VIENNA, viewBounds: MapView | null = null) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(queryKeys.experiences.kinds, []);
  render(<QueryClientProvider client={client}><HoverProvider><Vienna experiences={experiences} viewBounds={viewBounds} /></HoverProvider></QueryClientProvider>);
}

/** The places on the list, in its order. */
const listed = () => [...document.querySelectorAll('[data-place]')].map(each => Number(each.getAttribute('data-place')));
const choose = (menu: RegExp, item: RegExp) => {
  fireEvent.click(screen.getByRole('button', { name: menu }));
  fireEvent.click(within(screen.getByRole('menu')).getByText(item));
};

describe('the places of a region', () => {
  it('lists the best known of each kind first, the photographed before the others', () => {
    show();
    expect(listed()).toEqual([1, 2, 3, 4, 5]);
    expect(screen.getByText('Without a photo')).toBeTruthy();
    expect(screen.getByText('42 works')).toBeTruthy();
  });

  it('says that the places did not load, not that there are none, and asks again', () => {
    reader.retry = vi.fn();
    show([]);
    expect(screen.queryByText(/No places are listed/)).not.toBeInTheDocument();
    expect(screen.getByText(/did not load/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(reader.retry).toHaveBeenCalledOnce();
  });

  it('opens a place by its photograph', () => {
    show();
    fireEvent.click(screen.getByText('Karlskirche'));
    expect(reader.open).toHaveBeenCalledWith(3);
  });

  it('ticks a place where it stands, without opening it, and asks when', () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'I was here: Karlskirche' }));
    expect(reader.mark).toHaveBeenCalledWith(3);
    expect(reader.open).not.toHaveBeenCalled();
    expect(screen.getByText('When were you at 3?')).toBeTruthy();
  });

  it('says which places are ticked, and offers no tick to a reader who is not signed in', () => {
    reader.ticked.add(3);
    show();
    expect(screen.getByRole('button', { name: 'I was here: Karlskirche' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: /^I was here: Kunst/ }).getAttribute('aria-pressed')).toBe('false');
  });

  it('offers a visitor neither a tick nor what they have not seen', () => {
    reader.signedIn = false;
    show();
    expect(screen.queryByRole('button', { name: /^I was here/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Not seen yet' })).toBeNull();
  });

  it('leaves the frame of a photograph that did not load empty, and credits nobody for it', () => {
    show([place(8, 'Belvedere', museums, { image_credit: { author: 'A photographer', license: 'CC BY 4.0', licenseUrl: null, detailsUrl: null, attributionRequired: true } })]);
    const photo = document.querySelector('img[src*="8.jpg"]')!;
    expect(screen.getByRole('button', { name: /^Picture credit/ })).toBeInTheDocument();
    fireEvent.error(photo);
    expect(document.querySelector('img[src*="8.jpg"]')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Picture credit/ })).toBeNull();
    expect(listed()).toEqual([8]);
  });
});

describe('choosing what to list', () => {
  it('lists one kind, and one type of it', () => {
    show();
    choose(/All kinds/, /Places of worship/);
    expect(listed()).toEqual([2, 3, 4]);
    choose(/Any type/, /Church/);
    expect(listed()).toEqual([3, 4]);
    choose(/Places of worship/, /All kinds/);
    expect(listed()).toContain(1);
  });

  it("names a person once over the places of theirs when their kind is chosen", () => {
    show();
    choose(/All kinds/, /Famous people/);
    expect(listed()).toEqual([5]);
    expect(screen.getByText('Franz Schubert')).toBeTruthy();
  });

  it('heads a person with their portrait, whose credit is no part of the fold, and with initials where they have none (ADR-0313)', () => {
    const einstein = [{ qid: 'Q937', label: 'Albert Einstein', who: 'physicist', acts: ['lived'], near: false, from_year: 1927, until_year: 1931 }];
    show([
      ...VIENNA,
      place(6, 'Franz Schubert: died here', famous, { image_url: null, marked_lives: schubert }),
      place(7, 'Albert Einstein: lived here', famous, { image_url: null, marked_lives: einstein }),
    ]);
    choose(/All kinds/, /Famous people/);
    expect(screen.getByText('AE')).toBeInTheDocument();
    const head = screen.getByRole('button', { name: /^Franz Schubert.*2 places$/ });
    const pictures = document.querySelectorAll('img[src*="Schubert.jpg"]');
    // Once over his two places, and on neither of their rows.
    expect(pictures).toHaveLength(1);
    fireEvent.load(pictures[0]);
    const credit = screen.getByRole('button', { name: /^Picture credit: © A photographer/ });
    expect(head).not.toContainElement(credit);
    fireEvent.click(credit);
    expect(head).toHaveAttribute('aria-expanded', 'true');
  });

  it('counts no place as seen while an open one lies over the list', () => {
    vi.useFakeTimers();
    try {
      reader.opensOn = 1;
      show();
      act(() => { vi.advanceTimersByTime(2000); });
      expect(reader.seen).toEqual([]);
      act(() => reader.close());
      act(() => { vi.advanceTimersByTime(2000); });
      expect(reader.seen).toContain(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('draws nothing under a place opened by its link until it is closed, and keeps its rows after that', () => {
    reader.opensOn = 1;
    show();
    expect(listed()).toEqual([]);
    act(() => reader.close());
    expect(listed()).toEqual([1, 2, 3, 4, 5]);
    fireEvent.click(screen.getByText('Karlskirche'));
    expect(listed()).toEqual([1, 2, 3, 4, 5]);
  });

  it('puts the keyboard back on the place that was closed', () => {
    reader.opensOn = 3;
    show();
    act(() => reader.close());
    expect(document.activeElement?.closest('[data-place]')?.getAttribute('data-place')).toBe('3');
  });

  it('puts it on the list where the place is no longer listed, unless the reader has moved it since', () => {
    reader.opensOn = 99;
    show();
    act(() => reader.close());
    expect(document.activeElement?.contains(document.querySelector('[data-place="1"]'))).toBe(true);
    expect(document.activeElement).not.toBe(document.body);

    act(() => (context.setSelectedExperienceId as (id: number) => void)(99));
    const elsewhere = screen.getByRole('button', { name: 'Not seen yet' });
    elsewhere.focus();
    act(() => reader.close());
    expect(document.activeElement).toBe(elsewhere);
  });

  it('lists what the map shows and says of how many, all of them once asked, and finds a name anywhere (#553)', () => {
    const view = { west: 10, south: 40, east: 11, north: 41, zoom: 12 };
    const [museum, cathedral, ...others] = VIENNA;
    show([{ ...museum, longitude: 10.5, latitude: 40.5 }, cathedral, ...others], view);
    expect(listed()).toEqual([1]);
    expect(screen.getByText('1 of 5 places on the map')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'List all 5' }));
    expect(listed()).toEqual([1, 2, 3, 4, 5]);
    expect(screen.getByText('All 5 places')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Only those on the map' }));
    expect(listed()).toEqual([1]);

    choose(/More/, /Find by name/);
    fireEvent.change(screen.getByRole('textbox', { name: 'Find by name' }), { target: { value: 'karls' } });
    expect(listed()).toEqual([3]);
    expect(screen.getByText('1 place found')).toBeVisible();
  });

  it('leaves out what the traveller has seen', () => {
    reader.ticked.add(1);
    show();
    const notSeen = screen.getByRole('button', { name: 'Not seen yet' });
    fireEvent.click(notSeen);
    expect(notSeen.getAttribute('aria-pressed')).toBe('true');
    expect(listed()).toEqual([2, 3, 4, 5]);
  });

  it('lists what is new, and finds a place by a part of its name', () => {
    show();
    choose(/More/, /Only what is new/);
    expect(listed()).toEqual([2]);
    choose(/More choices \(1 on\)/, /Only what is new/);
    choose(/More/, /Find by name/);
    fireEvent.change(screen.getByRole('textbox', { name: 'Find by name' }), { target: { value: 'karls' } });
    expect(listed()).toEqual([3]);
  });

  it('says so where nothing is left, and gives every place back', () => {
    show();
    choose(/More/, /Find by name/);
    fireEvent.change(screen.getByRole('textbox', { name: 'Find by name' }), { target: { value: 'Louvre' } });
    expect(screen.getByText('No place here is what you chose.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show every place' }));
    expect(listed()).toEqual([1, 2, 3, 4, 5]);
  });

  it('says that a region lists nothing yet', () => {
    show([]);
    expect(screen.getByText('No places are listed here yet.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Show every place' })).toBeNull();
  });
});

describe("a curator's list", () => {
  const withRefused = [...VIENNA, place(9, 'Kebab stand', museums, { is_rejected: true })];

  it('offers to add a place, and keeps the refused ones folded at the end', () => {
    reader.curates = true;
    show(withRefused);
    expect(listed()).not.toContain(9);
    fireEvent.click(screen.getByRole('button', { name: 'Rejected (1)' }));
    expect(listed().at(-1)).toBe(9);
    choose(/More/, /Add a place/);
    expect(screen.getByText('Add dialog')).toBeTruthy();
  });

  it('counts the refused ones toward no kind, nor toward all of them', () => {
    reader.curates = true;
    show(withRefused);
    fireEvent.click(screen.getByRole('button', { name: /All kinds/ }));
    expect(screen.getByRole('menuitemcheckbox', { name: /All kinds/ }).textContent).toBe(`All kinds${VIENNA.length}`);
  });

  it('is not a reader’s: neither the button nor the refused places', () => {
    show(withRefused);
    expect(screen.queryByText('Rejected (1)')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /More/ }));
    expect(screen.queryByText('Add a place')).toBeNull();
  });
});
