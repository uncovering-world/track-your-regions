/**
 * Tests for the way into a museum's works.
 *
 * The grid inside was made keyboard-operable one round before this, and it made
 * no difference: the section is shut by default for anything past
 * `CONTENTS_COLLAPSE_THRESHOLD` — which is most museums, the Louvre included —
 * and the only thing that opened it was a `<div onClick>`. `Collapse` hides its
 * contents outright while shut, so the tiles were not tab stops either. A
 * capability nobody can reach is not a capability, and the vision doc had
 * already been written as though it were.
 */

import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { ExperienceTreasure } from '../../api/experiences';
import { HoverProvider } from '../../hooks/useHoverContext';
import { ContentsSection } from './ContentsSection';
import { LocationsSection } from './LocationsSection';

// The places list is virtualised, and happy-dom has no layout — so without a
// height the virtualiser mounts no rows and any assertion about them passes
// against an empty list. Same shim `discoverListWindow.test.tsx` uses, and for
// the same reason.
const realOffsetHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get() { return 600; },
  });
});
afterAll(() => {
  if (realOffsetHeight) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', realOffsetHeight);
});

function works(n: number): ExperienceTreasure[] {
  return Array.from({ length: n }, (_, i) => ({
    id: i + 1,
    kind_ids: [2],
    external_id: `Q${i + 1}`,
    name: `Work ${i + 1}`,
    treasure_type: 'painting',
    artists: [], attributed_artists: [],
    artists_curated: false,
    made: null,
    image_url: null,
    sitelinks_count: 0,
    is_iconic: false,
    curated_fields: [],
    venue_count: 1,
    venues: null,
    image_credit: null,
    found_at: null,
    found_at_site: null, from_site: null, wikipedia_url: null, tickable: true,
  }));
}

/** Past `CONTENTS_COLLAPSE_THRESHOLD` (15), so the section starts shut — the Louvre's case. */
function renderSection(count = 20, kindId?: number) {
  return render(
    <ContentsSection
      experienceId={1}
      contents={works(count)}
      totalCount={count}
      isAuthenticated
      viewedIds={new Set<number>()}
      onMarkViewed={vi.fn()}
      onUnmarkViewed={vi.fn()}
      kindId={kindId}
    />,
  );
}

describe('the way into a museum\'s works', () => {
  it('is a control the keyboard can reach, and says whether it is open', () => {
    renderSection();

    const header = screen.getByRole('button', { name: /Notable works/ });
    expect(header).toHaveAttribute('tabindex', '0');
    expect(header).toHaveAttribute('aria-expanded', 'false');
  });

  it('opens on Enter, which is the only way in without a pointer', () => {
    renderSection();
    const header = screen.getByRole('button', { name: /Notable works/ });

    fireEvent.keyDown(header, { key: 'Enter' });

    expect(header).toHaveAttribute('aria-expanded', 'true');
  });

  it('leaves a short holding open, since there is nothing to fold away', () => {
    renderSection(3);

    expect(screen.getByRole('button', { name: /Notable works/ }))
      .toHaveAttribute('aria-expanded', 'true');
  });
});

/**
 * The same disclosure over the list of a serial site's places — and the sharper
 * of the two, since each row inside carries a visit checkbox. Locked shut to a
 * keyboard, a signed-in reader could not tick off a place they had stood in on
 * any site holding more than fifteen, which is every site whose list is worth
 * opening.
 */
describe('the way into a serial site\'s places', () => {
  function renderLocations(
    count = 20,
    visited = new Set<number>(),
    onCorrect?: (location: { id: number }) => void,
    /** The one place whose pin a curator has already moved, if any. */
    claimOn?: number,
  ) {
    return render(
      <HoverProvider>
      <LocationsSection
        experienceId={1}
        objectName="Object"
        locations={Array.from({ length: count }, (_, i) => ({
          id: i + 1, name: `Place ${i + 1}`, latitude: 0, longitude: 0,
          ordinal: i,
          // The real field names, and no cast: `visited` was neither, so every row
          // arrived with `isVisited === undefined` and the label test below passed
          // on falsiness alone — its "already visited" half was unreachable. `as
          // never` also made the array assignable to anything, so a rename on the
          // interface would have gone through this file in silence.
          isVisited: visited.has(i + 1),
          markedAt: null,
          notes: null,
          curatedFields: claimOn === i + 1 ? ['location'] : undefined,
        }))}
        totalCount={count}
        visitCount={null}
        isAuthenticated
        onMarkLocation={vi.fn()}
        onUnmarkLocation={vi.fn()}
        onMarkAll={vi.fn()}
        onUnmarkAll={vi.fn()}
        onCorrect={onCorrect}
      />
      </HoverProvider>,
    );
  }

  it('is a control the keyboard can reach, and says whether it is open', () => {
    renderLocations();

    const header = screen.getByRole('button', { name: /Locations/ });
    expect(header).toHaveAttribute('tabindex', '0');
    expect(header).toHaveAttribute('aria-expanded', 'false');
  });

  it('opens on Enter, which is what puts the visit checkboxes in reach', () => {
    renderLocations();
    const header = screen.getByRole('button', { name: /Locations/ });

    fireEvent.keyDown(header, { key: 'Enter' });

    expect(header).toHaveAttribute('aria-expanded', 'true');
  });

  it('names each tick box, so a reader hears the place rather than "checkbox"', () => {
    renderLocations(3);

    // Unlabelled, thirty of these are announced identically and a reader has no
    // way to tell which place they are about to record.
    expect(screen.getByRole('checkbox', { name: /Place 1 — mark as visited/ }))
      .toBeInTheDocument();
  });

  it('names the other outcome once a place is recorded', () => {
    renderLocations(3, new Set([2]));

    expect(screen.getByRole('checkbox', { name: /Place 2 — mark as not visited/ }))
      .toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Place 1 — mark as visited/ }))
      .toBeInTheDocument();
  });

  it('offers a curator the correction on each row, named for the place', () => {
    // A place is corrected wherever a curator is looking at one (#583). Named,
    // for the reason the tick box is: thirty bare pencils are one pencil by ear.
    const onCorrect = vi.fn();
    renderLocations(3, new Set(), onCorrect);

    fireEvent.click(screen.getByRole('button', { name: 'Fix Place 2' }));

    expect(onCorrect).toHaveBeenCalledWith(expect.objectContaining({ id: 2, name: 'Place 2' }));
  });

  it('offers no correction to a reader', () => {
    renderLocations(3);

    expect(screen.queryByRole('button', { name: /^Fix / })).toBeNull();
  });

  it('says beside the name when a curator has moved the pin', () => {
    // The claim rides on the public read and is joined onto the row; without the
    // word, a pin somebody put there reads as the source's.
    renderLocations(3, new Set(), undefined, 2);

    expect(screen.getByText('pin corrected')).toBeInTheDocument();
  });
});

/**
 * What this section calls what a museum holds, and that it is the same word Map
 * mode uses.
 *
 * A reader who opened the British Museum in Map mode saw "Notable finds" and
 * then, opening it here, "Notable Works": one museum described two ways by two
 * copies of one rule (#885). Both surfaces now read `holdingsNoun`.
 */
describe('what Discover calls a museum\'s holdings', () => {
  const ARCHAEOLOGY = 5;
  const ART_MUSEUMS = 2;

  it('calls an archaeology museum\'s holdings finds', () => {
    renderSection(20, ARCHAEOLOGY);

    expect(screen.getByRole('button', { name: /Notable finds \(20\)/ })).toBeInTheDocument();
  });

  it('uses the same noun in the filter box and the show-all control', () => {
    // Past `CONTENTS_INITIAL_SHOW`, so the show-all control is drawn: a heading
    // that says finds over a box that says works is the drift again, one line down.
    renderSection(21, ARCHAEOLOGY);
    fireEvent.keyDown(screen.getByRole('button', { name: /Notable finds \(21\)/ }), { key: 'Enter' });

    expect(screen.getByPlaceholderText('Filter finds...')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Show all 21 finds' })).toBeInTheDocument();
  });

  it('calls every other kind\'s holdings works', () => {
    renderSection(20, ART_MUSEUMS);

    expect(screen.getByRole('button', { name: /Notable works \(20\)/ })).toBeInTheDocument();
  });

  it('says works where no kind came with the panel', () => {
    renderSection();

    expect(screen.getByRole('button', { name: /Notable works \(20\)/ })).toBeInTheDocument();
  });
});

describe('a museum whose every notable work left (#2622)', () => {
  it('shows the works that left alone, with no empty list headed "(0)" above them', () => {
    const [concert] = works(1);
    const theft = { year: 1990, month: 3, day: 18, span: null, circa: false };
    render(
      <ContentsSection
        experienceId={1}
        contents={[]}
        totalCount={0}
        noLonger={[{ ...concert, name: 'The Concert', left: { ending: 'lost', until: theft, tickable: true } }]}
        isAuthenticated
        viewedIds={new Set<number>()}
        onMarkViewed={vi.fn()}
        onUnmarkViewed={vi.fn()}
      />,
    );

    expect(screen.queryByRole('button', { name: /Notable works/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /No longer here \(1\)/ }));
    expect(screen.getByText('The Concert')).toBeInTheDocument();
  });

  it('keeps the kinds to choose from, so a work that left of a kind not chosen can be reached', () => {
    const [concert] = works(1);
    const theft = { year: 1990, month: 3, day: 18, span: null, circa: false };
    render(
      <ContentsSection
        experienceId={1}
        contents={[]}
        totalCount={0}
        noLonger={[{ ...concert, name: 'The Concert', left: { ending: 'lost', until: theft, tickable: true } }]}
        isAuthenticated
        viewedIds={new Set<number>()}
        onMarkViewed={vi.fn()}
        onUnmarkViewed={vi.fn()}
        kindId={5}
        placeKinds={[{ kind_id: 2, kind_name: 'Art Museums', type: null }, { kind_id: 5, kind_name: 'Archaeology', type: 'museum' }]}
      />,
    );

    expect(screen.queryByRole('button', { name: /No longer here/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Art Museums +1'));
    expect(screen.getByRole('button', { name: /No longer here \(1\)/ })).toBeInTheDocument();
  });
});
