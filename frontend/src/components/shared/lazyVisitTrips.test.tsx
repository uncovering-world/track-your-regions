/**
 * The trips chunk's loader (#2120): nothing is drawn, and nothing fetched,
 * until there is an untick to undo or a tick to date; then the chunk draws
 * the line, for the traveller whose write it was, the Undo under the region
 * the list showed and the date line under the one row it belongs to. An
 * untick's places reach the chunk's offer, which drops its guesses on them.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LazyVisitDateLine, LazyVisitRemovedLine } from './lazyVisitTrips';
import { forgetPastYear, useLineYear } from './pastYear';
import type { CurrentOffer } from './trips/offerRuntime';
import {
  clearRemovedVisits, forgetTraveller, handleTicks, noteRemovedVisits, noteTicked, removedVisitsOf, showDateLine, writeOrigin,
} from './visitRemovals';

const forgetGuessesOn = vi.hoisted(() => vi.fn());
vi.mock('./trips/visitTrips', () => ({
  default: (props: { part: string }) => <p>{`chunk: ${props.part}`}</p>,
  forgetGuessesOn,
  forgetOffer: () => {},
}));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ isAuthenticated: true, user: { id: 7 } }) }));

afterEach(() => act(() => { clearRemovedVisits(); showDateLine(null); forgetPastYear(); }));

const client = new QueryClient();
/** The offer a date line shows under the row `at` for `owner`, with what it saved. */
const lineAt = (at: number, owner: number, line: unknown = { kind: 'ask' }) =>
  ({ at, owner, line, guesses: null, where: { label: 'Pantheon' } }) as unknown as CurrentOffer;
const withTrips = {
  visitOf: { of: 'place' as const, id: 9461 }, markedAt: null, notes: null, rating: null,
  trips: [{ year: 2015, month: null, day: null, venueId: null }],
};

describe('the Undo line through its lazy chunk', () => {
  it('draws nothing while no untick removed a trip, and nothing for one that removed none', () => {
    const { container } = render(<LazyVisitRemovedLine scope={6737} />);
    act(() => noteRemovedVisits([{ ...withTrips, trips: [] }], client, writeOrigin(7)));
    expect(container.textContent).toBe('');
  });

  it('draws the chunk once an untick removed a trip', async () => {
    render(<LazyVisitRemovedLine scope={6737} />);
    act(() => noteRemovedVisits([withTrips], client, writeOrigin(7)));
    expect(await screen.findByText('chunk: removed')).toBeTruthy();
  });

  it('hands the places an untick removed to the offer, which asks about no date guessed on them', async () => {
    render(<LazyVisitRemovedLine scope={6737} />);
    act(() => noteRemovedVisits([withTrips], client, writeOrigin(7)));
    await screen.findByText('chunk: removed');
    expect(forgetGuessesOn).toHaveBeenLastCalledWith(['place:9461']);

    // An untick of an earlier sign-in hands over nothing.
    forgetGuessesOn.mockClear();
    const earlier = writeOrigin(7);
    act(() => forgetTraveller());
    act(() => noteRemovedVisits([withTrips], client, earlier));
    expect(forgetGuessesOn).not.toHaveBeenCalled();
  });

  it("draws nothing of another traveller's untick", () => {
    const { container } = render(<LazyVisitRemovedLine scope={6737} />);
    act(() => noteRemovedVisits([withTrips], client, writeOrigin(8)));
    expect(container.textContent).toBe('');
  });

  it('drops the removal when the list shows another region before the chunk has arrived', () => {
    const { rerender } = render(<LazyVisitRemovedLine scope={6737} />);
    act(() => noteRemovedVisits([withTrips], client, writeOrigin(7)));
    rerender(<LazyVisitRemovedLine scope={6738} />);
    expect(removedVisitsOf(7)).toBeNull();
  });
});

describe('the date line through its lazy chunk', () => {
  it("draws the chunk under the row the tick was made on, a place's or a point's, and nowhere else", async () => {
    render(<><LazyVisitDateLine at={9461} /><LazyVisitDateLine at={9462} /><LazyVisitDateLine at={-8192} /></>);
    expect(screen.queryByText('chunk: offer')).toBeNull();
    act(() => showDateLine(lineAt(9461, 7)));
    expect(await screen.findAllByText('chunk: offer')).toHaveLength(1);
    act(() => showDateLine(lineAt(-8192, 7)));
    expect(await screen.findAllByText('chunk: offer')).toHaveLength(1);
    act(() => noteRemovedVisits([], client, writeOrigin(7)));
    expect(screen.queryByText('chunk: offer')).toBeNull();
  });

  it('tells the lists the year the line saved, once the chunk is there (#2653)', async () => {
    function ListsYear() { return <span data-testid="line">{useLineYear() ?? 'none'}</span>; }
    render(
      <QueryClientProvider client={client}><LazyVisitDateLine at={9461} /><ListsYear /></QueryClientProvider>,
    );
    expect(screen.getByTestId('line').textContent).toBe('none');
    act(() => showDateLine(lineAt(9461, 7, { kind: 'saved', date: { year: 2015, month: null, day: null } })));
    expect(await screen.findByText('2015')).toBeTruthy();
  });

  it('forgets the year the line saved once the line closes, so the next line offers none (#2653)', async () => {
    function ListsYear() { return <span data-testid="line">{useLineYear() ?? 'none'}</span>; }
    render(
      <QueryClientProvider client={client}><LazyVisitDateLine at={9461} /><ListsYear /></QueryClientProvider>,
    );
    act(() => showDateLine(lineAt(9461, 7, { kind: 'saved', date: { year: 2015, month: null, day: null } })));
    expect(await screen.findByText('Show places as they were in 2015?')).toBeTruthy();
    act(() => showDateLine(null));
    expect(screen.getByTestId('line').textContent).toBe('none');
    act(() => showDateLine(lineAt(9461, 7)));
    expect(await screen.findByText('chunk: offer')).toBeTruthy();
    expect(screen.queryByText(/Show places as they were/)).toBeNull();
  });

  it("keeps the year while the line stands under another copy of the row, a place's echo in a second kind (#2653)", async () => {
    function Rows({ echo }: { echo: boolean }) {
      return (
        <QueryClientProvider client={client}>
          <LazyVisitDateLine at={9461} />{echo && <LazyVisitDateLine at={9461} />}
        </QueryClientProvider>
      );
    }
    const { rerender } = render(<Rows echo />);
    act(() => showDateLine(lineAt(9461, 7, { kind: 'saved', date: { year: 2015, month: null, day: null } })));
    expect(await screen.findAllByText('Show places as they were in 2015?')).toHaveLength(2);
    rerender(<Rows echo={false} />);
    expect(screen.getAllByText('Show places as they were in 2015?')).toHaveLength(1);
  });

  it("draws nothing of another traveller's tick", () => {
    const { container } = render(<LazyVisitDateLine at={9461} />);
    act(() => showDateLine(lineAt(9461, 8)));
    expect(container.textContent).toBe('');
  });
});

describe("a tick's answer", () => {
  it('opens nothing when it arrives after the traveller who ticked was forgotten', () => {
    const opened = vi.fn();
    handleTicks(opened, () => {}, () => {});
    const place = { visitOf: { of: 'place' as const, id: 9461 }, venueId: null, name: 'Uffizi', latitude: 43.77, longitude: 11.26, stood: null };
    const origin = writeOrigin(7);
    noteTicked(9461, [place], client, origin);
    expect(opened).toHaveBeenCalledTimes(1);
    act(() => forgetTraveller());
    noteTicked(9461, [place], client, origin);
    expect(opened).toHaveBeenCalledTimes(1);
  });
});
