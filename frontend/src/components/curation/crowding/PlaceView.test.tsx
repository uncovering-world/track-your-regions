/**
 * A place's circle as one table (#2486): the open place marked at its own
 * rank, and opening a neighbour that keeps the table where it is, scrolling to
 * the newly marked row only where it is out of view, by the list's own box alone (#2614).
 */

import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { CrowdingPlaceView } from '../../../api/crowding';
import { figureColumns } from './FigureTable';
import { PlaceView } from './PlaceView';
import { ROW_BOX } from './rowInView';
import { ALEXANDERPLATZ, berlinCircle, berlinGroup, GENDARMENMARKT, POTSDAMER_PLATZ } from './crowdingFixtures';

const rule = {
  kindId: berlinGroup.kind.id, kindName: berlinGroup.kind.name, type: berlinGroup.group.type,
  limit: berlinGroup.kind.limit, radiusKm: berlinGroup.kind.radiusKm,
};
const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

/** The scrolls the list's box takes, each the distance it moved, from the first render on. */
let scrolls: number[] = [];

/** Records a scroll of the box in `scrolls`: jsdom keeps every scrollTop at 0. */
function watchScrolls(box: HTMLDivElement | null) {
  if (!box) return;
  Object.defineProperty(box, 'scrollTop', {
    configurable: true, get: () => 0, set: (top: number) => { scrolls.push(top); },
  });
}

/** The circle in the list's own box, scrolling as it does from a tablet's width. */
function placeView(view: CrowdingPlaceView, found: number | null = null) {
  return (
    <QueryClientProvider client={client}>
      <div data-testid="list-box" ref={watchScrolls} {...ROW_BOX} style={{ overflowY: 'auto' }}>
        <PlaceView view={view} places={berlinGroup.places} rule={rule} staging={new Map()} columns={figureColumns(berlinGroup.kind)}
          hovered={null} found={found} onHover={vi.fn()} onOpen={vi.fn()} onAnswer={vi.fn()} />
      </div>
    </QueryClientProvider>
  );
}

/** The table's rows below its headings, by the name that heads each. */
function rowNames() {
  const table = within(screen.getByRole('table', { name: 'Its figures and the places around it' }));
  // A row's name is its first button, or its text where it is the open place's own.
  return table.getAllByRole('rowheader').map(header => header.querySelector('button, p')?.textContent);
}

/**
 * Lays the rows out at `top`–`bottom` on the screen, and the list's box over the whole screen: jsdom lays
 * nothing out.
 */
function rowsAt(top: number, bottom: number) {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    let [from, to] = [0, 0];
    if (this.getAttribute('data-testid') === 'list-box') [from, to] = [0, window.innerHeight];
    else if (this.getAttribute('role') === 'row') [from, to] = [top, bottom];
    return { top: from, bottom: to, left: 0, right: 0, width: 0, height: to - from, x: 0, y: from, toJSON: () => ({}) };
  });
}

const scrollIntoView = vi.fn();

beforeEach(() => {
  // jsdom lays nothing out and has no scrollIntoView, which would scroll the page with the list.
  scrollIntoView.mockReset();
  scrolls = [];
  Element.prototype.scrollIntoView = scrollIntoView;
});

afterEach(() => {
  vi.restoreAllMocks();
  delete (Element.prototype as Partial<Element>).scrollIntoView;
  expect(scrollIntoView).not.toHaveBeenCalled();
});

describe("a place's circle as one table (#2486)", () => {
  it('marks Gendarmenmarkt at its own rank, third, and opens no circle from its own name', () => {
    render(placeView(berlinCircle(GENDARMENMARKT)));

    expect(rowNames().slice(0, 4)).toEqual(['Alexanderplatz', 'Potsdamer Platz', 'Gendarmenmarkt', 'Pariser Platz']);
    const own = screen.getByRole('row', { name: 'Gendarmenmarkt, this place' });
    expect(own.firstChild).toHaveTextContent('3');
    expect(within(own).getByText('this place')).toBeInTheDocument();
    // Its one button is the guide's yes, which opens the articles behind it (#2520), never its circle.
    expect(within(own).queryAllByRole('button').map(button => button.textContent)).toEqual(['yes']);
    expect(screen.getByRole('button', { name: 'Alexanderplatz' })).toBeInTheDocument();
  });

  it('moves only the mark when Alexanderplatz opens after Gendarmenmarkt, and scrolls to nothing in view', () => {
    const { rerender } = render(placeView(berlinCircle(GENDARMENMARKT)));
    // Every row mid-screen, clear of the sticky headings above and the Apply bar below.
    rowsAt(300, 340);
    const before = rowNames();

    rerender(placeView(berlinCircle(ALEXANDERPLATZ)));
    expect(rowNames()).toEqual(before);
    expect(screen.getByRole('row', { name: 'Alexanderplatz, this place' })).toBeInTheDocument();
    expect(screen.queryByRole('row', { name: 'Gendarmenmarkt, this place' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Gendarmenmarkt' })).toBeInTheDocument();
    expect(scrolls).toEqual([]);
  });

  it('scrolls the list to the newly marked row, to its nearest edge, only where it is out of view', () => {
    const { rerender } = render(placeView(berlinCircle(GENDARMENMARKT)));
    // Every row below the screen's bottom: the card above it grew when the next place opened.
    rowsAt(2000, 2040);

    rerender(placeView(berlinCircle(POTSDAMER_PLATZ)));
    expect(screen.getByRole('row', { name: 'Potsdamer Platz, this place' })).toBeInTheDocument();
    // Down by what lies below the screen's bottom, so the row stands at it.
    expect(scrolls).toHaveLength(1);
    expect(scrolls[0]).toBeGreaterThan(2040 - window.innerHeight - 1);
  });

  it("marks the row of the dot the pointer rests on and brings it into view, never the own row (#2576)", () => {
    const { rerender } = render(placeView(berlinCircle(GENDARMENMARKT)));
    rowsAt(2000, 2040);

    rerender(placeView(berlinCircle(GENDARMENMARKT), POTSDAMER_PLATZ));
    const potsdamer = screen.getByRole('button', { name: 'Potsdamer Platz' }).closest('[role="row"]');
    expect(potsdamer).toHaveAttribute('data-found', 'true');
    expect(scrolls).toHaveLength(1);

    // The open place's own row is the card's: its dot finds nothing more.
    rerender(placeView(berlinCircle(GENDARMENMARKT), GENDARMENMARKT));
    expect(screen.getByRole('row', { name: 'Gendarmenmarkt, this place' })).not.toHaveAttribute('data-found');
    expect(scrolls).toHaveLength(1);
  });

  it('scrolls nothing when the circle first opens, or reads its own place again', () => {
    rowsAt(2000, 2040);
    const { rerender } = render(placeView(berlinCircle(GENDARMENMARKT)));
    expect(scrolls).toEqual([]);
    rerender(placeView(berlinCircle(GENDARMENMARKT)));
    expect(scrolls).toEqual([]);
  });
});
