/** Vienna's works on one wall: who shows each, what a press on one does, and what a tick asks. */

import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { RegionWork } from '../../api/experiences';
import type { MapView } from '../../utils/viewBounds';

const { showView, read, point, pointTogether, openPlace, markViewed, unmarkViewed, reader } = vi.hoisted(() => ({
  read: vi.fn(), point: vi.fn(), pointTogether: vi.fn(), openPlace: vi.fn(), markViewed: vi.fn(), unmarkViewed: vi.fn(),
  reader: { signedIn: true, seen: new Set<number>(), regionId: 2459, unlisted: new Set<number>(), view: null as MapView | null, placeId: null as number | null },
  showView: vi.fn(),
}));
vi.mock('../../api/experiences', () => ({ fetchRegionWorks: read }));
vi.mock('../../hooks/useExperienceContext', () => ({
  useExperienceContext: () => ({
    viewBounds: reader.view, showView, selectedExperienceId: reader.placeId, regionId: reader.regionId, listsWorks: true, setSelectedExperienceId: openPlace, experiencesLoading: false,
    getExperienceById: (id: number) => (reader.unlisted.has(id) ? undefined : { id }),
  }),
}));
vi.mock('../../hooks/useHoverContext', () => ({ useHoverActions: () => ({ setHoveredFromList: point, setHoveredTogether: pointTogether }) }));
vi.mock('../../hooks/useNavigation', () => ({ useNavigation: () => ({ selectedRegion: null }) }));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ isAuthenticated: reader.signedIn }) }));
vi.mock('../../hooks/useVisitedExperiences', () => ({
  useViewedTreasures: () => ({ viewedIds: reader.seen, markViewed, unmarkViewed }), useVisitWritePending: () => false,
}));
vi.mock('../shared/lazyVisitTrips', () => ({ LazyVisitDateLine: () => null, LazyVisitRemovedLine: ({ scope }: { scope: number }) => <p>{`undo in ${scope}`}</p>, LazyTripsSection: ({ venueId }: { venueId: number }) => <p>{`trips to ${venueId}`}</p> }));

import { WorksTab } from './WorksTab';

const BELVEDERE = { id: 10, name: 'Belvedere' };
const MAK = { id: 11, name: 'MAK' };
const work = (id: number, name: string, maker: string, shownAt: RegionWork['shown_at'], pictured = true): RegionWork => ({
  id, name, treasure_type: 'painting', artists: [maker], attributed_artists: [], artists_curated: false, made: null, image_credit: null, wikipedia_url: null, is_iconic: false,
  image_url: pictured ? `http://commons.wikimedia.org/wiki/Special:FilePath/${id}.jpg` : null, shown_at: shownAt,
});
const WAVE = work(1, 'The Great Wave', 'Hokusai', [BELVEDERE, MAK]);
const LOST = work(2, 'A drawing', 'Nobody', [MAK], false);
const KISS = work(3, 'The Kiss', 'Gustav Klimt', [BELVEDERE]);
const VENUES = [{ ...BELVEDERE, works: 2 }, { ...MAK, works: 2 }];
const answer = (works: RegionWork[], total = works.length, famous = 0) => ({ works, total, famous, region_total: total, venues: VENUES });

let client: QueryClient;
function Reads({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
const draw = async () => {
  render(<Reads><WorksTab /></Reads>);
  await screen.findByText('The Kiss');
};

beforeEach(() => {
  vi.clearAllMocks();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  read.mockResolvedValue(answer([WAVE, LOST, KISS]));
  Object.assign(reader, { signedIn: true, seen: new Set(), regionId: 2459, unlisted: new Set(), view: null, placeId: null });
});

describe('WorksTab', () => {
  it('lists the works with a picture first, each with the place that shows it as a way there', async () => {
    await draw();
    expect(screen.getByText('All 3 works on the map')).toBeInTheDocument();
    const names = [...document.querySelectorAll('[data-work]')].map(each => each.getAttribute('data-work'));
    expect(names).toEqual(['1', '3', '2']);
    fireEvent.click(screen.getByRole('button', { name: 'Belvedere' }));
    expect(openPlace).toHaveBeenCalledWith(10);
  });

  it('heads the famous works and the rest with how many there are of each', async () => {
    read.mockResolvedValue(answer([{ ...KISS, is_iconic: true }, WAVE, LOST], 51, 14));
    await draw();
    expect(within(screen.getByRole('region', { name: 'Famous works (14)' })).getByText('The Kiss')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'More works (37)' })).getByText('A drawing')).toBeInTheDocument();
  });

  it('promises no larger picture over one that opens the work', async () => {
    await draw();
    for (const press of document.querySelectorAll('button:has(> img)')) expect(getComputedStyle(press).cursor).toBe('pointer');
  });

  it('marks on the map the place that shows the work pointed at, every one where several do', async () => {
    await draw();
    fireEvent.mouseEnter(screen.getByText('The Kiss'));
    expect(point).toHaveBeenLastCalledWith(10);
    fireEvent.mouseLeave(screen.getByText('The Kiss'));
    expect(point).toHaveBeenLastCalledWith(null);
    fireEvent.mouseEnter(screen.getByText('The Great Wave'));
    expect(pointTogether).toHaveBeenLastCalledWith([10, 11]);
  });

  it('ticks a work at the one place that shows it', async () => {
    await draw();
    fireEvent.click(screen.getByRole('button', { name: 'I saw it: The Kiss' }));
    expect(markViewed).toHaveBeenCalledWith({ treasureId: 3, experienceId: 10 });
  });

  it('asks where a work was seen that several places show', async () => {
    await draw();
    fireEvent.click(screen.getByRole('button', { name: 'I saw it: The Great Wave' }));
    expect(markViewed).not.toHaveBeenCalled();
    fireEvent.click(within(await screen.findByRole('menu', { name: 'Where did you see it?' })).getByText('MAK'));
    expect(markViewed).toHaveBeenCalledWith({ treasureId: 1, experienceId: 11 });
  });

  it('takes a tick back without asking', async () => {
    reader.seen = new Set([1]);
    await draw();
    fireEvent.click(screen.getByRole('button', { name: 'I saw it: The Great Wave' }));
    expect(unmarkViewed).toHaveBeenCalledWith(1);
  });

  it('offers no tick to somebody who is not signed in', async () => {
    reader.signedIn = false;
    await draw();
    expect(screen.queryByRole('button', { name: /I saw it/ })).toBeNull();
  });

  it('opens a work with every place that shows it, and adds a trip only where one does', async () => {
    reader.seen = new Set([1, 3]);
    await draw();
    fireEvent.click(screen.getByText('The Great Wave'));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Shown at Belvedere and MAK');
    expect(dialog).not.toHaveTextContent('trips to');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('trips to 10')).toBeInTheDocument();
  });

  it('asks the server for what is typed and for the place chosen', async () => {
    await draw();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find a work or an artist' }), { target: { value: ' klimt ' } });
    await waitFor(() => expect(read).toHaveBeenLastCalledWith(2459, { venueId: null, search: 'klimt', view: null, offset: 0 }));
    fireEvent.click(screen.getByRole('button', { name: 'Every place' }));
    fireEvent.click(await screen.findByRole('menuitemcheckbox', { name: /MAK/ }));
    await waitFor(() => expect(read).toHaveBeenLastCalledWith(2459, { venueId: 11, search: 'klimt', view: null, offset: 0 }));
  });

  it('reads the next page after the works on hand', async () => {
    read.mockResolvedValueOnce(answer([WAVE, KISS], 3)).mockResolvedValueOnce(answer([LOST], 3));
    await draw();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Show more works' })); });
    expect(read).toHaveBeenLastCalledWith(2459, { venueId: null, search: '', view: null, offset: 2 });
    expect(await screen.findByText('A drawing')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Show more works' })).toBeNull();
  });

  it('reads the next page as one of the last works on hand is opened', async () => {
    read.mockResolvedValueOnce(answer([WAVE, KISS], 3)).mockResolvedValueOnce(answer([LOST], 3));
    await draw();
    await act(async () => { fireEvent.click(screen.getByText('The Kiss')); });
    expect(read).toHaveBeenLastCalledWith(2459, { venueId: null, search: '', view: null, offset: 2 });
  });

  it('says how many of the places the map does not draw', async () => {
    reader.unlisted = new Set([MAK.id]);
    await draw();
    expect(screen.getByText(/^1 of the 2 places with works is not drawn on the map/)).toBeInTheDocument();
  });

  it('offers the way back from an untick that took trips with it', async () => {
    await draw();
    expect(screen.getByText('undo in 2459')).toBeInTheDocument();
  });

  it('never shows the works of the region left while the next one is read', async () => {
    const { rerender } = render(<Reads><WorksTab /></Reads>);
    await screen.findByText('The Kiss');
    read.mockReturnValue(new Promise(() => undefined));
    reader.regionId = 2658;
    rerender(<Reads><WorksTab /></Reads>);
    expect(screen.queryByText('The Kiss')).toBeNull();
  });

  it('says so where the region shows no work, and offers another try where the read failed', async () => {
    read.mockResolvedValueOnce({ works: [], total: 0, famous: 0, region_total: 0, venues: [] });
    const { unmount } = render(<Reads><WorksTab /></Reads>);
    expect(await screen.findByText('No works are listed here yet.')).toBeInTheDocument();
    unmount();
    client.clear();
    read.mockRejectedValueOnce(new Error('500'));
    render(<Reads><WorksTab /></Reads>);
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('The Kiss')).toBeInTheDocument();
  });

  describe('following the map', () => {
    const GERMANY: MapView = { west: 5, south: 47, east: 15, north: 55, zoom: 5 };
    const BERLIN: MapView = { west: 13, south: 52, east: 14, north: 53, zoom: 10 };
    const inBerlin = { works: [KISS], total: 1, famous: 0, region_total: 3, venues: [{ ...VENUES[0], in_view: true }, { ...VENUES[1], in_view: false }] };
    /** The server's answer to each view: all three works in Germany's, one in Berlin's. */
    const answers = (berlin: object = inBerlin) => read.mockImplementation((_id: number, { view }: { view: { box: { west: number } } | null }) =>
      Promise.resolve(view?.box.west === BERLIN.west ? berlin : answer([WAVE, LOST, KISS])));
    const start = async () => {
      reader.view = GERMANY;
      const { rerender } = render(<Reads><WorksTab /></Reads>);
      await screen.findByText('The Great Wave');
      return (view: MapView) => { reader.view = view; rerender(<Reads><WorksTab /></Reads>); };
    };
    const list = () => document.querySelector<HTMLElement>('[tabindex="-1"]')!;

    it('lists what the places on the map show, and every work of the region once asked', async () => {
      answers();
      const move = await start();
      move(BERLIN);
      expect(await screen.findByText('1 of 3 works on the map')).toBeInTheDocument();
      expect(screen.queryByText('A drawing')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'List all 3' }));
      expect(await screen.findByText('A drawing')).toBeInTheDocument();
      expect(screen.getByText('All 3 works')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Only those on the map' }));
      expect(await screen.findByText('1 of 3 works on the map')).toBeInTheDocument();
    });

    it('waits for its reader, and lists what the map shows at a press', async () => {
      answers();
      const move = await start();
      fireEvent.pointerDown(list());
      move(BERLIN);
      const catchUp = await screen.findByRole('button', { name: 'List the one on the map' });
      expect(screen.getByText('A drawing')).toBeInTheDocument();
      fireEvent.click(catchUp);
      await waitFor(() => expect(screen.queryByText('A drawing')).toBeNull());
      expect(list()).toHaveFocus();
    });

    it('offers nothing before the server has answered for the view', async () => {
      const move = await start();
      read.mockReturnValue(new Promise(() => undefined));
      fireEvent.pointerDown(list());
      move(BERLIN);
      await waitFor(() => expect(read).toHaveBeenLastCalledWith(2459, expect.objectContaining({ view: expect.objectContaining({ zoom: 10 }) })));
      expect(screen.queryByRole('button', { name: /^List the/ })).toBeNull();
      expect(screen.getByText('A drawing')).toBeInTheDocument();
    });

    it('says the map has moved where the new view could not be read, and asks again at a press', async () => {
      const move = await start();
      read.mockRejectedValueOnce(new Error('429'));
      fireEvent.pointerDown(list());
      move(BERLIN);
      const again = await screen.findByRole('button', { name: 'List the works on the map' });
      expect(screen.getByText('The map has moved')).toBeInTheDocument();
      expect(screen.getByText('A drawing')).toBeInTheDocument();
      answers();
      fireEvent.click(again);
      expect(await screen.findByText('1 of 3 works on the map')).toBeInTheDocument();
    });

    it('is kept while a place opened from it has the map', async () => {
      answers();
      const move = await start();
      reader.placeId = 10;
      move(GERMANY);
      move(BERLIN);
      await screen.findByRole('button', { name: 'List the one on the map' });
      expect(screen.getByText('A drawing')).toBeInTheDocument();
    });

    it('leads back where nothing on screen in the list is on the map any more', async () => {
      // Under a tall picture the name is below the list's edge, and the work is on screen all the same.
      const box = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        return (this.dataset.work ? { top: 300, bottom: 320 } : { top: 0, bottom: 200 }) as DOMRect;
      });
      answers({ ...inBerlin, works: [], total: 0, venues: VENUES.map(venue => ({ ...venue, in_view: false })) });
      const move = await start();
      fireEvent.pointerDown(list());
      move(BERLIN);
      expect(await screen.findByText('These works are off the map')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Go back to them' }));
      expect(showView).toHaveBeenCalledWith(GERMANY);
      box.mockRestore();
    });

    it('says so where no place on the map shows a work, under the way to all of them', async () => {
      answers({ ...inBerlin, works: [], total: 0 });
      const move = await start();
      move(BERLIN);
      expect(await screen.findByText('No place on the map shows these works.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'List all 3' })).toBeInTheDocument();
    });
  });
});
