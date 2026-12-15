/**
 * A card's "Not sure" as the page wires it (#2673, #2477): in the list it opens the list's next
 * row, and on the map the nearest open question the curator has not passed over in this visit,
 * never the list's next row across the world and never back to a place just passed over. What
 * the walk's own rule is, is `queueMap/queueMapData.test.ts`'s; which card offers "Not sure",
 * and its own walk through one place's several questions, the cards' own tests'.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { useQueryClient } from '@tanstack/react-query';
import type { ComponentProps } from 'react';

vi.mock('../../utils/queryInvalidation', () => ({ invalidateExperiences: vi.fn() }));

const { mockedFetch, mockedFetchMap } = vi.hoisted(() => ({ mockedFetch: vi.fn(), mockedFetchMap: vi.fn() }));

vi.mock('../../api/crowding', () => ({ fetchShadowedArrivals: vi.fn(async () => ({ groups: [] })) }));
vi.mock('../../api/reviewQueue', () => ({
  fetchReviewQueue: async (params: unknown) => shaped(await mockedFetch(params)),
  fetchReviewQueueMap: mockedFetchMap,
  setRunAside: vi.fn(),
  bringRunBack: vi.fn(),
}));
vi.mock('../../api/curation', () => ({}));
vi.mock('../../api/experiences', () => ({ fetchExperience: vi.fn() }));
vi.mock('./queueMap/LazyReviewQueueMap', () => ({
  LazyReviewQueueMap: ({ step }: ComponentProps<typeof import('./queueMap/ReviewQueueMap').ReviewQueueMap>) => (
    <div data-testid="the-map">{step && <p>{`walked to ${step.row}`}</p>}</div>
  ),
}));
// The card, as the page hands it the row and its "Not sure": a press of either answer button
// is what the page sees of a card, a "Not sure" or an answer that re-reads the queue.
vi.mock('./ReviewBench', async (original) => ({
  ...await original<typeof import('./ReviewBench')>(),
  ReviewBench: ({ row, onSkip }: ComponentProps<typeof import('./ReviewBench').ReviewBench>) => {
    const client = useQueryClient();
    return (
      <div>
        <h2>{`card ${row?.key ?? 'none'}`}</h2>
        {onSkip && <button type="button" onClick={onSkip}>Not sure</button>}
        <button type="button" onClick={() => client.invalidateQueries()}>answer</button>
      </div>
    );
  },
}));

import {
  shaped, renderQueue, at, navType, MISSING,
} from './reviewQueueFixtures';

/**
 * Four places gone from their source, listed 77, 78, 79, 80, and where they stand in Rome:
 * 77 at the Pantheon, 80 on the square behind it, 79 across the city at Santa Prassede, 78
 * at the Vatican. From 77 the list's next row is 78, and the map's nearest is 80.
 */
const site = (id: number) => ({ ...MISSING, id, name: `Site ${id}` });
const point = (placeId: number, lon: number, lat: number) => ({
  placeId, lon, lat, questions: [{ kind: 'missing', subs: [] }],
});
const ROME = {
  places: [
    point(77, 12.47685, 41.89861), point(78, 12.45332, 41.90219),
    point(79, 12.49845, 41.89622), point(80, 12.47778, 41.89778),
  ],
  unplaced: 0,
};

beforeEach(() => {
  mockedFetch.mockReset().mockResolvedValue({ missing: [site(77), site(78), site(79), site(80)], limit: 25 });
  mockedFetchMap.mockReset().mockResolvedValue(ROME);
});

async function notSureOn(row: string) {
  await screen.findByRole('heading', { name: `card ${row}` });
  fireEvent.click(screen.getByRole('button', { name: 'Not sure' }));
}

describe('a card’s "Not sure"', () => {
  it('opens the nearest open question on the map, not the list’s next row, as a push', async () => {
    renderQueue('/review?row=missing:77&view=map');
    await waitFor(() => expect(mockedFetchMap).toHaveBeenCalled());

    await notSureOn('missing:77');

    // Site 80 stands about 115 m away, while the list's next row, 78, is at the Vatican.
    await waitFor(() => expect(at()).toBe('/review?row=missing:80&view=map'));
    expect(navType()).toBe('PUSH');
    expect(screen.getByText('walked to missing:80')).toBeInTheDocument();
  });

  it('never opens a question passed over again, and goes the list’s way once the map has none left', async () => {
    renderQueue('/review?row=missing:77&view=map');
    await waitFor(() => expect(mockedFetchMap).toHaveBeenCalled());

    await notSureOn('missing:77');
    await waitFor(() => expect(at()).toBe('/review?row=missing:80&view=map'));
    // 77 is the nearest to 80, but it was passed over: Santa Prassede is next.
    await notSureOn('missing:80');
    await waitFor(() => expect(at()).toBe('/review?row=missing:79&view=map'));
    await notSureOn('missing:79');
    await waitFor(() => expect(at()).toBe('/review?row=missing:78&view=map'));
    expect(screen.getByText('walked to missing:78')).toBeInTheDocument();

    // Every question the map holds has been passed over: the list's next row after 78 opens,
    // a second round in the order the curator sorted by, with no line about a walk.
    await notSureOn('missing:78');
    await waitFor(() => expect(at()).toBe('/review?row=missing:79&view=map'));
    expect(screen.queryByText(/walked to/)).toBeNull();
  });

  it('leaves a question passed over for after the others on the walk after an answer', async () => {
    renderQueue('/review?row=missing:77&view=map');
    await waitFor(() => expect(mockedFetchMap).toHaveBeenCalled());
    await notSureOn('missing:77');
    await waitFor(() => expect(at()).toBe('/review?row=missing:80&view=map'));

    // 80 answered: the list no longer holds it, and the map's read has not caught up.
    mockedFetch.mockResolvedValue({ missing: [site(77), site(78), site(79)], limit: 25 });
    fireEvent.click(screen.getByRole('button', { name: 'answer' }));

    // 77 is the nearest to 80, but it was passed over: the walk goes to Santa Prassede.
    await waitFor(() => expect(at()).toBe('/review?row=missing:79&view=map'));
    expect(navType()).toBe('REPLACE');
  });

  it('brings a question passed over back once the others are answered', async () => {
    mockedFetch.mockResolvedValue({ missing: [site(77), site(80)], limit: 25 });
    mockedFetchMap.mockResolvedValue({ places: [ROME.places[0], ROME.places[3]], unplaced: 0 });
    renderQueue('/review?row=missing:77&view=map');
    await waitFor(() => expect(mockedFetchMap).toHaveBeenCalled());
    await notSureOn('missing:77');
    await waitFor(() => expect(at()).toBe('/review?row=missing:80&view=map'));

    mockedFetch.mockResolvedValue({ missing: [site(77)], limit: 25 });
    fireEvent.click(screen.getByRole('button', { name: 'answer' }));

    await waitFor(() => expect(at()).toBe('/review?row=missing:77&view=map'));
  });

  it('keeps the list’s order in the list, and reads no map', async () => {
    renderQueue('/review?row=missing:77');

    await notSureOn('missing:77');
    await waitFor(() => expect(at()).toBe('/review?row=missing:78'));
    await notSureOn('missing:78');
    await waitFor(() => expect(at()).toBe('/review?row=missing:79'));
    expect(navType()).toBe('PUSH');
    expect(mockedFetchMap).not.toHaveBeenCalled();
  });
});
