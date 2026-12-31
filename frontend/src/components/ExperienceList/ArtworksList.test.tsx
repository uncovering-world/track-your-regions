/** What a place's works show, and what a reader can do with each. */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import type { ExperienceTreasure } from '../../api/experiences';

// Mutable, because the tick box only exists for somebody with an account to
// record against — so a fixed `false` puts the labelled control out of reach of
// every case in this file, which is how its label went untested.
let signedIn = false;
/** Which works this reader has already seen, so the flipped label can be reached. */
const viewed = new Set<number>();
let visitWritePending = false;
const markViewed = vi.fn();
const unmarkViewed = vi.fn();
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ isAuthenticated: signedIn }) }));

// The work's own window at once: a press is answered in the same breath here.
vi.mock('./LazyWorkDialog', async () => ({ LazyWorkDialog: (await import('./WorkDialog')).WorkDialog }));

vi.mock('../shared/lazyVisitTrips', () => ({ LazyVisitDateLine: () => <p>the date line</p>, LazyTripsSection: () => <><p>the trips</p><div role="combobox" aria-label="Year" /></> }));

vi.mock('../../hooks/useVisitedExperiences', () => ({
  useViewedTreasures: () => ({
    viewedIds: viewed, markViewed, unmarkViewed,
  }),
  useVisitWritePending: () => visitWritePending,
}));

// The link a find spot becomes (#894) reads the world view and writes the
// address; the test cases that use it render inside a router.
vi.mock('../../hooks/useNavigation', () => ({
  useNavigation: () => ({
    selectedWorldView: { id: 5, name: 'Administrative', isDefault: false },
    isCustomWorldView: true,
  }),
}));

import { MemoryRouter } from 'react-router';
import { ArtworksList } from './ArtworksList';

/** The Mesha Stele at the Louvre: a photograph under CC BY-SA, so the credit is owed. */
function work(overrides: Partial<ExperienceTreasure> = {}): ExperienceTreasure {
  return {
    id: 1,
    external_id: 'Q724954',
    kind_ids: [2],
    name: 'Mesha Stele',
    treasure_type: 'stele',
    artists: [], attributed_artists: [],
    artists_curated: false,
    made: null,
    image_url: 'http://commons.wikimedia.org/wiki/Special:FilePath/Mesha%20stele.jpg',
    image_credit: {
      author: 'Mbzt', license: 'CC BY-SA 4.0', licenseUrl: null, detailsUrl: null,
    },
    sitelinks_count: 40,
    is_iconic: false,
    curated_fields: [],
    venue_count: 1,
    venues: null,
    found_at: null,
    found_at_site: null, from_site: null, wikipedia_url: null, tickable: true,
    ...overrides,
  };
}

function renderList(contents = [work()]) {
  return render(<ArtworksList contents={contents} total={contents.length} experienceId={7} />);
}

describe('who made a work', () => {
  it('says a maker is held by attribution, on a line that is not cut short of the word (ADR-0320)', () => {
    renderList([
      work({ id: 1, name: 'Ghent Altarpiece', artists: ['Jan van Eyck', 'Hubert van Eyck'], attributed_artists: ['Hubert van Eyck'] }),
      work({ id: 2, name: 'Mona Lisa', artists: ['Leonardo da Vinci'] }),
    ]);
    expect(screen.getByText(/^Jan van Eyck and Hubert van Eyck \(attributed\)/)).not.toHaveStyle({ overflow: 'hidden' });
    expect(screen.getByText(/^Leonardo da Vinci/)).toHaveStyle({ overflow: 'hidden' });
  });
});

describe('when a work was made', () => {
  it('says it in words, as precisely as its source states it (#2651)', () => {
    // The Mona Lisa to its year, a bronze to its century, the Borghese Gladiator about 100 BC.
    const made = (year: number, span: 'century' | null = null, circa = false) => ({ year, month: null, day: null, span, circa });
    renderList([
      work({ id: 1, name: 'Mona Lisa', treasure_type: 'painting', artists: ['Leonardo da Vinci'], made: made(1503) }),
      work({ id: 2, name: 'Bronze head', treasure_type: 'sculpture', made: made(1550, 'century') }),
      work({ id: 3, name: 'Borghese Gladiator', treasure_type: 'statue', made: made(-100, null, true) }),
    ]);

    expect(screen.getByText('Leonardo da Vinci')).toBeInTheDocument();
    expect(screen.getByText('1503 · painting')).toBeInTheDocument();
    expect(screen.getByText(/16th century · sculpture/)).toBeInTheDocument();
    expect(screen.getByText(/about 100 BC · statue/)).toBeInTheDocument();
  });
});

describe('a work with more than one maker', () => {
  it('names both, because that is the fact rather than a summary of it', () => {
    // Shishkin painted the forest and Savitsky the bears. Naming one was the
    // catalogue picking a winner the source never picked (#720).
    renderList([work({
      name: 'Morning in a Pine Forest',
      artists: ['Ivan Shishkin', 'Konstantin Savitsky'],
      made: { year: 1889, month: null, day: null, span: null, circa: false },
    })]);

    expect(screen.getByText(/Ivan Shishkin and Konstantin Savitsky/)).toBeInTheDocument();
  });

  it('counts them rather than naming a leader nobody chose', () => {
    // The pool's own answer for the Moon Museum arrives with David Novros in
    // front and Andy Warhol last — the banded query answers in reverse of the
    // source's order (ADR-0040) — so leading with the first name would name a
    // query planner's pick as the artist who led six.
    renderList([work({
      name: 'Moon Museum',
      artists: [
        'David Novros', 'Forrest Myers', 'John Chamberlain',
        'Robert Rauschenberg', 'Claes Oldenburg', 'Andy Warhol',
      ],
    })]);

    expect(screen.getByText(/6 artists/)).toBeInTheDocument();
    expect(screen.queryByText(/David Novros/)).not.toBeInTheDocument();
  });

  it('leads with the first name once a curator has claimed the order', () => {
    renderList([work({
      name: 'Moon Museum',
      artists: [
        'Andy Warhol', 'Claes Oldenburg', 'Robert Rauschenberg',
        'John Chamberlain', 'Forrest Myers', 'David Novros',
      ], attributed_artists: [],
      artists_curated: true,
    })]);

    // Now the first name is somebody's answer rather than a row order.
    expect(screen.getByText(/Andy Warhol and 5 others/)).toBeInTheDocument();
  });

  it('drops the credit when the photographer is any of the makers, not just the first', () => {
    // Commons names the painter as the author of a photograph of a painting, so
    // a row already reading "Leonardo da Vinci and Andrea del Verrocchio" gains
    // nothing from a credit naming the second of them.
    renderList([work({
      name: 'The Baptism of Christ',
      artists: ['Leonardo da Vinci', 'Andrea del Verrocchio'],
      image_credit: {
        author: 'Andrea del Verrocchio', license: 'Public domain',
        licenseUrl: null, detailsUrl: null,
      },
    })]);

    expect(screen.queryByText(/Public domain/)).not.toBeInTheDocument();
  });
});

/**
 * Where a find was dug up.
 *
 * An archaeology museum's holdings are things taken from somewhere, and that
 * somewhere is half of what the object is (ADR-0058): the Rosetta Stone is a
 * British Museum object and a Fort Julien one — the fort at Rashid where it was
 * dug up, which is what the run stores — and a row naming only the museum
 * tells a traveller the smaller half. Only the finds carry it — a painting has
 * a maker and no find spot — so the line has to be absent rather than empty on
 * every other work in the catalogue.
 */
describe('a work that was dug up somewhere', () => {
  it('says where, under the makers', () => {
    renderList([work({
      name: 'Rosetta Stone', external_id: 'Q48584', artists: [], image_url: null,
      found_at: { qid: 'Q3077898', label: 'Fort Julien' },
    })]);

    expect(screen.getByText(/found at Fort Julien/)).toBeInTheDocument();
  });

  it('says nothing on a work with no find spot', () => {
    renderList([work({ name: 'Mona Lisa', artists: ['Leonardo da Vinci'] })]);

    expect(screen.queryByText(/found at/)).not.toBeInTheDocument();
  });

  it('makes the spot a way to the site where the catalogue holds it', () => {
    // "found at Mycenae" opens Mycenae's card where the reader's world view
    // places the site (#894); Fort Julien above stays words, since no site row
    // carries that id.
    render(
      <MemoryRouter initialEntries={['/wv/5/r/6918-attica/e/14551-athens']}>
        <ArtworksList
          contents={[work({
            name: 'Mask of Agamemnon', external_id: 'Q1126741', image_url: null,
            found_at: { qid: 'Q131594', label: 'Mycenae' },
            found_at_site: {
              id: 14730, name: 'Mycenae', kind_id: 5,
              regions: [{ id: 6922, name: 'Peloponnese', world_view_id: 5, world_view_name: 'Administrative' }],
            },
          })]}
          total={1}
          experienceId={14551}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText(/found at/)).toHaveTextContent('found at Mycenae');
    expect(screen.getByRole('button', { name: 'Mycenae' })).toBeInTheDocument();
  });

  it('names the site a curator confirmed a find comes from, where its item names no find spot', () => {
    // The Dendera zodiac in the Louvre: cut from the temple's ceiling, not dug
    // up, so the tile says "from", never "found at" (#2242).
    render(
      <MemoryRouter initialEntries={['/wv/5/r/6918-attica/e/14551-athens']}>
        <ArtworksList
          contents={[work({
            name: 'Dendera zodiac', external_id: 'Q3100139', image_url: null,
            from_site: {
              id: 15102, name: 'Dendera Temple complex', kind_id: 5,
              regions: [{ id: 7001, name: 'Qena', world_view_id: 5, world_view_name: 'Administrative' }],
            },
          })]}
          total={1}
          experienceId={14551}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText(/^from/)).toHaveTextContent('from Dendera Temple complex');
    expect(screen.queryByText(/found at/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Dendera Temple complex' })).toBeInTheDocument();
  });
});

/** The picture of the first work on the wall, which its name under it stands for. */
const picture = (container: HTMLElement) => container.querySelector('section img')!;
const openWork = (name: string) => {
  fireEvent.click(screen.getByText(name));
  return screen.getByRole('dialog', { name });
};

describe('a work on the wall', () => {
  it('carries its credit as the badge on its picture, and loses both when the picture does not arrive', () => {
    const { container } = renderList();
    expect(screen.getByRole('button', { name: /^Picture credit: © Mbzt/ })).toBeInTheDocument();
    fireEvent.error(picture(container));
    // A photographer named under no photograph is credited for nothing (#557).
    expect(screen.queryByRole('button', { name: /Picture credit/ })).not.toBeInTheDocument();
    expect(screen.getByText('Mesha Stele')).toBeInTheDocument();
  });

  it('stands before the works that have no picture, whichever is better known', () => {
    renderList([
      work({ id: 1, name: 'Sala delle Asse', image_url: null }),
      work({ id: 2, name: 'Mesha Stele' }),
    ]);
    const names = screen.getAllByText(/^(Sala delle Asse|Mesha Stele)$/).map(each => each.textContent);
    expect(names).toEqual(['Mesha Stele', 'Sala delle Asse']);
  });

  it('opens large, with the whole credit', () => {
    renderList();
    const opened = openWork('Mesha Stele');
    expect(within(opened).getByRole('img', { name: 'Mesha Stele' })).toHaveAttribute('src', expect.stringContaining('width=960'));
    expect(opened).toHaveTextContent('© Mbzt · CC BY-SA 4.0');
  });

  it('says so where the large picture does not arrive, and credits nobody for it', () => {
    renderList();
    const opened = openWork('Mesha Stele');
    fireEvent.error(within(opened).getByRole('img', { name: 'Mesha Stele' }));
    expect(opened).toHaveTextContent('This picture could not be loaded.');
    expect(opened).not.toHaveTextContent('Mbzt');
  });
});

describe('from one work to the next', () => {
  const three = [work({ id: 1, name: 'The Hunters in the Snow' }), work({ id: 2, name: 'The Art of Painting' }), work({ id: 3, name: 'Jupiter and Io', image_url: null })];

  it('steps by the buttons and by the arrow keys, and stops at either end', () => {
    renderList(three);
    const opened = openWork('The Hunters in the Snow');
    expect(opened).toHaveTextContent('1 of 3');
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('dialog', { name: 'The Art of Painting' })).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'ArrowRight' });
    // A work with no picture opens too: its words are what the catalogue has of it.
    const last = screen.getByRole('dialog', { name: 'Jupiter and Io' });
    expect(within(last).queryByRole('img')).toBeNull();
    fireEvent.keyDown(last, { key: 'ArrowRight' });
    expect(screen.getByRole('dialog', { name: 'Jupiter and Io' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
  });

  it('offers no way to step where the place holds one work', () => {
    renderList();
    openWork('Mesha Stele');
    expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();
  });

  it('gives a curator the way to correct the work opened, and nobody else', () => {
    const onCorrect = vi.fn();
    const { unmount } = render(<ArtworksList contents={three} total={3} experienceId={7} onCorrect={onCorrect} />);
    openWork('The Art of Painting');
    fireEvent.click(screen.getByRole('button', { name: 'Correct this work' }));
    expect(onCorrect).toHaveBeenCalledWith(three[1]);
    unmount();
    renderList(three);
    openWork('The Art of Painting');
    expect(screen.queryByRole('button', { name: 'Correct this work' })).toBeNull();
  });
});

describe('the way past the first works', () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => work({ id: i + 1, name: `Work ${i + 1}` }));

  it('shows fourteen, and the rest behind a button', () => {
    renderList(many(16));
    expect(screen.getByText('Work 14')).toBeInTheDocument();
    expect(screen.queryByText('Work 15')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show all 16 works' }));
    expect(screen.getByText('Work 16')).toBeInTheDocument();
  });

  it('is absent when there is nothing behind it', () => {
    renderList(many(14));
    expect(screen.queryByRole('button', { name: /Show all/ })).not.toBeInTheDocument();
  });
});

describe('a museum with more works than its page opens on', () => {
  const louvre = [
    work({ id: 1, name: 'Mona Lisa', artists: ['Leonardo da Vinci'] }),
    ...Array.from({ length: 20 }, (_, i) => work({ id: 10 + i, name: `Relief ${i}` })),
    work({ id: 2, name: 'The Lacemaker', artists: ['Johannes Vermeer'] }),
    work({ id: 3, name: 'La Grande Odalisque', artists: ['Jean-Auguste-Dominique Ingres'] }),
  ];
  const type = (words: string) => fireEvent.change(screen.getByRole('searchbox', { name: 'Find a work or an artist' }), { target: { value: words } });

  it('finds one by its artist or its title, wherever it stands in the list', () => {
    renderList(louvre);
    expect(screen.queryByText('The Lacemaker')).toBeNull();
    type('vermeer');
    expect(screen.getByText('The Lacemaker')).toBeInTheDocument();
    expect(screen.queryByText('Mona Lisa')).toBeNull();
    type('odalisque');
    expect(screen.getByText('La Grande Odalisque')).toBeInTheDocument();
  });

  it('says so where nothing here is called that', () => {
    renderList(louvre);
    type('bruegel');
    expect(screen.getByRole('status')).toHaveTextContent('None of the 23 works here has that title or artist.');
  });

  it('keeps the search while something is typed, though a kind left out leaves a handful', () => {
    const [ART, ARCHAEOLOGY] = [{ kind_id: 2, kind_name: 'Art Museums', type: 'art' }, { kind_id: 5, kind_name: 'Archaeology', type: 'museum' }];
    const contents = louvre.map(each => ({ ...each, kind_ids: [each.name.startsWith('Relief') ? 5 : 2] }));
    render(<ArtworksList contents={contents} total={contents.length} experienceId={7} placeKinds={[ART, ARCHAEOLOGY]} />);
    type('vermeer');
    fireEvent.click(screen.getByText(/^Archaeology/));
    expect(screen.queryByText('Mona Lisa')).toBeNull();
    type('');
    expect(screen.getByText('Mona Lisa')).toBeInTheDocument();
  });

  it('offers no search over a handful', () => {
    renderList(louvre.slice(0, 5));
    expect(screen.queryByRole('searchbox')).toBeNull();
  });
});

describe('the tick of a work', () => {
  beforeEach(() => { signedIn = true; markViewed.mockReset(); unmarkViewed.mockReset(); });
  afterEach(() => { signedIn = false; viewed.clear(); });

  it('says the work was seen at this place, from the wall and from the opened work', () => {
    renderList();
    fireEvent.click(screen.getByRole('button', { name: 'I saw it: Mesha Stele' }));
    expect(markViewed).toHaveBeenLastCalledWith({ treasureId: 1, experienceId: 7 });
    openWork('Mesha Stele');
    fireEvent.click(screen.getByRole('button', { name: 'I saw it' }));
    expect(markViewed).toHaveBeenCalledTimes(2);
  });

  it('leaves the arrow keys to the date of a trip', () => {
    viewed.add(1);
    renderList([work({ id: 1, name: 'The Hunters in the Snow' }), work({ id: 2, name: 'The Art of Painting' })]);
    const opened = openWork('The Hunters in the Snow');
    fireEvent.keyDown(within(opened).getByRole('combobox', { name: 'Year' }), { key: 'ArrowRight' });
    expect(opened).toHaveTextContent('1 of 2');
  });

  it('takes back what was said, and shows the trips to a work seen', () => {
    viewed.add(1);
    renderList();
    const tick = screen.getByRole('button', { name: 'I saw it: Mesha Stele' });
    expect(tick).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(tick);
    expect(unmarkViewed).toHaveBeenLastCalledWith(1);
    expect(openWork('Mesha Stele')).toHaveTextContent('the trips');
  });

  it('offers none on a work a curator\'s list shows before it is published (#2856)', () => {
    // The Louvre as a curator reads it: the Mona Lisa waits for a curator, and
    // the tick's own gate would refuse it.
    render(<ArtworksList contents={[work({ id: 436, name: 'Mona Lisa', tickable: false })]} total={1} experienceId={6184} />);

    expect(screen.getByText('Mona Lisa')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /I saw it/ })).not.toBeInTheDocument();
  });

  it('keeps the tick of a work ticked before, so it can be unticked', () => {
    viewed.add(436);
    render(<ArtworksList contents={[work({ id: 436, name: 'Mona Lisa', tickable: false })]} total={1} experienceId={6184} />);

    expect(screen.getByRole('button', { name: 'I saw it: Mona Lisa' })).toBeInTheDocument();
  });
});

/**
 * What the box of holdings is called.
 *
 * An archaeology museum holds finds, not works: the Rosetta Stone was dug up,
 * not made for a wall, and "Notable works" over a case of steles and pottery is
 * the art museum's noun borrowed for a room it does not describe (ADR-0058).
 */
describe('what the box of holdings is called', () => {
  const ARCHAEOLOGY = { kind_id: 5, kind_name: 'Archaeology', type: 'museum' };
  const ART_MUSEUMS = { kind_id: 2, kind_name: 'Art Museums', type: null };

  it('calls an archaeology museum\'s holdings finds, heading and control alike', () => {
    const finds = Array.from({ length: 16 }, (_, i) => work({ id: i + 1, name: `Find ${i + 1}` }));
    render(
      <ArtworksList contents={finds} total={16} experienceId={7} placeKinds={[ARCHAEOLOGY]} />,
    );

    expect(screen.getByRole('region', { name: 'Notable finds' })).toBeInTheDocument();
    // The control that opens the rest of the list names the same things the
    // heading does: "Notable finds" over "Show all 16 works" is one box giving a
    // traveller two words for one case of steles.
    expect(screen.getByRole('button', { name: /Show all 16 finds/ })).toBeInTheDocument();
  });

  it('calls every other kind\'s holdings works, as it always has', () => {
    render(
      <ArtworksList contents={[work()]} total={1} experienceId={7} placeKinds={[ART_MUSEUMS]} />,
    );

    expect(screen.getByRole('region', { name: 'Notable works' })).toBeInTheDocument();
  });

  it('counts the famous of all it lists, not of those the traveller saw', () => {
    const works = [work({ id: 1, is_iconic: true }), work({ id: 2, name: 'Code of Hammurabi', is_iconic: true }), work({ id: 3, name: 'A bowl' })];
    const { unmount } = renderList(works);
    expect(screen.getByText('3 in all, 2 of them famous')).toBeInTheDocument();
    unmount();

    signedIn = true;
    viewed.add(3);
    try {
      renderList(works);
      expect(screen.getByText('You saw 1 of 3. Famous: 2')).toBeInTheDocument();
    } finally {
      signedIn = false;
      viewed.clear();
    }
  });

  it('says works where no kind came with the row', () => {
    renderList();

    expect(screen.getByRole('region', { name: 'Notable works' })).toBeInTheDocument();
  });
});

describe('a place in several kinds lists its works once, chosen by kind (#1263)', () => {
  const ART = { kind_id: 2, kind_name: 'Art Museums', type: null };
  const ARCHAEOLOGY = { kind_id: 5, kind_name: 'Archaeology', type: 'museum' };
  // The Capitoline Museums once merged: the Wolf held by both kinds, a painting by one.
  const wolf = work({ id: 11, name: 'Capitoline Wolf', kind_ids: [2, 5], image_url: null, image_credit: null });
  const painting = work({ id: 12, name: 'The Fortune Teller', kind_ids: [2], image_url: null, image_credit: null });

  function renderPlace() {
    return render(<ArtworksList contents={[wolf, painting]} total={2} experienceId={6214} placeKinds={[ART, ARCHAEOLOGY]} />);
  }

  it('left with Archaeology alone, lists its finds and says what Art Museums would add', () => {
    renderPlace();
    fireEvent.click(screen.getByText('Art Museums · 2'));

    expect(screen.getByText('Capitoline Wolf')).toBeInTheDocument();
    expect(screen.queryByText('The Fortune Teller')).toBeNull();
    expect(screen.getByRole('region', { name: 'Notable finds' })).toHaveTextContent('1 in all');
    expect(screen.getByText('Art Museums +1')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Art Museums +1'));

    expect(screen.getByText('The Fortune Teller')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Notable works' })).toHaveTextContent('2 in all');
    expect(screen.getByText('Art Museums · 2')).toBeInTheDocument();
  });

  it('opens with every work, under every kind', () => {
    renderPlace();

    expect(screen.getByText('Capitoline Wolf')).toBeInTheDocument();
    expect(screen.getByText('The Fortune Teller')).toBeInTheDocument();
    expect(screen.getByText('Archaeology · 1')).toBeInTheDocument();
  });

  it('keeps the last chosen kind chosen', () => {
    renderPlace();
    fireEvent.click(screen.getByText('Art Museums · 2'));
    fireEvent.click(screen.getByText('Archaeology · 1'));
    expect(screen.getByText('Archaeology · 1')).toBeInTheDocument();
    expect(screen.queryByText('The Fortune Teller')).toBeNull();
  });

  it('counts what was seen of what is listed, not of the whole place', () => {
    signedIn = true;
    viewed.add(11).add(12);
    try {
      renderPlace();
      fireEvent.click(screen.getByText('Art Museums · 2'));
      expect(screen.getByText('You saw 1 of 1')).toBeInTheDocument();
    } finally {
      signedIn = false;
      viewed.clear();
    }
  });

  it('draws no chip for a place in one kind', () => {
    render(<ArtworksList contents={[painting]} total={1} experienceId={6229} placeKinds={[ART]} />);
    expect(screen.queryByText(/Art Museums/)).toBeNull();
  });
});

/** The Wikipedia article of the opened work (#1191, #2717). */
describe("a work's article", () => {
  it('links the English article a works run stored, straight to it (#1608)', () => {
    renderList([work({
      name: 'Mesha Stele', external_id: 'Q724954', wikipedia_url: 'https://en.wikipedia.org/wiki/Mesha_Stele',
    })]);

    openWork('Mesha Stele');
    const link = screen.getByRole('link', { name: 'Mesha Stele on Wikipedia' });
    expect(link).toHaveAttribute('href', 'https://en.wikipedia.org/wiki/Mesha_Stele');
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('links a work whose stored article is German to it, and says it is in German', () => {
    // Bruegel's Head of an Old Peasant Woman has no English article; the article stored is what is drawn.
    renderList([work({
      name: 'Head of an Old Peasant Woman', external_id: 'Q3985190',
      wikipedia_url: 'https://de.wikipedia.org/wiki/Kopf_einer_alten_B%C3%A4uerin',
    })]);

    openWork('Head of an Old Peasant Woman');
    const link = screen.getByRole('link', { name: 'Head of an Old Peasant Woman on Wikipedia (Deutsch)' });
    expect(link).toHaveAttribute('href', 'https://de.wikipedia.org/wiki/Kopf_einer_alten_B%C3%A4uerin');
    expect(link).toHaveTextContent('Wikipedia (Deutsch)');
  });

  it('offers no link for a work with no article, never a redirect that lands nowhere', () => {
    // The Pfirtscher Altarpiece's Saint Erasmus panel is written about in no Wikipedia.
    renderList([work({ name: 'Pfirtscher Altarpiece: Saint Erasmus', external_id: 'Q29906221', wikipedia_url: null })]);

    openWork('Pfirtscher Altarpiece: Saint Erasmus');
    expect(screen.queryByRole('link', { name: /Wikipedia/ })).toBeNull();
  });
});

describe("a work's seen toggle while a visit write is on its way", () => {
  // Seeing a work writes its venue's visit (#2120), so the toggle waits as
  // every control that writes a visit does.
  afterEach(() => { signedIn = false; visitWritePending = false; });

  it('waits for it, and is offered again once it lands', () => {
    signedIn = true;
    visitWritePending = true;
    const { unmount } = renderList();
    expect(screen.getByRole('button', { name: 'I saw it: Mesha Stele' })).toBeDisabled();
    unmount();
    visitWritePending = false;
    renderList();
    expect(screen.getByRole('button', { name: 'I saw it: Mesha Stele' })).not.toBeDisabled();
  });
});

describe('the works that left (#2622)', () => {
  // The Gardner's two empty frames: both gone in the theft of 18 March 1990.
  const theft = { year: 1990, month: 3, day: 18, span: null, circa: false };
  const gone = [
    { ...work({ id: 11, name: 'The Concert', artists: ['Johannes Vermeer'], treasure_type: 'painting' }), left: { ending: 'lost' as const, until: theft, tickable: true } },
    { ...work({ id: 12, name: 'The Storm on the Sea of Galilee', artists: ['Rembrandt'], treasure_type: 'painting' }), left: { ending: 'lost' as const, until: theft, tickable: true } },
  ];

  it('folds them under "No longer here (2)" after the works, and opens them with their marks', async () => {
    signedIn = true;
    render(<ArtworksList contents={[work()]} total={1} noLonger={gone} experienceId={7} />);
    const fold = screen.getByRole('button', { name: /No longer here \(2\)/ });
    expect(fold).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('The Concert')).not.toBeInTheDocument();
    fireEvent.click(fold);
    expect(screen.getByRole('status')).toHaveTextContent('Loading these works…');
    expect(await screen.findByText('The Concert')).toBeInTheDocument();
    expect(screen.getAllByText('Missing since 1990')).toHaveLength(2);
    // A traveller who stood before it in 1985 may still say so.
    expect(screen.getByRole('checkbox', { name: 'Mark The Concert as seen' })).toBeInTheDocument();
    signedIn = false;
  });

  it('counts a work ticked before it left under "No longer here", not among the works seen here', () => {
    // Seen the Mesha Stele, in 1985 The Concert, and a work whose link ended on no stated day,
    // listed nowhere: the heading counts the one it lists.
    signedIn = true;
    viewed.add(1).add(11).add(99);
    try {
      render(<ArtworksList contents={[work()]} total={1} noLonger={gone} experienceId={7} />);
      expect(screen.getByText('You saw 1 of 1')).toBeInTheDocument();
    } finally {
      signedIn = false;
      viewed.clear();
    }
  });

  it('says why a work that left before 1900 cannot be ticked, on hover and on keyboard focus', async () => {
    signedIn = true;
    try {
      const old = [{ ...gone[0], left: { ending: 'moved' as const, until: { year: 1897, month: null, day: null, span: null, circa: false }, tickable: false } }];
      render(<ArtworksList contents={[work()]} total={1} noLonger={old} experienceId={7} />);
      fireEvent.click(screen.getByRole('button', { name: /No longer here \(1\)/ }));
      const reason = await screen.findByRole('img', { name: 'No visit can be recorded before 1900.' });
      expect(reason).toHaveAttribute('tabindex', '0');
      expect(screen.queryByRole('checkbox', { name: /Mark The Concert/ })).not.toBeInTheDocument();
    } finally {
      signedIn = false;
    }
  });

  it('shows the tick of a work seen elsewhere that left before 1900, to be taken back', async () => {
    // Ticked at the venue it went to: this list shows the tick, not the floor.
    signedIn = true;
    viewed.add(11);
    try {
      const old = [{ ...gone[0], left: { ending: 'moved' as const, until: { year: 1897, month: null, day: null, span: null, circa: false }, tickable: false } }];
      render(<ArtworksList contents={[work()]} total={1} noLonger={old} experienceId={7} />);
      fireEvent.click(screen.getByRole('button', { name: /No longer here \(1\)/ }));
      expect(await screen.findByRole('checkbox', { name: 'Mark The Concert as not seen' })).toBeChecked();
      expect(screen.queryByRole('img', { name: 'No visit can be recorded before 1900.' })).not.toBeInTheDocument();
    } finally {
      signedIn = false;
      viewed.clear();
    }
  });

  it('lists the works that left by the kinds chosen, as the works here are', () => {
    const ART = { kind_id: 2, kind_name: 'Art Museums', type: null };
    const ARCHAEOLOGY = { kind_id: 5, kind_name: 'Archaeology', type: 'museum' };
    const find = work({ id: 21, name: 'Capitoline Wolf', kind_ids: [5], image_url: null, image_credit: null });
    render(<ArtworksList contents={[find]} total={1} noLonger={gone} experienceId={7} placeKinds={[ART, ARCHAEOLOGY]} />);
    // The departed paintings are Art Museums': dropping that kind takes them out.
    fireEvent.click(screen.getByText(/^Art Museums/));
    expect(screen.queryByRole('button', { name: /No longer here/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByText(/^Art Museums/));
    expect(screen.getByRole('button', { name: /No longer here \(2\)/ })).toBeInTheDocument();
  });

  it('opens on the works that left alone where every work left, with no empty list above them', () => {
    render(<ArtworksList contents={[]} total={0} noLonger={gone} experienceId={7} />);
    expect(screen.getByRole('button', { name: /No longer here \(2\)/ })).toBeInTheDocument();
    expect(screen.queryByText(/Notable works/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /I saw it/ })).not.toBeInTheDocument();
  });

  it('keeps the kinds to choose from where every work left, counting the works that left on them', () => {
    const ART = { kind_id: 2, kind_name: 'Art Museums', type: null };
    const ARCHAEOLOGY = { kind_id: 5, kind_name: 'Archaeology', type: 'museum' };
    // Both works that left are Art Museums' paintings.
    render(<ArtworksList contents={[]} total={0} noLonger={gone} experienceId={7} placeKinds={[ART, ARCHAEOLOGY]} />);
    fireEvent.click(screen.getByText('Art Museums · 2'));
    expect(screen.queryByRole('button', { name: /No longer here/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Art Museums +2'));
    fireEvent.click(screen.getByRole('button', { name: /No longer here \(2\)/ }));
    // Dropping Art Museums again takes the fold's rows away.
    fireEvent.click(screen.getByText(/^Art Museums/));
    expect(screen.queryByRole('button', { name: /No longer here/ })).not.toBeInTheDocument();
  });

  it('draws nothing where no work left on a known day: a work its source merely stopped placing is not listed', () => {
    renderList();
    expect(screen.queryByText(/No longer here/)).not.toBeInTheDocument();
  });
});

describe('a print of which the museum holds another copy than the one pictured (#1733)', () => {
  const wave = { name: 'The Great Wave', treasure_type: 'woodblock print', image_url: 'https://commons.wikimedia.org/wiki/Special:FilePath/Wave.jpg' };

  it('says so on its tile and under its large picture', () => {
    render(<ArtworksList contents={[work({ ...wave, pictured_copy: 'another' })]} total={1} experienceId={7} />);
    fireEvent.click(screen.getByText('Pictured: another impression'));
    expect(within(screen.getByRole('dialog')).getByText('The picture shows another impression of this work, not the one in this museum.')).toBeTruthy();
  });

  it('says nothing where the picture is the museum\'s own, and calls a bronze\'s copy a cast', () => {
    render(<ArtworksList contents={[work({ ...wave, pictured_copy: 'own' }), work({ id: 2, name: 'The Age of Bronze', treasure_type: 'group of casts', image_url: wave.image_url, pictured_copy: 'another' })]} total={2} experienceId={7} />);
    expect(screen.getAllByText(/^Pictured:/).map((line) => line.textContent)).toEqual(['Pictured: another cast']);
  });
});
