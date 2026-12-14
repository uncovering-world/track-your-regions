/**
 * The line under the newest tick (#2120), on the mock's Pantheon: today saved
 * by the request after the tick, "Change" opening the quick choices in the
 * line and Escape closing them, the cross and "Don't ask in this session",
 * and a question in past travels. Every control waits on a visit write. The
 * line and the session are the ticking traveller's own. On the sofa, the
 * Prado and the Thyssen saved as today are asked about once when Kinkaku-ji
 * is ticked ten minutes later.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useEffect } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';

const addTrips = vi.fn();
const changeTrips = vi.fn();
const moveTrips = vi.fn();
let pending = false;
vi.mock('../../../api/trips', () => ({
  addTrips: (...args: unknown[]) => addTrips(...args),
  changeTrips: (...args: unknown[]) => changeTrips(...args),
  moveTrips: (...args: unknown[]) => moveTrips(...args),
}));
vi.mock('../../../hooks/useVisitedExperiences', () => ({ useVisitWritePending: () => pending }));

import { VisitDateLine } from './VisitDateLine';
import { closeOffer, forgetGuessesOn, forgetOffer, offerDate, useCurrentOffer } from './offerRuntime';
import { readSession, type OfferSession } from './dateOffer';
import { formatApproximateDate, monthNames } from '../../../utils/dateFormat';
import { ApiError } from '../../../api/fetchUtils';
import { forgetPastYear, noteLineOffer, useGivenYears, useLineYear, usePastYear } from '../pastYear';
import { PastYearOffer } from '../PastYearOffer';
import { dateLineAt, forgetTraveller, handleTicks, OFFER_SESSION_KEY, OFFER_SILENCE_KEY, writeOrigin } from '../visitRemovals';

const PANTHEON = { visitOf: { of: 'place' as const, id: 9001 }, venueId: null, name: 'Pantheon', latitude: 41.8986, longitude: 12.4769, stood: null };
const savedTrip = (id: number, year: number | null, month: number | null, day: number | null) =>
  ({ visitOf: PANTHEON.visitOf, trip: { id, year, month, day, createdAt: null } });

beforeEach(() => {
  sessionStorage.clear();
  forgetOffer();
  pending = false;
  addTrips.mockReset().mockImplementation(async (_ids: number[], d: { year: number; month: number; day: number }) =>
    ({ success: true, trips: [savedTrip(71, d.year, d.month, d.day)] }));
  changeTrips.mockReset().mockImplementation(async () => ({ success: true, trips: [savedTrip(71, 2026, 1, 1)] }));
});
afterEach(() => act(() => { closeOffer(); forgetPastYear(); }));

/** What `LazyVisitDateLine` does with the offer the line shows: tells the lists the year it saved. */
function LineYear() {
  const offer = useCurrentOffer();
  useEffect(() => { noteLineOffer(offer); }, [offer]);
  return null;
}

function tickPantheon(createdAt?: string, owner = 7) {
  act(() => offerDate(PANTHEON.visitOf.id, [PANTHEON], new QueryClient(), writeOrigin(owner, createdAt)));
  // As the lazy line mounts it: the offer of the year it saved beside it, in the list's chunk.
  render(<><VisitDateLine /><LineYear /><PastYearOffer /></>);
}

describe('the line under the newest tick', () => {
  it('saves today by the request after the tick, and says so under the row that made it', async () => {
    tickPantheon();
    const now = new Date();
    await waitFor(() => expect(addTrips).toHaveBeenCalledWith(
      [{ ...PANTHEON.visitOf, venueId: null }], { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() },
    ));
    expect(screen.getByRole('status').textContent).toMatch(/^Visited today, /);
    expect(dateLineAt()).toBe(PANTHEON.visitOf.id);
  });

  it('opens the quick choices in the line, closes them on Escape, and moves the saved trip on a choice', async () => {
    tickPantheon();
    await waitFor(() => expect(addTrips).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    const choices = screen.getByRole('group', { name: 'When were you here?' });
    fireEvent.keyDown(choices, { key: 'Escape' });
    expect(screen.queryByRole('group')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Yesterday' })); });
    expect(changeTrips).toHaveBeenCalledWith([71], expect.objectContaining({ year: expect.any(Number) }));
    expect(screen.getByRole('status').textContent).toMatch(/^Visited yesterday, /);
  });

  it('closes on the cross, and stays closed for the session after "Don\'t ask in this session"', async () => {
    tickPantheon();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(dateLineAt()).toBeNull();

    act(() => offerDate(PANTHEON.visitOf.id, [PANTHEON], new QueryClient(), writeOrigin(7)));
    fireEvent.click(screen.getByRole('button', { name: "Don't ask in this session" }));
    act(() => offerDate(PANTHEON.visitOf.id, [PANTHEON], new QueryClient(), writeOrigin(7)));
    expect(dateLineAt()).toBeNull();
    // On a trip today is still saved for each tick, the silenced one too.
    await waitFor(() => expect(addTrips).toHaveBeenCalledTimes(3));
  });

  it('asks a new traveller for a year and saves nothing until they answer', async () => {
    tickPantheon(new Date().toISOString());
    expect(addTrips).not.toHaveBeenCalled();
    expect(screen.getByRole('status').textContent).toBe('When were you here?');
    const thisYear = new Date().getFullYear();
    expect(screen.getByRole('button', { name: String(thisYear - 3) })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Earlier…' })).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: String(thisYear - 1) })); });
    expect(addTrips).toHaveBeenCalledWith([{ ...PANTHEON.visitOf, venueId: null }], { year: thisYear - 1, month: null, day: null });
    expect(screen.getByRole('status').textContent).toBe(`Visited in ${thisYear - 1}. Using ${thisYear - 1} for the next places`);
  });

  it('offers the lists as of a saved past year once, notes it for the menu, and never switches them by itself (#2653)', async () => {
    function ListsYear() {
      const given = useGivenYears();
      const noted = given.map(g => [g.year, g.label].join(' ')).join(',');
      return <span data-testid="lists">{`${usePastYear() ?? 'today'} ${noted}`}</span>;
    }
    tickPantheon(new Date().toISOString());
    render(<ListsYear />);
    const past = new Date().getFullYear() - 1;
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: String(past) })); });
    expect(screen.getByText(`Show places as they were in ${past}?`)).toBeTruthy();
    expect(screen.getByTestId('lists').textContent).toBe(`today ${past} Pantheon`);
    fireEvent.click(screen.getByRole('button', { name: `Show ${past}` }));
    expect(screen.getByTestId('lists').textContent).toBe(`${past} ${past} Pantheon`);
    expect(screen.queryByText(`Show places as they were in ${past}?`)).toBeNull();
  });

  it('keeps the lists on today after "Not now", and asks nothing for a trip saved with no date (#2653)', async () => {
    tickPantheon(new Date().toISOString());
    const past = new Date().getFullYear() - 2;
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: String(past) })); });
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(screen.queryByText(`Show places as they were in ${past}?`)).toBeNull();
    act(() => closeOffer());
    act(() => offerDate(PANTHEON.visitOf.id, [PANTHEON], new QueryClient(), writeOrigin(8, new Date().toISOString())));
    fireEvent.click(screen.getByRole('button', { name: 'Earlier…' }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: "I don't remember" })); });
    expect(screen.queryByText(/Show places as they were/)).toBeNull();
  });

  it('asks again, saying why, when the server refuses the year, and carries it to no other place (#2653)', async () => {
    const why = "Nelson's Pillar was destroyed on 8 March 1966. When were you there?";
    addTrips.mockImplementationOnce(async () => { throw new ApiError(why, 409, why, undefined); });
    tickPantheon(new Date().toISOString());
    const thisYear = new Date().getFullYear();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: String(thisYear - 1) })); });
    expect(screen.getByRole('status').textContent).toBe(why);
    expect(readSession(7)).toEqual(expect.objectContaining({ carried: null }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: String(thisYear - 2) })); });
    expect(screen.getByRole('status').textContent).toBe(`Visited in ${thisYear - 2}. Using ${thisYear - 2} for the next places`);
  });

  it('keeps what a tick made while a refused year was on its way, and takes back only the year (#2653)', async () => {
    const why = "Nelson's Pillar was destroyed on 8 March 1966. When were you there?";
    let refuse: () => void = () => {};
    addTrips.mockImplementationOnce(() => new Promise((_resolve, reject) => {
      refuse = () => reject(new ApiError(why, 409, why, undefined));
    }));
    tickPantheon(new Date().toISOString());
    const thisYear = new Date().getFullYear();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: String(thisYear - 1) })); });
    act(() => offerDate(PANTHEON.visitOf.id, [PANTHEON], new QueryClient(), writeOrigin(7, new Date().toISOString())));
    const ticks = readSession(7).ticks.length;
    await act(async () => refuse());
    expect(readSession(7)).toEqual(expect.objectContaining({ carried: null }));
    expect(readSession(7).ticks).toHaveLength(ticks);
  });

  it('asks again within the years the place stood after the server refuses one (#3042)', async () => {
    const why = "Nelson's Pillar was destroyed on 8 March 1966. When were you there?";
    addTrips.mockImplementationOnce(async () => { throw new ApiError(why, 409, why, undefined); });
    const pillar = { ...PANTHEON, name: "Nelson's Pillar", stood: { spans: [{ from: 1809, until: 1966 }], today: false } };
    act(() => offerDate(pillar.visitOf.id, [pillar], new QueryClient(), writeOrigin(7, new Date().toISOString())));
    render(<VisitDateLine />);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '1966' })); });
    expect(screen.getByRole('status').textContent).toBe(why);
    expect(screen.getByRole('button', { name: '1965' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: String(new Date().getFullYear()) })).toBeNull();
  });

  it('keeps a past session past when "today" is refused, so the next tick is not saved as today (#2653)', async () => {
    const why = "Nelson's Pillar was destroyed on 8 March 1966. When were you there?";
    addTrips.mockImplementationOnce(async () => { throw new ApiError(why, 409, why, undefined); });
    tickPantheon(new Date().toISOString());
    expect(readSession(7).mode).toBe('past');
    const now = new Date();
    fireEvent.click(screen.getByRole('button', { name: 'Earlier…' }));
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Year' }));
    fireEvent.click(screen.getByRole('option', { name: String(now.getFullYear()) }));
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Month' }));
    fireEvent.click(screen.getByRole('option', { name: monthNames()[now.getMonth()] }));
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Day' }));
    fireEvent.click(screen.getByRole('option', { name: String(now.getDate()) }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save' })); });
    expect(screen.getByRole('status').textContent).toBe(why);
    expect(readSession(7)).toEqual(expect.objectContaining({ mode: 'past', follow: null }));
    expect(readSession(7).saidToday).toBeFalsy();
  });

  it('keeps today a guess when a change of it is refused, so the guessed dates are still asked about (#2653)', async () => {
    const why = 'Pantheon was built in AD 125. When were you there?';
    tickPantheon();
    await waitFor(() => expect(readSession(7).guesses.map(g => g.trip)).toEqual([71]));
    changeTrips.mockImplementationOnce(async () => { throw new ApiError(why, 409, why, undefined); });
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Yesterday' })); });
    expect(screen.getByRole('status').textContent).toBe(why);
    expect(readSession(7).guesses.map(g => g.trip)).toEqual([71]);
  });

  it('lets the next tick start its own line after a refused change of a saved trip, never a new trip on the old place (#2653)', async () => {
    const why = 'Pantheon was built in AD 125. When were you there?';
    tickPantheon();
    await waitFor(() => expect(addTrips).toHaveBeenCalled());
    changeTrips.mockImplementationOnce(async () => { throw new ApiError(why, 409, why, undefined); });
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Yesterday' })); });
    expect(screen.getByRole('status').textContent).toBe(why);
    const TREVI = { ...PANTHEON, visitOf: { of: 'place' as const, id: 9002 }, name: 'Trevi Fountain' };
    await act(async () => offerDate(TREVI.visitOf.id, [TREVI], new QueryClient(), writeOrigin(7)));
    await waitFor(() => expect(addTrips).toHaveBeenLastCalledWith([{ ...TREVI.visitOf, venueId: null }], expect.anything()));
  });

  it('holds every control while a visit write is on its way', () => {
    pending = true;
    tickPantheon();
    for (const name of ['Change', 'Close', "Don't ask in this session"]) {
      expect(screen.getByRole('button', { name })).toBeDisabled();
    }
  });

  it("starts the next traveller fresh, not in the last one's past travels", async () => {
    tickPantheon(new Date().toISOString(), 7);
    expect(addTrips).not.toHaveBeenCalled();
    act(() => closeOffer());
    // Another account on the same tab, made long ago: on a trip, today saved.
    act(() => offerDate(PANTHEON.visitOf.id, [PANTHEON], new QueryClient(), writeOrigin(8, '2020-01-01T00:00:00Z')));
    await waitFor(() => expect(addTrips).toHaveBeenCalled());
  });

  it('keeps the session in the tab\'s storage for its owner, places rounded to about a kilometre, and the silence apart (#2536)', async () => {
    // Past travels with a carried year: the session holds the ticks, the mode and the year.
    tickPantheon(new Date().toISOString());
    const thisYear = new Date().getFullYear();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: String(thisYear - 1) })); });
    const stored = JSON.parse(sessionStorage.getItem(OFFER_SESSION_KEY)!) as { owner: number; session: OfferSession };
    expect(stored.owner).toBe(7);
    expect(stored.session.mode).toBe('past');
    expect(stored.session.carried).toMatchObject({ year: thisYear - 1, lat: 41.9, lon: 12.48 });
    expect(stored.session.ticks.map(t => [t.lat, t.lon])).toEqual([[41.9, 12.48]]);

    fireEvent.click(screen.getByRole('button', { name: "Don't ask in this session" }));
    expect(Object.keys(sessionStorage).sort()).toEqual([OFFER_SESSION_KEY, OFFER_SILENCE_KEY].sort());
    expect(Object.keys(JSON.parse(sessionStorage.getItem(OFFER_SILENCE_KEY)!)).sort()).toEqual(['owner', 'until']);
  });

  it('is forgotten with its traveller, the silence in the tab with it', () => {
    tickPantheon();
    fireEvent.click(screen.getByRole('button', { name: "Don't ask in this session" }));
    expect(sessionStorage.getItem(OFFER_SILENCE_KEY)).not.toBeNull();
    act(() => forgetTraveller());
    expect(dateLineAt()).toBeNull();
    expect(sessionStorage.getItem(OFFER_SILENCE_KEY)).toBeNull();
    expect(sessionStorage.getItem(OFFER_SESSION_KEY)).toBeNull();
  });

  it('stores and writes nothing for a tick, or a choice, of an earlier sign-in', async () => {
    // A tick answered after its traveller was forgotten.
    const origin = writeOrigin(7, new Date().toISOString());
    act(() => forgetTraveller());
    act(() => offerDate(PANTHEON.visitOf.id, [PANTHEON], new QueryClient(), origin));
    expect(dateLineAt()).toBeNull();
    expect(sessionStorage).toHaveLength(0);

    // A line still on screen when its traveller was forgotten: a choice on it stores and writes nothing.
    tickPantheon(new Date().toISOString());
    act(() => forgetTraveller());
    const thisYear = new Date().getFullYear();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: String(thisYear - 1) })); });
    fireEvent.click(screen.getByRole('button', { name: "Don't ask in this session" }));
    expect(addTrips).not.toHaveBeenCalled();
    expect(sessionStorage).toHaveLength(0);
  });

  it('offers Liverpool, ticked under No longer listed, the ordinary line and no question of its own (R16)', async () => {
    // As the tick on the section's row answers it: the place, as any place's tick does (`pastLists.db.test.ts`).
    const liverpool = { visitOf: { of: 'place' as const, id: 1043 }, venueId: null, name: 'Liverpool – Maritime Mercantile City', latitude: 53.4058, longitude: -2.9969, stood: null };
    addTrips.mockImplementationOnce(async (_ids: unknown, d: { year: number; month: number; day: number }) =>
      ({ success: true, trips: [{ visitOf: liverpool.visitOf, trip: { id: 72, year: d.year, month: d.month, day: d.day, createdAt: null } }] }));
    await act(async () => offerDate(liverpool.visitOf.id, [liverpool], new QueryClient(), writeOrigin(7)));
    render(<VisitDateLine />);

    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/^Visited today, /));
    expect(screen.queryByRole('group')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    expect(screen.getAllByRole('group').map(group => group.getAttribute('aria-label'))).toEqual(['When were you here?']);
  });

  it('names a work seen and its venue, never "these 2 places" (#2856)', async () => {
    // The Venus de Milo ticked at the Louvre: the tick gave the work its visit and the Louvre its own.
    const venus = { visitOf: { of: 'work' as const, id: 437 }, venueId: 6184, name: 'Venus de Milo', latitude: 48.8606, longitude: 2.3376, stood: null };
    const louvre = { visitOf: { of: 'place' as const, id: 6184 }, venueId: null, name: 'Louvre Museum', latitude: 48.8606, longitude: 2.3376, stood: null };
    addTrips.mockImplementationOnce(async (_ids: unknown, d: { year: number; month: number; day: number }) => ({
      success: true, trips: [venus, louvre].map((t, i) => ({ visitOf: t.visitOf, trip: { id: 80 + i, year: d.year, month: d.month, day: d.day, createdAt: null } })),
    }));
    await act(async () => offerDate('work:437', [venus, louvre], new QueryClient(), writeOrigin(7)));
    render(<VisitDateLine />);
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/^Seen today, /));
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    expect(screen.getByRole('group', { name: 'When did you see Venus de Milo at Louvre Museum?' })).toBeInTheDocument();
  });

  it('still names the work seen once a refused year is answered with one the server takes (#2653)', async () => {
    const venus = { visitOf: { of: 'work' as const, id: 437 }, venueId: 6184, name: 'Venus de Milo', latitude: 48.8606, longitude: 2.3376, stood: null };
    const louvre = { visitOf: { of: 'place' as const, id: 6184 }, venueId: null, name: 'Louvre Museum', latitude: 48.8606, longitude: 2.3376, stood: null };
    const why = 'The Louvre Museum opened on 10 August 1793. When were you there?';
    addTrips
      .mockImplementationOnce(async () => { throw new ApiError(why, 409, why, undefined); })
      .mockImplementationOnce(async (_ids: unknown, d: { year: number; month: number; day: number }) => ({
        success: true, trips: [venus, louvre].map((t, i) => ({ visitOf: t.visitOf, trip: { id: 80 + i, year: d.year, month: d.month, day: d.day, createdAt: null } })),
      }));
    // A new traveller is asked for a year, and the first one is refused.
    await act(async () => offerDate('work:437', [venus, louvre], new QueryClient(), writeOrigin(7, new Date().toISOString())));
    render(<VisitDateLine />);
    const thisYear = new Date().getFullYear();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: String(thisYear - 1) })); });
    expect(screen.getByRole('status').textContent).toBe(why);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: String(thisYear - 2) })); });
    expect(screen.getByRole('status').textContent).toBe(`Seen in ${thisYear - 2}. Using ${thisYear - 2} for the next places`);
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    expect(screen.getByRole('group', { name: 'When did you see Venus de Milo at Louvre Museum?' })).toBeInTheDocument();
  });

  it('names no work seen once the work was unticked before its date was written', async () => {
    // Another tab took the Venus de Milo back: only the Louvre's trip was saved.
    const venus = { visitOf: { of: 'work' as const, id: 437 }, venueId: 6184, name: 'Venus de Milo', latitude: 48.8606, longitude: 2.3376, stood: null };
    const louvre = { visitOf: { of: 'place' as const, id: 6184 }, venueId: null, name: 'Louvre Museum', latitude: 48.8606, longitude: 2.3376, stood: null };
    addTrips.mockImplementationOnce(async (_ids: unknown, d: { year: number; month: number; day: number }) => ({
      success: true, trips: [{ visitOf: louvre.visitOf, trip: { id: 81, year: d.year, month: d.month, day: d.day, createdAt: null } }],
    }));
    await act(async () => offerDate('work:437', [venus, louvre], new QueryClient(), writeOrigin(7)));
    render(<VisitDateLine />);
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/^Visited today, /));
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    expect(screen.getByRole('group', { name: 'When were you here?' })).toBeInTheDocument();
  });

  it('says only what was saved, and closes when nothing was', async () => {
    // Three places marked at once; another tab unticked one before the dates were written.
    const places = [PANTHEON, { ...PANTHEON, visitOf: { of: 'place' as const, id: 9002 }, name: 'Trevi Fountain' }, { ...PANTHEON, visitOf: { of: 'place' as const, id: 9003 }, name: 'Colosseum' }];
    addTrips.mockImplementationOnce(async (_ids: number[], d: { year: number; month: number; day: number }) => ({
      success: true, trips: [savedTrip(71, d.year, d.month, d.day), { visitOf: { of: 'place' as const, id: 9002 }, trip: { id: 72, year: d.year, month: d.month, day: d.day, createdAt: null } }],
    }));
    await act(async () => offerDate(PANTHEON.visitOf.id, places, new QueryClient(), writeOrigin(7)));
    render(<VisitDateLine />);
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/^2 places visited today, /));

    // None saved: the line would name a date nobody has, so it closes.
    addTrips.mockImplementationOnce(async () => ({ success: true, trips: [] }));
    await act(async () => offerDate(PANTHEON.visitOf.id, [PANTHEON], new QueryClient(), writeOrigin(7)));
    await waitFor(() => expect(dateLineAt()).toBeNull());
  });

  it('puts a write\'s answer only on the line it was made for', async () => {
    let answerFirst: (trips: unknown) => void = () => {};
    addTrips.mockImplementationOnce(() => new Promise(resolve => { answerFirst = trips => resolve({ success: true, trips }); }));
    act(() => offerDate(PANTHEON.visitOf.id, [PANTHEON], new QueryClient(), writeOrigin(7)));
    // A second tick of the same row, unticked and ticked again, opens its own line; its write answers at once.
    await act(async () => offerDate(PANTHEON.visitOf.id, [PANTHEON], new QueryClient(), writeOrigin(7)));
    render(<VisitDateLine />);
    await waitFor(() => expect(addTrips).toHaveBeenCalledTimes(2));

    // The first write answers late with a trip of its own: the second line keeps its trip.
    await act(async () => answerFirst([savedTrip(99, 2026, 1, 1)]));
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Yesterday' })); });
    expect(changeTrips).toHaveBeenCalledWith([71], expect.anything());
  });

  it('does not let an earlier write\'s failure close a later line', async () => {
    let failFirst: () => void = () => {};
    addTrips.mockImplementationOnce(() => new Promise((_resolve, reject) => { failFirst = () => reject(new Error('offline')); }));
    act(() => offerDate(PANTHEON.visitOf.id, [PANTHEON], new QueryClient(), writeOrigin(7)));
    await act(async () => offerDate(PANTHEON.visitOf.id, [PANTHEON], new QueryClient(), writeOrigin(7)));
    await act(async () => failFirst());
    expect(dateLineAt()).toBe(PANTHEON.visitOf.id);
  });

  it('drops the offer on screen when its traveller is forgotten', () => {
    let seen: unknown = 'unread';
    function Probe() { seen = useCurrentOffer(); return null; }
    act(() => offerDate(PANTHEON.visitOf.id, [PANTHEON], new QueryClient(), writeOrigin(7)));
    render(<Probe />);
    expect(seen).not.toBeNull();
    act(() => forgetOffer());
    expect(seen).toBeNull();
  });
});

describe('a wrong guess of today, asked about once', () => {
  const PRADO = { visitOf: { of: 'place' as const, id: 9101 }, venueId: null, name: 'Museo del Prado', latitude: 40.4138, longitude: -3.6921, stood: null };
  const THYSSEN = { visitOf: { of: 'place' as const, id: 9102 }, venueId: null, name: 'Museo Thyssen-Bornemisza', latitude: 40.4160, longitude: -3.6949, stood: null };
  const KINKAKUJI = { visitOf: { of: 'place' as const, id: 9103 }, venueId: null, name: 'Kinkaku-ji', latitude: 35.0394, longitude: 135.7292, stood: null };
  const START = new Date(2026, 10, 14, 21, 0).getTime();
  const TODAY = { year: 2026, month: 11, day: 14 };
  const Y2019 = { year: 2019, month: null, day: null };
  const tripOf = (experienceId: number) => experienceId + 1000;
  const dated = (ids: number[], d: unknown) =>
    ({ success: true, trips: ids.map(id => ({ visitOf: { of: 'place' as const, id: id - 1000 }, trip: { id, ...(d as object), createdAt: null } })) });

  beforeEach(() => {
    addTrips.mockImplementation(async (visits: { id: number }[], d: unknown) => dated(visits.map(v => tripOf(v.id)), d));
    moveTrips.mockReset().mockImplementation(async (moves: { id: number; date: unknown }[]) =>
      dated(moves.map(m => m.id), moves[0].date));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    handleTicks(() => {}, () => {}, () => {});
  });

  /** A tick `minutes` after nine in the evening, its today-trip written. */
  async function tickAt(place: Parameters<typeof offerDate>[1][number], minutes: number) {
    vi.spyOn(Date, 'now').mockReturnValue(START + minutes * 60_000);
    await act(async () => offerDate(place.visitOf.id, [place], new QueryClient(), writeOrigin(7)));
  }
  /** The Prado and the Thyssen ticked on the sofa, each saved as today; with `lists`, the lists are told the year the line saved. */
  async function sofa(lists = false) {
    await tickAt(PRADO, 0);
    render(<><VisitDateLine />{lists && <LineYear />}</>);
    await tickAt(THYSSEN, 2);
    await waitFor(() => expect(readSession(7).guesses.map(g => g.trip)).toEqual([tripOf(9101), tripOf(9102)]));
  }
  const status = () => screen.getAllByRole('status').map(el => el.textContent);
  /** "Earlier…", 2019 in the year select, and Save. */
  async function answer2019() {
    fireEvent.click(screen.getByRole('button', { name: 'Earlier…' }));
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Year' }));
    fireEvent.click(screen.getByRole('option', { name: '2019' }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save' })); });
  }

  it('asks about the two Madrid places when Kinkaku-ji is ticked, moves both with one answer, and puts both back', async () => {
    await sofa();
    await tickAt(KINKAKUJI, 12);
    expect(status()).toEqual(['Museo del Prado and Museo Thyssen-Bornemisza were saved as today. When were you there?']);
    expect(screen.queryByRole('button', { name: 'Change' })).toBeNull();

    await answer2019();
    expect(moveTrips).toHaveBeenCalledWith([
      { id: tripOf(9101), date: Y2019, from: TODAY }, { id: tripOf(9102), date: Y2019, from: TODAY },
    ]);
    await waitFor(() => expect(status()).toEqual([
      'Moved to 2019: Museo del Prado and Museo Thyssen-Bornemisza', 'When were you here?',
    ]));
    // Kinkaku-ji's own question, 10,000 km from Madrid, offers 2019 first.
    expect(screen.getByRole('button', { name: '2019, like Museo del Prado' })).toBeTruthy();

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Undo' })); });
    expect(moveTrips).toHaveBeenLastCalledWith([
      { id: tripOf(9101), date: TODAY, from: Y2019 }, { id: tripOf(9102), date: TODAY, from: Y2019 },
    ]);
    await waitFor(() => expect(status()).toEqual(['When were you here?']));
    expect(screen.queryByRole('button', { name: '2019, like Museo del Prado' })).toBeNull();
  });

  it('keeps the question about the guesses when a place that never stood with the asked one is ticked (#3042)', async () => {
    const OPERA = {
      visitOf: { of: 'place' as const, id: 9104 }, venueId: null, name: 'Sydney Opera House', latitude: -33.8568, longitude: 151.2153,
      stood: { spans: [{ from: 1973, until: null }], today: true },
    };
    const PILLAR = {
      visitOf: { of: 'place' as const, id: 9105 }, venueId: null, name: "Nelson's Pillar", latitude: 53.3498, longitude: -6.2603,
      stood: { spans: [{ from: 1809, until: 1966 }], today: false },
    };
    await sofa();
    await tickAt(OPERA, 12);
    const asked = 'Museo del Prado and Museo Thyssen-Bornemisza were saved as today. When were you there?';
    expect(status()[0]).toBe(asked);
    await tickAt(PILLAR, 13);
    expect(status()[0]).toBe(asked);
  });

  it('tells the lists the year the guesses moved to while the tick\'s own date is still asked, and none once undone (#2653)', async () => {
    function LineYear() {
      const given = useGivenYears().map(g => [g.year, g.label].join(' ')).join(',');
      return <span data-testid="line">{`${useLineYear() ?? 'none'}; ${given}`}</span>;
    }
    await sofa(true);
    render(<LineYear />);
    await tickAt(KINKAKUJI, 12);
    await answer2019();
    await waitFor(() => expect(screen.getByTestId('line').textContent).toBe('2019; 2019 Museo del Prado'));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Undo' })); });
    await waitFor(() => expect(screen.getByTestId('line').textContent).toBe('none; 2019 Museo del Prado'));
  });

  it('asks about the guesses again, saying why, when the server refuses the year for one of them (#2653)', async () => {
    const why = 'Museo del Prado was built in 2020. When were you there?';
    await sofa();
    await tickAt(KINKAKUJI, 12);
    moveTrips.mockImplementationOnce(async () => { throw new ApiError(why, 409, why, undefined); });
    await answer2019();
    expect(status()).toEqual([why]);
    expect(screen.getByRole('button', { name: 'Earlier…' })).toBeTruthy();
  });

  it('keeps today on "Today is right", asks the tick\'s own question, and never asks about today again', async () => {
    await sofa();
    await tickAt(KINKAKUJI, 12);
    fireEvent.click(screen.getByRole('button', { name: 'Today is right' }));
    expect(status()).toEqual(['When were you here?']);
    expect(moveTrips).not.toHaveBeenCalled();
    expect(readSession(7)).toMatchObject({ askedAboutToday: true, guesses: [] });
  });

  it('names the date a guess from before midnight holds, and offers "That\'s right" for it', async () => {
    // The Prado at 23:50 is saved as 14 Nov; Kinkaku-ji is ticked at 00:05, on 15 Nov.
    await tickAt(PRADO, 170);
    render(<VisitDateLine />);
    await waitFor(() => expect(readSession(7).guesses.map(g => g.date)).toEqual([TODAY]));
    await tickAt(KINKAKUJI, 185);
    expect(status()).toEqual([`Museo del Prado was saved as ${formatApproximateDate(TODAY)}. When were you there?`]);
    expect(screen.queryByRole('button', { name: 'Today is right' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: "That's right" }));
    expect(status()).toEqual(['When were you here?']);
    expect(moveTrips).not.toHaveBeenCalled();
  });

  it('says only what moved: a place dated in another tab meanwhile is left out', async () => {
    await sofa();
    await tickAt(KINKAKUJI, 12);
    moveTrips.mockImplementationOnce(async () => dated([tripOf(9101)], Y2019));
    await answer2019();
    await waitFor(() => expect(status()[0]).toBe('Moved to 2019: Museo del Prado'));
  });

  it('never asks about a date the traveller chose on the line', async () => {
    await tickAt(PRADO, 0);
    render(<VisitDateLine />);
    await waitFor(() => expect(readSession(7).guesses).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Yesterday' })); });
    expect(readSession(7).guesses).toEqual([]);
    await tickAt(KINKAKUJI, 12);
    expect(status()).toEqual(['When were you here?']);
  });

  it('asks nothing when who is signed in changed between the guesses and the signal', async () => {
    // Wired as the shell wires the chunk: forgetting the traveller forgets the session.
    handleTicks(() => {}, forgetOffer, () => {});
    await sofa();
    act(() => forgetTraveller());
    await tickAt(KINKAKUJI, 12);
    render(<VisitDateLine />);
    expect(screen.queryByText(/saved as today/)).toBeNull();
    // Kinkaku-ji opens the new session, on a trip: its own today is the only guess held.
    await waitFor(() => expect(readSession(7).guesses.map(g => g.trip)).toEqual([tripOf(9103)]));
  });

  it('writes nothing for an answer given after who is signed in changed', async () => {
    await sofa();
    await tickAt(KINKAKUJI, 12);
    // An answer on the line after the change: nothing goes out.
    act(() => forgetTraveller());
    await answer2019();
    expect(moveTrips).not.toHaveBeenCalled();
  });

  it('keeps nothing of a move whose answer arrives after who is signed in changed', async () => {
    await sofa();
    await tickAt(KINKAKUJI, 12);
    let answerMove: () => void = () => {};
    moveTrips.mockImplementationOnce(() => new Promise(resolve => { answerMove = () => resolve(dated([tripOf(9101)], Y2019)); }));
    await answer2019();
    act(() => forgetTraveller());
    await act(async () => answerMove());
    expect(screen.queryByText(/Moved to/)).toBeNull();
    expect(readSession(7).carried).toBeNull();
  });

  it('drops the guesses on places an untick removed', async () => {
    await sofa();
    forgetGuessesOn([`place:${THYSSEN.visitOf.id}`]);
    await tickAt(KINKAKUJI, 12);
    expect(status()).toEqual(['Museo del Prado was saved as today. When were you there?']);
  });
});

