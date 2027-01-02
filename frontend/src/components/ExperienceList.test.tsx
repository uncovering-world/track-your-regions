/**
 * The places of a region in the map's panel (ADR-0314), over Vienna: what a traveller opens,
 * ticks and chooses. The list, its rows and its menus are the real ones; the context is held in a
 * small state here, and the map, the server and the dialogs are out.
 */

import { useMemo, useState, type Context } from 'react';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
  place(1, 'Kunsthistorisches Museum', museums, { fame: 0.99, treasure_count: 42, subtitle: 'art museum in Vienna, Austria' }),
  place(2, "St. Stephen's Cathedral", worship, { fame: 0.98, type: 'cathedral', is_new: true }),
  place(3, 'Karlskirche', worship, { fame: 0.9, type: 'church' }),
  place(4, 'Votive Church', worship, { fame: 0.7, type: 'church', image_url: null }),
  place(5, 'Franz Schubert: lived here', famous, { image_url: null, marked_lives: schubert }),
];

const reader = vi.hoisted(() => ({
  noLonger: null as object | null, signedIn: true, curates: false, total: null as number | null, ticked: new Set<number>(), opensOn: null as number | null, seen: [] as number[], retry: null as (() => void) | null, mark: vi.fn(), open: vi.fn(), pins: {} as Record<number, unknown[]>, tickPin: vi.fn(), counts: vi.fn(), openPoint: vi.fn(), flyTo: vi.fn(), showView: vi.fn(),
  select: (() => {}) as (id: number) => void, close: (() => {}) as () => void, moveMap: (() => {}) as (view: MapView) => void,
}));
/** The stand-in is a context too: what the list keeps between draws hears of a change through it alone. */
const held = vi.hoisted(() => ({ Context: null as unknown as Context<Record<string, unknown>> }));
vi.mock('../api/experiences', async (importOriginal) => ({ ...(await importOriginal<object>()), fetchExperienceRegionCounts: reader.counts }));
vi.mock('../hooks/useExperienceContext', async () => {
  const { createContext, useContext } = await import('react');
  held.Context = createContext({});
  return { useExperienceContext: () => useContext(held.Context) };
});
vi.mock('../hooks/useAuth', () => ({ useAuth: () => ({ isAuthenticated: reader.signedIn, isCurator: reader.curates, user: null }) }));
vi.mock('../hooks/useNavigation', () => ({ useNavigation: () => ({ selectedRegion: { id: REGION, name: 'Vienna', worldViewId: 2, parentRegionId: 9 } }) }));
vi.mock('../hooks/useVisitedExperiences', () => ({
  useVisitedExperiences: () => ({
    visitedStatusOf: (id: number) => (reader.ticked.has(id) ? 'visited' : 'not_visited'), progressOf: () => undefined,
    markVisited: reader.mark, unmarkVisited: () => {},
  }),
  usePinVisits: () => ({ isPinTicked: (id: number) => reader.ticked.has(id), tickPin: reader.tickPin, untickPin: () => {} }),
  useVisitWritePending: () => false,
}));
vi.mock('../hooks/useRegionLocations', () => ({ useRegionLocations: () => ({ locationsByExperience: reader.pins, groundsByExperience: {}, locationsSettled: true }) }));
vi.mock('../hooks/useGroundsInView', () => ({ GROUNDS_SETTLE_MS: 150, useGroundShapes: () => ({}) }));
vi.mock('../hooks/useNewBadgeImpressions', () => ({
  useNewBadgeImpressions: (places: { id: number }[]) => { reader.seen = places.map(each => each.id); },
}));
vi.mock('./shared/PastYearControl', () => ({ PastYearControl: () => <div>As of</div> }));
vi.mock('./shared/pastYear', async (importOriginal) => ({ ...(await importOriginal<object>()), usePastYear: () => null }));
vi.mock('./shared/lazyVisitTrips', () => ({ LazyVisitDateLine: ({ at }: { at: number }) => <div>{`When were you at ${at}?`}</div>, LazyVisitRemovedLine: () => null }));
vi.mock('./shared/lazyCurationDialogs', () => ({ LazyAddExperienceDialog: ({ open }: { open: boolean }) => (open ? <div>Add dialog</div> : null) }));

import { ExperienceList } from './ExperienceList';
import { ShownPersonProvider } from '../hooks/useShownPerson';
import { AWAY_MS } from './ExperienceList/useReading';

// The list is virtualised and the test DOM has no layout: a height mounts its rows.
const real = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get(this: HTMLElement) { return this.tagName === 'LI' ? 50 : 1200; } });
});
afterAll(() => { if (real) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', real); });
beforeEach(() => {
  reader.noLonger = null;
  reader.signedIn = true;
  reader.curates = false;
  reader.total = null;
  reader.ticked.clear();
  reader.opensOn = null;
  reader.retry = null;
  reader.pins = {};
  reader.tickPin.mockClear();
  reader.openPoint.mockClear();
  reader.counts.mockReset();
  reader.mark.mockClear();
  reader.open.mockClear();
});

const nothing = () => {};
/** A kind none of Vienna's places here is of. */
const ARCHAEOLOGY = 905;
const STILL = {
  experiences: VIENNA, totalExperiences: VIENNA.length, allKindsCut: false, experiencesLoading: false, curatesRegion: true, regionId: REGION, isExploring: true, kindAwaited: false, listCut: null,
  noLonger: { rows: [], open: new Set(), toggle: nothing }, triggerFlyTo: reader.flyTo, tailPoints: {}, tailGrounds: {},
  tail: { counts: [], open: new Set(), places: new Map(), failed: new Set(), toggle: nothing },
  portraits: {
    Q7312: {
      image_url: 'https://commons.wikimedia.org/wiki/Special:FilePath/Schubert.jpg',
      image_credit: { author: 'A photographer', license: 'CC BY 4.0', licenseUrl: null, detailsUrl: 'https://commons.wikimedia.org/wiki/File:Schubert.jpg', attributionRequired: true },
    },
  },
};

/** What the list reads of the map's context, with the reader's choices in a state. */
function Vienna({ experiences, viewBounds, kindId }: { experiences: Experience[]; viewBounds: MapView | null; kindId: number | null }) {
  const [selected, setSelected] = useState<number | null>(reader.opensOn);
  const [filter, setFilter] = useState<PlaceFilter>({ kindId, notSeen: false, onlyNew: false, name: '' });
  const [chosen, setChosen] = useState<ReadonlyMap<string, Narrowing>>(new Map());
  const index = useMemo(() => kindTypeIndex(experiences, chosen), [experiences, chosen]);
  const narrowings = useMemo(() => effectiveNarrowings(index), [index]);
  const [view, setView] = useState(viewBounds);
  reader.close = () => setSelected(null);
  reader.select = (id) => { reader.open(id); setSelected(id); };
  reader.moveMap = setView;
  const context = {
    ...STILL, noLonger: reader.noLonger ?? STILL.noLonger, retryExperiences: reader.retry, experiences, totalExperiences: reader.total ?? experiences.length, allKindsCut: reader.total !== null, getExperienceById: (id: number) => experiences.find(each => each.id === id), viewBounds: view, showView: reader.showView, openPoint: reader.openPoint, selectedExperienceId: selected, kindTypeIndex: index, kindNarrowings: narrowings, placeFilter: filter,
    setSelectedExperienceId: reader.select,
    setPlaceFilter: (to: Partial<PlaceFilter>) => setFilter(held => ({ ...held, ...to })),
    narrowKind: (name: string, to: Narrowing) => setChosen(held => new Map(held).set(name, to)),
  };
  return <held.Context.Provider value={context}><ShownPersonProvider><ExperienceList /></ShownPersonProvider></held.Context.Provider>;
}

function show(experiences = VIENNA, viewBounds: MapView | null = null, kindId: number | null = null) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(queryKeys.experiences.kinds, [{ id: ARCHAEOLOGY, name: 'Archaeology' }]);
  render(<QueryClientProvider client={client}><HoverProvider><Vienna experiences={experiences} viewBounds={viewBounds} kindId={kindId} /></HoverProvider></QueryClientProvider>);
}

/** The places on the list, in its order. */
const listed = () => [...document.querySelectorAll('[data-place]')].map(each => Number(each.getAttribute('data-place')));
const choose = (menu: RegExp, item: RegExp) => {
  fireEvent.click(screen.getByRole('button', { name: menu }));
  fireEvent.click(within(screen.getByRole('menu')).getByText(item));
};

describe('the places of a region', () => {
  it('lists the best known first, the photographed before the others', () => {
    show();
    expect(listed()).toEqual([1, 2, 3, 4, 5]);
    expect(screen.getByText('Without a photo')).toBeTruthy();
    expect(screen.getByText('42 works')).toBeTruthy();
  });

  it('names the kind the traveller came with where the region holds none of it', () => {
    show(VIENNA, { west: 16, south: 48, east: 17, north: 49, zoom: 12, center: [16.5, 48.5] }, ARCHAEOLOGY);
    expect(listed()).toEqual([]);
    expect(screen.getByText('No place here is what you chose.')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Archaeology' }));
    expect(screen.getByRole('menuitemcheckbox', { name: /Archaeology/ })).toBeChecked();
    expect(screen.getByRole('menuitemcheckbox', { name: /Archaeology/ }).textContent).toBe('Archaeology0');
    expect(screen.getByRole('menuitemcheckbox', { name: /All kinds/ })).not.toBeChecked();
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: /All kinds/ }));
    expect(listed()).toHaveLength(5);
  });

  it('counts each kind as the region holds it where the list ends early, asked only once the menu opens', async () => {
    reader.total = 9888;
    reader.counts.mockResolvedValue([{ region_id: REGION, kind_counts: { 2: 68, 4: 4176, 11: 1923 } }]);
    show();
    expect(reader.counts).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'All kinds' }));
    const rows = () => within(screen.getByRole('menu')).getAllByRole('menuitemcheckbox').map(row => row.textContent);
    // Until they are read, no number rather than how many of a kind the list happens to hold.
    expect(rows()).toEqual(['All kinds9,888', 'Art Museums', 'Places of worship', "Famous people's places"]);
    await waitFor(() => expect(rows()).toEqual(['All kinds9,888', 'Art Museums68', 'Places of worship4,176', "Famous people's places1,923"]));
    expect(reader.counts).toHaveBeenCalledWith(2, 9);
  });

  it('offers the people known worldwide with every kind on screen, and not with a kind that is not here', () => {
    const people = [...VIENNA, place(6, 'Franz Schubert: died here', famous, { person_known_worldwide: true })];
    show(people, null, ARCHAEOLOGY);
    expect(screen.queryByRole('button', { name: /known worldwide/ })).not.toBeInTheDocument();
    choose(/Archaeology/, /All kinds/);
    expect(screen.getByRole('button', { name: 'People known worldwide' })).toBeVisible();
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

describe('a place made of parts (#3268)', () => {
  // The towers of a group, one of which is a skyscraper of the list by itself.
  const towers = { kind_id: 14, kind_name: 'Skyscrapers', kind_priority: 14 };
  const MOSCOW = [
    place(20, 'Seven Sisters', towers, { has_parts: true, leaf_count: 3 }), place(21, 'Kotelnicheskaya', towers, { part_of: [20] }), place(22, 'Mercury City Tower', towers, { fame: 0.5 }),
  ];
  const pin = (id: number, name: string) => ({ id, name, external_ref: null, longitude: 37.6, latitude: 55.7 + id / 1000, in_region: true });
  beforeEach(() => {
    reader.pins = { 20: [pin(21, 'Kotelnicheskaya'), pin(31, 'Kudrinskaya Square Building'), pin(32, 'Hilton')], 21: [pin(21, 'Kotelnicheskaya')], 22: [pin(22, 'Mercury City Tower')] };
  });

  it('is one place on the list with its parts under it, and the line over it counts both', () => {
    show(MOSCOW);
    expect(listed()).toEqual([22, 20]);
    expect(screen.getByRole('status')).toHaveTextContent('All 2 places on the map, at 4 points');
    const parts = screen.getByRole('button', { name: /places?: Seven Sisters|of 3: Seven Sisters/ });
    expect(parts).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(parts);
    expect(parts).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('heading', { name: 'The 3 places of Seven Sisters' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hilton' })).toBeInTheDocument();
  });

  it('leaves out a place that joined later than the year shown, which stands on the list by itself (#3775)', () => {
    // As of 1995 the church had not joined the site; the region's pins are today's and still hold it there.
    reader.pins = { 50: [pin(51, 'Park Güell'), pin(52, 'Palacio Güell'), pin(53, 'Church of Colònia Güell')], 53: [pin(53, 'Church of Colònia Güell')] };
    show([
      place(50, 'Works of Antoni Gaudí', towers, { has_parts: true, leaf_count: 2, later_parts: [53] }), place(53, 'Church of Colònia Güell', towers, { fame: 0.5 }),
    ]);
    expect([...listed()].sort((a, b) => a - b)).toEqual([50, 53]);
    expect(screen.getByRole('status')).toHaveTextContent('All 2 places on the map, at 3 points');
    fireEvent.click(screen.getByRole('button', { name: /: Works of Antoni Gaudí/, expanded: false }));
    expect(screen.getByRole('heading', { name: 'The 2 places of Works of Antoni Gaudí' })).toBeInTheDocument();
    expect(document.querySelector('[data-part="53"]')).toBeNull();
  });

  it('opens and ticks a part from its row: one the list holds by itself as itself', () => {
    show(MOSCOW);
    fireEvent.click(screen.getByRole('button', { name: /: Seven Sisters/, expanded: false }));
    fireEvent.click(screen.getByRole('button', { name: 'I was here: Hilton' }));
    expect(reader.tickPin).toHaveBeenCalledWith(32);
    fireEvent.click(screen.getByRole('button', { name: 'Hilton' }));
    expect(reader.openPoint).toHaveBeenCalledWith(20, 32, 'Hilton');
    expect(reader.flyTo).toHaveBeenLastCalledWith(20, 32);
    fireEvent.click(screen.getByRole('button', { name: 'Kotelnicheskaya' }));
    expect(reader.open).toHaveBeenCalledWith(21);
  });

  it('counts a part in its whole over the kinds too', () => {
    show(MOSCOW);
    fireEvent.click(screen.getByRole('button', { name: /All kinds/ }));
    expect(within(screen.getByRole('menu')).getByRole('menuitemcheckbox', { name: 'Skyscrapers 2' })).toBeInTheDocument();
  });

  it('counts a part in its whole over the types too, and by itself under a type its whole is not of', () => {
    const typed = (id: number, name: string, type: string, more: object = {}) => place(id, name, towers, { type, ...more });
    show([typed(20, 'Seven Sisters', 'skyscraper', { has_parts: true, leaf_count: 3 }), typed(21, 'Kotelnicheskaya', 'skyscraper', { part_of: [20] }), typed(22, 'Mercury City Tower', 'office')]);
    choose(/All kinds/, /Skyscrapers/);
    fireEvent.click(screen.getByRole('button', { name: /Any type/ }));
    const counts = () => within(screen.getByRole('menu')).getAllByRole('menuitemcheckbox').map(each => Number(each.textContent?.at(-1)));
    expect(counts()).toEqual([2, 1, 1]);
    cleanup();
    show([typed(20, 'Seven Sisters', 'ensemble', { has_parts: true, leaf_count: 3 }), typed(21, 'Kotelnicheskaya', 'skyscraper', { part_of: [20] })]);
    choose(/All kinds/, /Skyscrapers/);
    fireEvent.click(screen.getByRole('button', { name: /Any type/ }));
    expect(counts()).toEqual([1, 1, 1]);
  });

  it('puts the keyboard back on the row of the part that was closed', () => {
    show(MOSCOW);
    fireEvent.click(screen.getByRole('button', { name: /: Seven Sisters/, expanded: false }));
    fireEvent.click(screen.getByRole('button', { name: 'Kotelnicheskaya' }));
    act(() => reader.close());
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Kotelnicheskaya' }));
  });

  it('puts it on the place itself where that was pressed, though a part\'s row opened it before', () => {
    // Over every kind the cathedral stands by itself too: its whole is no place of worship.
    const worship = { kind_id: 4, kind_name: 'Places of worship', kind_priority: 4 };
    reader.pins = { 40: [pin(41, 'Seville Cathedral'), pin(42, 'Alcázar')], 41: [pin(41, 'Seville Cathedral')] };
    show([place(40, 'Cathedral, Alcázar and Archivo de Indias', towers, { has_parts: true, leaf_count: 2 }), place(41, 'Seville Cathedral', worship, { part_of: [40] })]);
    fireEvent.click(screen.getByRole('button', { name: /: Cathedral, Alcázar/, expanded: false }));
    const row = document.querySelector<HTMLElement>('[data-part="41"]')!;
    fireEvent.click(row);
    act(() => reader.close());
    expect(document.activeElement).toBe(row);
    const tile = document.querySelector<HTMLElement>('[data-place="41"]')!;
    fireEvent.click(tile);
    act(() => reader.close());
    expect(document.activeElement).toBe(tile);
  });

  it('puts it back on the row that was pressed where two groups list the part', () => {
    reader.pins = { ...reader.pins, 23: [pin(21, 'Kotelnicheskaya'), pin(33, 'Triumph Palace')] };
    show([...MOSCOW, place(23, 'Towers of Moscow', towers, { has_parts: true, leaf_count: 2 })]);
    for (const row of screen.getAllByRole('button', { name: /: (Seven Sisters|Towers of Moscow)/, expanded: false })) fireEvent.click(row);
    for (const whole of ['20', '23']) {
      const pressed = screen.getAllByRole('button', { name: 'Kotelnicheskaya' }).find(row => row.dataset.whole === whole)!;
      fireEvent.click(pressed);
      act(() => reader.close());
      expect(document.activeElement).toBe(pressed);
    }
  });

  it('unfolds among the places no longer there too', () => {
    const gone = place(20, 'Seven Sisters', towers, { has_parts: true, leaf_count: 3, gone: true,
      no_longer: { cause: 'place', ending: 'destroyed', until: null, tickable: true, kept_outside: false },
    });
    reader.noLonger = { ...STILL.noLonger, rows: [gone], open: new Set(['14:no-longer']) };
    show(MOSCOW.slice(2));
    fireEvent.click(screen.getByRole('button', { name: /: Seven Sisters/, expanded: false }));
    expect(screen.getByRole('button', { name: 'Hilton' })).toBeInTheDocument();
  });

  it('leaves the part on the list where the points did not load, and the whole has none to unfold', () => {
    reader.pins = {};
    show(MOSCOW);
    expect(listed()).toContain(21);
  });

  it('leaves the part on the list where its whole is not', () => {
    show(MOSCOW.slice(1));
    expect(listed()).toEqual([22, 21]);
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

    act(() => reader.select(99));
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

    // The menu gives the focus back to its button as it closes, on every pick; the words belong to the field.
    for (let pick = 0; pick < 2; pick++) {
      screen.getByRole('button', { name: /More/ }).focus();
      choose(/More/, /Find by name/);
      expect(screen.getByRole('textbox', { name: 'Find by name' })).toHaveFocus();
    }
    fireEvent.change(screen.getByRole('textbox', { name: 'Find by name' }), { target: { value: 'karls' } });
    expect(listed()).toEqual([3]);
    expect(screen.getByText('1 place found')).toBeVisible();
  });

  describe('while it is being read (#3637)', () => {
    const showAt = (places: Experience[], view: MapView | null) => show(places, view);
    const at = (west: number): MapView => ({ west, south: 40, east: west + 1, north: 41, zoom: 12, center: [west + 0.5, 40.5] });
    // The museum and the cathedral stand in one view, the rest of the places in another.
    const TWO_TOWNS = VIENNA.map(each => ({ ...each, latitude: 40.5, longitude: each.id <= 2 ? 10.5 : 20.5 }));
    const scrollTo = (top: number) => {
      const list = document.querySelector('[data-place]')!.closest('[tabindex="-1"]')!;
      list.scrollTop = top;
      fireEvent.scroll(list);
    };

    it('follows the map from its top, and holds still once scrolled', () => {
      showAt(TWO_TOWNS, at(10));
      act(() => reader.moveMap(at(20)));
      expect(listed()).toEqual([3, 4, 5]);
      scrollTo(300);
      act(() => reader.moveMap(at(10)));
      expect(listed()).toEqual([3, 4, 5]);
    });

    it('holds still for a pointer resting on it or a press in it, and not for one passing over', () => {
      vi.useFakeTimers();
      try {
        showAt(TWO_TOWNS, at(20));
        const list = document.querySelector('[data-place]')!.closest('[tabindex="-1"]')!;
        fireEvent.pointerEnter(list);
        act(() => { vi.advanceTimersByTime(200); });
        fireEvent.pointerLeave(list);
        act(() => { vi.advanceTimersByTime(2000); });
        act(() => reader.moveMap(at(10)));
        expect(listed()).toEqual([1, 2]);

        fireEvent.pointerEnter(list);
        act(() => { vi.advanceTimersByTime(700); });
        fireEvent.pointerLeave(list);
        act(() => reader.moveMap(at(20)));
        expect(listed()).toEqual([1, 2]);

        fireEvent.click(screen.getByRole('button', { name: 'List the 3 on the map' }));
        expect(listed()).toEqual([3, 4, 5]);
        act(() => reader.moveMap(at(10)));
        expect(listed()).toEqual([1, 2]);
        fireEvent.pointerDown(list);
        act(() => reader.moveMap(at(20)));
        expect(listed()).toEqual([1, 2]);
      } finally {
        vi.useRealTimers();
      }
    });

    it("keeps a person's places together while the map is zoomed out, zoomed in on one of them and moved aside", () => {
      // Berlin: his two addresses, and a square that only the wider view holds.
      const einstein = [{ qid: 'Q937', label: 'Albert Einstein', who: 'theoretical physicist', acts: ['lived'], near: false, from_year: null, until_year: null }];
      const his = { image_url: null, marked_lives: einstein };
      const BERLIN = [
        place(11, 'Ehrenbergstraße 33', famous, { ...his, longitude: 13.28, latitude: 52.46 }),
        place(12, 'Haberlandstraße', famous, { ...his, longitude: 13.34, latitude: 52.49 }),
        place(13, 'Alexanderplatz', worship, { longitude: 13.41, latitude: 52.52 }),
      ];
      const BOTH = { west: 13.25, south: 52.44, east: 13.37, north: 52.51, zoom: 12 };
      showAt(BERLIN, BOTH);
      expect(listed()).toEqual([11, 12]);
      fireEvent.pointerDown(document.querySelector('[data-place="11"]')!);
      const line = () => screen.getByRole('status').textContent;

      act(() => reader.moveMap({ west: 13, south: 52.3, east: 13.7, north: 52.7, zoom: 10 }));
      expect(listed()).toEqual([11, 12]);
      expect(line()).toBe('The map has moved');
      act(() => reader.moveMap({ west: 13.33, south: 52.48, east: 13.35, north: 52.5, zoom: 15 }));
      expect(listed()).toEqual([11, 12]);
      expect(line()).toBe('The map has moved');
      act(() => reader.moveMap({ west: 13.4, south: 52.5, east: 13.5, north: 52.55, zoom: 13 }));
      expect(listed()).toEqual([11, 12]);
      expect(line()).toBe('These places are off the map');
    });

    it('is the map’s again once its reader has stayed away, and not while they only look up at the map', () => {
      vi.useFakeTimers();
      try {
        showAt(TWO_TOWNS, at(20));
        const list = document.querySelector('[data-place]')!.closest('[tabindex="-1"]')!;
        const leave = () => { fireEvent.pointerLeave(list); fireEvent.pointerOut(list, { relatedTarget: document.body }); };
        fireEvent.pointerOver(list);
        fireEvent.pointerDown(list);
        // Under the pointer it is read for as long as that stays.
        act(() => { vi.advanceTimersByTime(AWAY_MS * 2); });
        act(() => reader.moveMap(at(10)));
        expect(listed()).toEqual([3, 4, 5]);
        leave();
        act(() => { vi.advanceTimersByTime(AWAY_MS - 1); });
        act(() => reader.moveMap({ ...at(10), zoom: 13 }));
        expect(listed()).toEqual([3, 4, 5]);
        // It changes with the map, never by itself.
        act(() => { vi.advanceTimersByTime(1); });
        expect(listed()).toEqual([3, 4, 5]);
        act(() => reader.moveMap(at(10)));
        expect(listed()).toEqual([1, 2]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('is the map’s again ten seconds after the last key of a reader with no pointer on it', () => {
      vi.useFakeTimers();
      try {
        showAt(TWO_TOWNS, at(20));
        const list = document.querySelector('[data-place]')!.closest('[tabindex="-1"]')!;
        fireEvent.keyUp(list, { key: 'Tab' });
        act(() => { vi.advanceTimersByTime(AWAY_MS - 1); });
        act(() => reader.moveMap(at(10)));
        expect(listed()).toEqual([3, 4, 5]);
        act(() => { vi.advanceTimersByTime(1); });
        act(() => reader.moveMap({ ...at(10), zoom: 13 }));
        expect(listed()).toEqual([1, 2]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('says its places are off the map, and offers the way back to them and what the map shows', () => {
      reader.showView.mockClear();
      showAt(TWO_TOWNS, at(20));
      scrollTo(300);
      act(() => reader.moveMap(at(10)));
      expect(screen.getByRole('status')).toHaveTextContent('These places are off the map');
      fireEvent.click(screen.getByRole('button', { name: 'Go back to them' }));
      expect(reader.showView).toHaveBeenCalledWith(at(20));
      fireEvent.click(screen.getByRole('button', { name: 'List the 2 on the map' }));
      expect(listed()).toEqual([1, 2]);
      expect(screen.getByRole('status')).toHaveTextContent('2 of 5 places on the map');
    });

    it('says only that the map has moved where some of them are still on it, and nothing where all are', () => {
      showAt(TWO_TOWNS, { ...at(10), east: 21 });
      scrollTo(41);
      act(() => reader.moveMap(at(10)));
      expect(screen.getByRole('status')).toHaveTextContent('The map has moved');
      expect(screen.queryByRole('button', { name: 'Go back to them' })).toBeNull();
      act(() => reader.moveMap({ ...at(9), east: 22 }));
      expect(screen.getByRole('status')).toHaveTextContent('All 5 places on the map');
    });

    it('takes the map’s view again when the reader is back at its top', () => {
      showAt(TWO_TOWNS, at(20));
      scrollTo(300);
      act(() => reader.moveMap(at(10)));
      scrollTo(0);
      expect(listed()).toEqual([1, 2]);
    });

    it('is of what the map shows once a place opened by a link is closed, since nobody had seen another', () => {
      reader.opensOn = 1;
      showAt(TWO_TOWNS, null);
      act(() => reader.moveMap({ ...at(9), east: 22 }));
      act(() => reader.moveMap(at(10)));
      act(() => reader.close());
      expect(listed()).toEqual([1, 2]);
      expect(screen.getByRole('status')).toHaveTextContent('2 of 5 places on the map');
    });

    it('is where it was left when an open place is closed, wherever the map went meanwhile', () => {
      showAt(TWO_TOWNS, at(20));
      fireEvent.click(screen.getByRole('button', { name: /^Karlskirche/ }));
      act(() => reader.moveMap(at(10)));
      act(() => reader.close());
      expect(listed()).toEqual([3, 4, 5]);
      act(() => reader.moveMap({ ...at(10), zoom: 13 }));
      expect(listed()).toEqual([1, 2]);
    });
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

describe("a person's places shown together on the map", () => {
  const haydn = [{ qid: 'Q7349', label: 'Joseph Haydn', who: null, acts: ['lived'], near: false }];
  const places = [
    place(5, 'Franz Schubert: lived here', famous, { marked_lives: schubert }), place(6, 'Franz Schubert: died here', famous, { marked_lives: schubert }),
    place(7, 'Haydnhaus', famous, { marked_lives: haydn }),
  ];
  const theirs = () => screen.getByRole('button', { name: "Show Franz Schubert's places on the map" });
  const fold = () => screen.getByRole('button', { name: /^Franz Schubert.*2 places$/ });
  const line = () => screen.queryByText('Showing the 2 places of Franz Schubert');

  it('has a button beside the head of a person with several, outside the fold', () => {
    show(places, null, 11);
    expect(screen.getAllByRole('button', { name: /places on the map$/ })).toEqual([theirs()]);
    expect(fold().contains(theirs())).toBe(false);
    expect(theirs().getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(theirs());
    expect(theirs().getAttribute('aria-pressed')).toBe('true');
    expect(line()).toBeVisible();
    fireEvent.click(theirs());
    expect(line()).toBeNull();
  });

  it('ends as the person is folded, and unfolds them as it begins', () => {
    show(places, null, 11);
    fireEvent.click(theirs());
    fireEvent.click(fold());
    expect(line()).toBeNull();
    expect(listed()).toEqual([7]);
    fireEvent.click(theirs());
    expect(line()).toBeVisible();
    expect(listed()).toEqual(expect.arrayContaining([5, 6]));
  });

  it('keeps them on the list wherever the map goes, and ends from the line with the keyboard on the list', () => {
    show(places, { west: 16, south: 48, east: 17, north: 49, zoom: 12, center: [16.5, 48.5] }, 11);
    fireEvent.click(theirs());
    act(() => reader.moveMap({ west: 2, south: 48, east: 3, north: 49, zoom: 12, center: [2.5, 48.5] }));
    expect(listed()).toEqual(expect.arrayContaining([5, 6]));
    expect(screen.queryByText('The map has moved')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show all places' }));
    expect(line()).toBeNull();
    expect(document.activeElement).not.toBe(document.body);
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
