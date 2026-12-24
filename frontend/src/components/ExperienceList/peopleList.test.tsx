/**
 * Map mode's list of Famous people's places by the person (#3462), drawn whole
 * over Vienna: Franz Schubert with two places, the house in Herrengasse where
 * Franz Grillparzer and Joseph von Eichendorff both lived, Albert Einstein,
 * known worldwide, and a place of Sigmund Freud's nobody has read what happened at.
 *
 * The list, its rows and its folds are the real ones. The context it reads is
 * held in a small state here, and the map, the server and the dialogs are out.
 */

import { useMemo, useRef, useState } from 'react';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Experience } from '../../api/experiences';
import { queryKeys } from '../../api/queryKeys';
import { HoverProvider } from '../../hooks/useHoverContext';
import { effectiveNarrowings, kindTypeIndex } from '../../utils/kindTypeIndex';
import type { Narrowing } from '../../utils/typeChoices';

const REGION = 3077;
const FAMOUS = "Famous people's places";
const BADGE = 'Person known worldwide';
const ALL: Narrowing = { type: null, worldwide: false };

const life = (qid: string, label: string, from: number, until: number, who: string) =>
  ({ qid, label, who, acts: ['lived'], near: false, from_year: from, until_year: until });
const kind = { kind_id: 11, kind_name: FAMOUS, kind_priority: 14, type: 'residence', source_id: 14 };
const place = (id: number, name: string, lives: object[] | undefined, over: object = {}) => ({
  id, name, subtitle: null, ...kind, kinds: [kind], marked_lives: lives, has_parts: false, cast_group: false, location_count: 1,
  image_url: null, image_credit: null, longitude: 16.37, latitude: 48.21, treasure_count: 0, finds_count: 0, is_new: false, ...over,
}) as unknown as Experience;

const schubert = (from: number, until: number) => life('Q7312', 'Franz Schubert', from, until, 'Austrian composer');
const VIENNA = [
  place(1, 'Albert Einstein: lived here', [life('Q937', 'Albert Einstein', 1911, 1912, 'German-born theoretical physicist')], { person_known_worldwide: true }),
  place(2, 'Franz Grillparzer and Joseph Freiherr von Eichendorff: lived here', [
    life('Q154438', 'Franz Grillparzer', 1812, 1813, 'Austrian dramatist and poet'),
    life('Q77204', 'Joseph Freiherr von Eichendorff', 1810, 1812, 'German poet and novelist'),
  ]),
  place(3, 'Franz Schubert: lived here', [schubert(1822, 1823)]),
  place(4, 'Franz Schubert: lived here', [schubert(1801, 1808)], { address: { text: 'Säulengasse 3', from_map: true } }),
  place(5, 'Sigmund Freud: spent time here', undefined, { person_known_worldwide: true, address: { text: 'Berggasse 19', from_map: true } }),
];

const visits = vi.hoisted(() => ({ ticked: new Set<number>(), mark: vi.fn(), select: (() => {}) as (id: number | null) => void }));
let context: Record<string, unknown> = {};
vi.mock('../../hooks/useExperienceContext', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../hooks/useExperienceContext')>()),
  useExperienceContext: () => context,
}));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ isAuthenticated: true, isCurator: false, user: null }) }));
vi.mock('../../hooks/useNavigation', () => ({
  useNavigation: () => ({ selectedRegion: { id: REGION, name: 'Vienna' }, selectedWorldView: null, isCustomWorldView: false }),
}));
vi.mock('../../hooks/useVisitedExperiences', () => ({
  useVisitedExperiences: () => ({
    visitedStatusOf: (id: number) => (visits.ticked.has(id) ? 'visited' : 'not_visited'), progressOf: () => undefined,
    markVisited: visits.mark, unmarkVisited: () => {}, isWholeTicked: () => false,
  }),
  usePinVisits: () => ({ tickPin: () => {}, untickPin: () => {}, markAllPlaces: () => {}, unmarkAllPlaces: () => {}, isPinTicked: () => false }),
  useViewedTreasures: () => ({ isViewed: () => false }),
  useVisitWritePending: () => false,
}));
vi.mock('../../hooks/useRegionLocations', () => ({
  useRegionLocations: () => ({ locationsByExperience: {}, groundsByExperience: {}, locationsResolved: true }),
}));
vi.mock('../../hooks/useExperienceCardReady', () => ({ useExperienceCardReady: () => true }));
vi.mock('../../hooks/useNewBadgeImpressions', () => ({ useNewBadgeImpressions: () => {} }));
vi.mock('./ExperienceExpandedDetails', () => ({
  ExperienceExpandedDetails: ({ addressInRow }: { addressInRow?: boolean }) => <div data-testid="card">{addressInRow && 'address in the row'}</div>,
}));
vi.mock('../shared/lazyVisitTrips', () => ({ LazyVisitDateLine: () => null, LazyVisitRemovedLine: () => null }));
vi.mock('../shared/lazyCurationDialogs', () => ({
  LazyAddExperienceDialog: () => null, LazyCurationDialog: () => null, LazyPinCorrectionDialog: () => null, LazyWorkPreviewDialog: () => null,
}));

import { ExperienceList } from '../ExperienceList';

// The list is virtualised and happy-dom has no layout: a height mounts its rows.
const real = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
const frame = globalThis.requestAnimationFrame;
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get(this: HTMLElement) { return this.tagName === 'LI' ? 50 : 1200; } });
  // At once, so no frame of a scroll outlives the list it moves.
  globalThis.requestAnimationFrame = (run) => { run(0); return 0; };
});
afterAll(() => {
  if (real) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', real);
  globalThis.requestAnimationFrame = frame;
});
beforeEach(() => { visits.ticked.clear(); visits.mark.mockClear(); });

/** What the list reads of Map mode's context, with the open card and the narrowing in a state. */
function Vienna({ narrowing }: { narrowing: Narrowing }) {
  const [selected, setSelected] = useState<number | null>(null);
  const [chosen, setChosen] = useState<ReadonlyMap<string, Narrowing>>(new Map([[FAMOUS, narrowing]]));
  const index = useMemo(() => kindTypeIndex(VIENNA, chosen), [chosen]);
  const narrowings = useMemo(() => effectiveNarrowings(index), [index]);
  const scroller = useRef<HTMLDivElement>(null);
  visits.select = setSelected;
  context = useMemo(() => ({
    ...STILL, selectedExperienceId: selected, toggleSelectedExperience: (id: number) => setSelected(open => (open === id ? null : id)),
    kindTypeIndex: index, kindNarrowings: narrowings, narrowKind: (name: string, to: Narrowing) => setChosen(new Map([[name, to]])),
  }), [selected, index, narrowings]);
  return <div ref={scroller}><ExperienceList scrollContainerRef={scroller} /></div>;
}
const nothing = () => {};
const STILL = {
  experiences: VIENNA, experiencesLoading: false, curatesRegion: false, regionId: REGION, viewBounds: null, selectedPointId: null,
  noLonger: { rows: [], open: new Set(), toggle: nothing, find: () => undefined }, arrivedAtExperienceId: null,
  tail: { counts: [], open: new Set(), places: new Map(), failed: new Set(), card: null, toggle: nothing }, tailPoints: {}, tailGrounds: {},
  openPoint: nothing, closePoint: nothing, dropPoint: nothing, settleArrival: nothing, triggerFlyTo: nothing, setFoldedKindNames: nothing,
  portraits: {
    Q7312: {
      image_url: 'http://commons.wikimedia.org/wiki/Special:FilePath/Schubert.jpg',
      image_credit: { author: 'A photographer', license: 'CC BY 4.0', licenseUrl: null, detailsUrl: 'https://commons.wikimedia.org/wiki/File:Schubert.jpg', attributionRequired: true },
    },
  },
  getExperienceById: (id: number) => VIENNA.find(exp => exp.id === id),
};

function show(narrowing: Narrowing = ALL) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(queryKeys.experiences.kinds, []);
  render(
    <MemoryRouter><QueryClientProvider client={client}><HoverProvider><Vienna narrowing={narrowing} /></HoverProvider></QueryClientProvider></MemoryRouter>,
  );
}

/** The list as a reader is told it, a line a row: without the initials of a portrait, which stand beside the name. */
const lines = () => screen.getAllByRole('listitem').map((item) => {
  const said = item.cloneNode(true) as HTMLElement;
  said.querySelectorAll('[aria-hidden="true"]').forEach(hidden => hidden.remove());
  return said.textContent;
});
const row = (says: string) => screen.getAllByRole('listitem').find(item => item.textContent?.includes(says))!;
const selected = (item: HTMLElement) => item.querySelector('[data-selected="true"]') !== null;

describe('the list by the person', () => {
  it('names each person once over their places, which say what they did and when', () => {
    show();
    expect(lines()).toEqual([
      expect.stringContaining(`${FAMOUS} (5)`),
      `Albert Einstein${BADGE}German-born theoretical physicist`,
      'Lived here, 1911–1912',
      'Franz GrillparzerAustrian dramatist and poet',
      'Lived here, 1812–1813',
      'Franz SchubertAustrian composer2 places',
      // Its address first, where the place has one (ADR-0312).
      'Säulengasse 3Lived here, 1801–1808',
      'Lived here, 1822–1823',
      'Joseph Freiherr von EichendorffGerman poet and novelist',
      'Lived here, 1810–1812',
      `Sigmund Freud: spent time here${BADGE}`,
    ]);
  });

  it('credits the map once for the addresses it gave, while the group is open and shows one', () => {
    show();
    const credits = () => screen.queryAllByRole('link', { name: '© OpenStreetMap contributors' });
    expect(credits()).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${FAMOUS}`) }));
    expect(credits()).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${FAMOUS}`) }));
    // Narrowed to Einstein, whose place has no address, the list shows nothing of the map's.
    fireEvent.click(screen.getByRole('checkbox', { name: /known worldwide/ }));
    expect(credits()).toHaveLength(0);
  });

  it('folds the places of a person with several, and heads those of one with no control', () => {
    show();
    const head = screen.getByRole('button', { name: /Franz Schubert.*2 places/ });
    expect(head).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(head);
    expect(head).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Lived here, 1801–1808')).not.toBeInTheDocument();
    expect(screen.getByText('Lived here, 1911–1912')).toBeInTheDocument();
    fireEvent.click(head);
    expect(screen.getByText('Lived here, 1801–1808')).toBeInTheDocument();

    expect(screen.getByRole('heading', { name: 'Albert Einstein' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Albert Einstein/ })).not.toBeInTheDocument();
    // A row's own control says whose place it is and when, alike for no two of them.
    expect(screen.getByRole('button', { name: 'Open Franz Schubert: lived here, 1801–1808, Säulengasse 3' })).toBeInTheDocument();
  });

  it('heads a person with their portrait, whose credit is no part of the fold, and with initials where they have none (ADR-0313)', () => {
    show();
    expect(within(row('Albert Einstein')).getByText('AE')).toBeInTheDocument();
    const head = screen.getByRole('button', { name: /^Franz Schubert/ });
    const pictures = document.querySelectorAll('img[src*="Schubert.jpg"]');
    // Once over his two places, and on neither of their rows.
    expect(pictures).toHaveLength(1);
    fireEvent.load(pictures[0]);
    const credit = screen.getByRole('button', { name: /^Picture credit: © A photographer/ });
    expect(head).not.toContainElement(credit);
    fireEvent.click(credit);
    expect(head).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('link', { name: 'A photographer', hidden: true })).toBeInTheDocument();
  });

  it('counts and ticks a place of two people once, on both of its rows', () => {
    visits.ticked.add(2);
    show();
    expect(screen.getByText(`${FAMOUS} (5)`)).toBeInTheDocument();
    const box = (says: string) => within(row(says)).getByRole('checkbox');
    expect(box('1812–1813')).toBeChecked();
    expect(box('1810–1812')).toBeChecked();
    expect(box('1801–1808')).not.toBeChecked();
    fireEvent.click(box('1801–1808'));
    expect(visits.mark).toHaveBeenCalledExactlyOnceWith(4);
  });

  it('opens the card in the row clicked, and the other row says it is selected', () => {
    show();
    const [grillparzer, eichendorff] = ['1812–1813', '1810–1812'];
    fireEvent.click(screen.getByText(/1810–1812/));
    expect(within(row(eichendorff)).getByTestId('card')).toBeInTheDocument();
    expect(selected(row(eichendorff))).toBe(true);
    expect(row(grillparzer).querySelector('[data-marked="true"]')).not.toBeNull();
    expect(screen.getAllByTestId('card')).toHaveLength(1);

    // A click on the other row moves the card there and closes nothing.
    fireEvent.click(screen.getByText(/1812–1813/));
    expect(within(row(grillparzer)).getByTestId('card')).toBeInTheDocument();
    expect(screen.getAllByTestId('card')).toHaveLength(1);
    // And a click on the open row closes it.
    fireEvent.click(screen.getByText(/1812–1813/));
    expect(screen.queryByTestId('card')).not.toBeInTheDocument();
  });

  it('tells the card its row says the address, and only where it does (ADR-0312)', () => {
    show();
    fireEvent.click(screen.getByText('Säulengasse 3'));
    expect(screen.getByTestId('card')).toHaveTextContent('address in the row');
    // Opened by what they did there: that place has no address in the row.
    fireEvent.click(screen.getByText('Lived here, 1822–1823'));
    expect(screen.getByTestId('card')).toBeEmptyDOMElement();
    // Under nobody a row is titled by the place's name, whatever address it has.
    fireEvent.click(screen.getByText(/Sigmund Freud/));
    expect(screen.getByTestId('card')).toBeEmptyDOMElement();
  });

  it('opens a folded person for a place chosen on the map', () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: /^Franz Schubert/ }));
    expect(screen.queryByText('Lived here, 1822–1823')).not.toBeInTheDocument();
    act(() => visits.select(3));
    expect(within(row('1822–1823')).getByTestId('card')).toBeInTheDocument();
  });

  it('says that a person is known worldwide while everybody is listed, and leaves it to the ticked box otherwise', () => {
    show({ type: null, worldwide: true });
    expect(lines().slice(1)).toEqual(['Albert EinsteinGerman-born theoretical physicist', 'Lived here, 1911–1912', 'Sigmund Freud: spent time here']);
    expect(screen.getByRole('heading', { name: 'Albert Einstein' })).toBeInTheDocument();
    expect(screen.getByText(`${FAMOUS} (2 of 5)`)).toBeInTheDocument();
    expect(screen.queryByText(BADGE)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('checkbox', { name: /known worldwide/ }));
    expect(screen.getAllByText(BADGE)).toHaveLength(2);
    for (const says of ['Albert Einstein', 'Sigmund Freud']) expect(within(row(says)).getByText(BADGE)).toBeInTheDocument();
  });
});
