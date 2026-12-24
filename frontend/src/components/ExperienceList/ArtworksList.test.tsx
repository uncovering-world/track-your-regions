/**
 * Tests for what a works list does when a picture does not arrive.
 *
 * Both cases below are pinned rather than argued in a comment, because each is
 * a way of getting the first one wrong.
 *
 * The first: a credit line outside the thumbnail's own guard leaves a
 * photographer named under nothing when the request fails — the exact claim the
 * whole feature exists to avoid making.
 *
 * The second follows from fixing the first. Hiding the picture by emptying the
 * URL unmounts the wrapper that carries `onMouseLeave`, and that handler is the
 * only thing that closes the map's artwork overlay: a failure while the pointer
 * rests on the row then leaves a sheet painted over the whole map with
 * nothing able to lift it. So the frame hangs on the URL rather than on
 * whether the picture loaded, and only the `<img>` and the credit answer to the
 * failure — an arrangement one refactor could undo silently, since the comment
 * that explains it is not executable and this file is.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import type { ExperienceTreasure } from '../../api/experiences';

const setArtworkPreview = vi.fn();

vi.mock('../../hooks/useExperienceContext', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('../../utils/imageUrl');
  return {
    useExperienceContext: () => ({ setArtworkPreview }),
    toThumbnailUrl: actual.toThumbnailUrl,
  };
});

// Mutable, because the tick box only exists for somebody with an account to
// record against — so a fixed `false` puts the labelled control out of reach of
// every case in this file, which is how its label went untested.
let signedIn = false;
/** Which works this reader has already seen, so the flipped label can be reached. */
const viewed = new Set<number>();
let visitWritePending = false;
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ isAuthenticated: signedIn }) }));

vi.mock('../../hooks/useVisitedExperiences', () => ({
  useViewedTreasures: () => ({
    viewedIds: viewed, viewedCount: viewed.size, markViewed: vi.fn(), unmarkViewed: vi.fn(),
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
    expect(screen.getByText(/^Jan van Eyck and Hubert van Eyck \(attributed\)/)).not.toHaveClass('MuiTypography-noWrap');
    expect(screen.getByText(/^Leonardo da Vinci/)).toHaveClass('MuiTypography-noWrap');
  });
});

describe('when a work was made', () => {
  beforeEach(() => setArtworkPreview.mockReset());

  it('says it in words, as precisely as its source states it (#2651)', () => {
    // The Mona Lisa to its year, a bronze to its century, the Borghese Gladiator about 100 BC.
    const made = (year: number, span: 'century' | null = null, circa = false) => ({ year, month: null, day: null, span, circa });
    renderList([
      work({ id: 1, name: 'Mona Lisa', treasure_type: 'painting', artists: ['Leonardo da Vinci'], made: made(1503) }),
      work({ id: 2, name: 'Bronze head', treasure_type: 'sculpture', made: made(1550, 'century') }),
      work({ id: 3, name: 'Borghese Gladiator', treasure_type: 'statue', made: made(-100, null, true) }),
    ]);

    expect(screen.getByText(/Leonardo da Vinci · 1503 · painting/)).toBeInTheDocument();
    expect(screen.getByText(/16th century · sculpture/)).toBeInTheDocument();
    expect(screen.getByText(/about 100 BC · statue/)).toBeInTheDocument();
  });
});

describe('a work with more than one maker', () => {
  beforeEach(() => setArtworkPreview.mockReset());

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
    // up, so the row says "from", never "found at" (#2242).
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

describe('a work whose picture does not arrive', () => {
  beforeEach(() => setArtworkPreview.mockReset());

  it('names the photographer while the picture is on screen, as the badge on it', () => {
    renderList();

    // A dense row: the credit is the © on the thumbnail (ADR-0182).
    expect(screen.getByRole('button', { name: /^Picture credit: © Mbzt/ })).toBeInTheDocument();
  });

  it('opens the picture enlarged, with its full credit', async () => {
    renderList();

    fireEvent.click(screen.getByRole('button', { name: 'Mesha Stele — enlarge the picture' }));

    const enlarged = await screen.findByRole('dialog', { name: 'Mesha Stele' });
    expect(within(enlarged).getByRole('img', { name: 'Mesha Stele' }))
      .toHaveAttribute('src', expect.stringContaining('width=960'));
    expect(enlarged).toHaveTextContent('© Mbzt · CC BY-SA 4.0');
  });

  it('takes the credit away with the picture that failed', () => {
    renderList();
    fireEvent.error(screen.getByAltText('Mesha Stele'));

    // A photographer named under no photograph is credited for nothing.
    expect(screen.queryByRole('button', { name: /Picture credit/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /enlarge the picture/ })).not.toBeInTheDocument();
  });

  it('still closes the map overlay when the picture fails under the pointer', () => {
    const { container } = renderList();
    // The thumbnail's frame, which outlives the picture: the press inside it does not.
    const frame = container.querySelector('img')!.closest('div')!;

    fireEvent.mouseEnter(frame);
    // The 500 px copy, sized once from the stored value: `toThumbnailUrl`
    // appends its width unconditionally, so sizing the 48 px answer again
    // would hand the overlay `?width=120?width=500` — which the extraction
    // of `WorkThumbnail` did for one review round (#894).
    expect(setArtworkPreview).toHaveBeenLastCalledWith({
      url: 'https://commons.wikimedia.org/wiki/Special:FilePath/Mesha%20stele.jpg?width=500',
      credit: expect.objectContaining({ author: 'Mbzt' }),
    });

    // The failure arrives while the pointer is still on the row — the ordering
    // `loading="lazy"` makes ordinary, since the request often starts at hover.
    fireEvent.error(screen.getByAltText('Mesha Stele'));
    fireEvent.mouseLeave(frame);

    // If the frame had been unmounted by the failure, this would never fire and
    // the overlay would stay painted over the map until some other row was hovered.
    expect(setArtworkPreview).toHaveBeenLastCalledWith(null);
  });

  it('offers no preview once the picture is known to have failed', () => {
    const { container } = renderList();
    // The thumbnail's frame, which outlives the picture: the press inside it does not.
    const frame = container.querySelector('img')!.closest('div')!;

    fireEvent.error(screen.getByAltText('Mesha Stele'));
    setArtworkPreview.mockReset();
    fireEvent.mouseEnter(frame);

    // The larger copy is the same file, so there is nothing to show.
    expect(setArtworkPreview).not.toHaveBeenCalled();
  });
});

/**
 * The way past the first ten works.
 *
 * This list has no fold and no heading — it renders `ARTWORKS_INITIAL_LIMIT`
 * works and hides the rest behind one reveal. So that control is the only route
 * to works eleven and up, and as a `<div onClick>` it was a route for a mouse
 * alone: a keyboard reader could tick off ten of the Louvre's holdings and reach
 * none of the other hundred-odd. Nothing in the gates would say so — `jsx-a11y`
 * is not installed — so the check is here.
 */
describe('the way past the first ten works', () => {
  function many(n: number) {
    return Array.from({ length: n }, (_, i) => work({ id: i + 1, name: `Work ${i + 1}` }));
  }

  it('is a control the keyboard can reach and operate', () => {
    renderList(many(12));

    // Eleven and twelve are not rendered at all until this is pressed.
    expect(screen.queryByText('Work 11')).not.toBeInTheDocument();

    const reveal = screen.getByRole('button', { name: /Show all 12 works/ });
    expect(reveal).toHaveAttribute('tabindex', '0');
    fireEvent.keyDown(reveal, { key: 'Enter' });

    expect(screen.getByText('Work 11')).toBeInTheDocument();
    expect(screen.getByText('Work 12')).toBeInTheDocument();
  });

  it('is absent when there is nothing behind it', () => {
    renderList(many(3));

    expect(screen.queryByRole('button', { name: /Show all/ })).not.toBeInTheDocument();
  });
});

/**
 * The tick box beside a work.
 *
 * A bare `Checkbox` is announced as "checkbox, not checked" and nothing else —
 * neither which work it is nor what ticking it says about it — which on a list of
 * a hundred and twenty is unusable. It is also a native checkbox, so it answers
 * Space and not Enter; the tile in Discover is a button and answers both, and the
 * two are easy to state as one rule and get wrong.
 */
describe('the tick box beside a work', () => {
  beforeEach(() => { signedIn = true; });
  afterEach(() => { signedIn = false; viewed.clear(); });

  it('names the work and what ticking it will do', () => {
    renderList();

    expect(screen.getByRole('checkbox', { name: /Mesha Stele — mark as seen/ }))
      .toBeInTheDocument();
  });

  it('names the other outcome once the work is recorded', () => {
    viewed.add(1);
    renderList();

    expect(screen.getByRole('checkbox', { name: /Mesha Stele — mark as not seen/ }))
      .toBeInTheDocument();
  });

  it('offers no box on a work a curator\'s list shows before it is published (#2856)', () => {
    // The Louvre as a curator reads it: the Mona Lisa waits for a curator, and
    // the tick's own gate would refuse it.
    render(<ArtworksList contents={[work({ id: 436, name: 'Mona Lisa', tickable: false })]} total={1} experienceId={6184} />);

    expect(screen.getByText('Mona Lisa')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('keeps the box of a work ticked before, so it can be unticked', () => {
    viewed.add(436);
    render(<ArtworksList contents={[work({ id: 436, name: 'Mona Lisa', tickable: false })]} total={1} experienceId={6184} />);

    expect(screen.getByRole('checkbox', { name: /Mona Lisa — mark as not seen/ })).toBeInTheDocument();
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
  const ARCHAEOLOGY = 5;
  const ART_MUSEUMS = 2;

  it('calls an archaeology museum\'s holdings finds, heading and control alike', () => {
    const finds = Array.from({ length: 12 }, (_, i) => work({ id: i + 1, name: `Find ${i + 1}` }));
    render(
      <ArtworksList contents={finds} total={12} experienceId={7} kindId={ARCHAEOLOGY} />,
    );

    expect(screen.getByText(/Notable finds \(12\)/)).toBeInTheDocument();
    // The control that opens the rest of the list names the same things the
    // heading does: "Notable finds" over "Show all 12 works" is one box giving a
    // traveller two words for one case of steles.
    expect(screen.getByRole('button', { name: /Show all 12 finds/ })).toBeInTheDocument();
  });

  it('calls every other kind\'s holdings works, as it always has', () => {
    render(
      <ArtworksList contents={[work()]} total={1} experienceId={7} kindId={ART_MUSEUMS} />,
    );

    expect(screen.getByText(/Notable works \(1\)/)).toBeInTheDocument();
  });

  it('says works where no kind came with the row', () => {
    renderList();

    expect(screen.getByText(/Notable works \(1\)/)).toBeInTheDocument();
  });
});

describe('a place in several kinds lists its works once, chosen by kind (#1263)', () => {
  const ART = { kind_id: 2, kind_name: 'Art Museums', type: null };
  const ARCHAEOLOGY = { kind_id: 5, kind_name: 'Archaeology', type: 'museum' };
  // The Capitoline Museums once merged: the Wolf held by both kinds, a painting by one.
  const wolf = work({ id: 11, name: 'Capitoline Wolf', kind_ids: [2, 5], image_url: null, image_credit: null });
  const painting = work({ id: 12, name: 'The Fortune Teller', kind_ids: [2], image_url: null, image_credit: null });

  function renderPlace(kindId: number | null) {
    return render(
      <ArtworksList
        contents={[wolf, painting]} total={2} experienceId={6214}
        kindId={kindId} placeKinds={[ART, ARCHAEOLOGY]}
      />,
    );
  }

  it('opened from Archaeology, lists its finds and says what Art Museums would add', () => {
    renderPlace(5);

    expect(screen.getByText('Capitoline Wolf')).toBeInTheDocument();
    expect(screen.queryByText('The Fortune Teller')).toBeNull();
    expect(screen.getByText('Notable finds (1)')).toBeInTheDocument();
    expect(screen.getByText('Art Museums +1')).toBeInTheDocument();
    expect(screen.getByLabelText('Held by Art Museums and Archaeology')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Art Museums +1'));

    expect(screen.getByText('The Fortune Teller')).toBeInTheDocument();
    expect(screen.getByText('Notable works (2)')).toBeInTheDocument();
    expect(screen.getByText('Art Museums · 2')).toBeInTheDocument();
  });

  it('opened from the pin, lists every work under every kind', () => {
    renderPlace(null);

    expect(screen.getByText('Capitoline Wolf')).toBeInTheDocument();
    expect(screen.getByText('The Fortune Teller')).toBeInTheDocument();
    expect(screen.getByText('Archaeology · 1')).toBeInTheDocument();
  });

  it('keeps the last chosen kind chosen', () => {
    renderPlace(5);
    fireEvent.click(screen.getByText('Archaeology · 1'));
    expect(screen.getByText('Archaeology · 1')).toBeInTheDocument();
    expect(screen.queryByText('The Fortune Teller')).toBeNull();
  });

  it('counts what was seen of what is listed, not of the whole place', () => {
    signedIn = true;
    viewed.add(11).add(12);
    try {
      renderPlace(5);
      expect(screen.getByText('Notable finds (1) · 1 seen')).toBeInTheDocument();
    } finally {
      signedIn = false;
      viewed.clear();
    }
  });

  it('draws no chip and no mark for a place in one kind', () => {
    render(<ArtworksList contents={[painting]} total={1} experienceId={6229} kindId={2} placeKinds={[ART]} />);
    expect(screen.queryByText(/Art Museums/)).toBeNull();
    expect(screen.queryByLabelText(/Held by/)).toBeNull();
  });
});

/** A work's Wikipedia article on the visitor's row (#1191, #2717). */
describe("a work's article", () => {
  it('links the English article a works run stored, straight to it (#1608)', () => {
    renderList([work({
      name: 'Mesha Stele', external_id: 'Q724954', wikipedia_url: 'https://en.wikipedia.org/wiki/Mesha_Stele',
    })]);

    const link = screen.getByRole('link', { name: 'Mesha Stele on Wikipedia' });
    expect(link).toHaveAttribute('href', 'https://en.wikipedia.org/wiki/Mesha_Stele');
    expect(link).toHaveAttribute('target', '_blank');
    // The name stays plain text, so it can be selected and copied.
    expect(screen.getByText('Mesha Stele').closest('a')).toBeNull();
  });

  it('links a work whose stored article is German to it, and says it is in German', () => {
    // Bruegel's Head of an Old Peasant Woman has no English article; the article stored is what is drawn.
    renderList([work({
      name: 'Head of an Old Peasant Woman', external_id: 'Q3985190',
      wikipedia_url: 'https://de.wikipedia.org/wiki/Kopf_einer_alten_B%C3%A4uerin',
    })]);

    const link = screen.getByRole('link', { name: 'Head of an Old Peasant Woman on Wikipedia (Deutsch)' });
    expect(link).toHaveAttribute('href', 'https://de.wikipedia.org/wiki/Kopf_einer_alten_B%C3%A4uerin');
    expect(link).toHaveTextContent('Wikipedia (Deutsch)');
  });

  it('offers no link for a work with no article, never a redirect that lands nowhere', () => {
    // The Pfirtscher Altarpiece's Saint Erasmus panel is written about in no Wikipedia.
    renderList([work({ name: 'Pfirtscher Altarpiece: Saint Erasmus', external_id: 'Q29906221', wikipedia_url: null })]);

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
    expect(screen.getByRole('checkbox', { name: /Mesha Stele — mark as seen/ })).toBeDisabled();
    unmount();
    visitWritePending = false;
    renderList();
    expect(screen.getByRole('checkbox', { name: /Mesha Stele — mark as seen/ })).not.toBeDisabled();
  });
});

describe('the works that left (#2622)', () => {
  // The Gardner's two empty frames: both gone in the theft of 18 March 1990.
  const theft = { year: 1990, month: 3, day: 18, span: null, circa: false };
  const gone = [
    { ...work({ id: 11, name: 'The Concert', artists: ['Johannes Vermeer'], treasure_type: 'painting' }), left: { ending: 'lost' as const, until: theft, tickable: true } },
    { ...work({ id: 12, name: 'The Storm on the Sea of Galilee', artists: ['Rembrandt'], treasure_type: 'painting' }), left: { ending: 'lost' as const, until: theft, tickable: true } },
  ];

  it('folds them under "No longer here (2)" after the works, and opens them with their marks', () => {
    signedIn = true;
    render(<ArtworksList contents={[work()]} total={1} noLonger={gone} experienceId={7} />);
    const fold = screen.getByRole('button', { name: /No longer here \(2\)/ });
    expect(fold).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('The Concert')).not.toBeInTheDocument();
    fireEvent.click(fold);
    expect(screen.getByText('The Concert')).toBeInTheDocument();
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
      expect(screen.getByText(/\(1\) · 1 seen$/)).toBeInTheDocument();
    } finally {
      signedIn = false;
      viewed.clear();
    }
  });

  it('says why a work that left before 1900 cannot be ticked, on hover and on keyboard focus', () => {
    signedIn = true;
    try {
      const old = [{ ...gone[0], left: { ending: 'moved' as const, until: { year: 1897, month: null, day: null, span: null, circa: false }, tickable: false } }];
      render(<ArtworksList contents={[work()]} total={1} noLonger={old} experienceId={7} />);
      fireEvent.click(screen.getByRole('button', { name: /No longer here \(1\)/ }));
      const reason = screen.getByRole('img', { name: 'No visit can be recorded before 1900.' });
      expect(reason).toHaveAttribute('tabindex', '0');
      expect(screen.queryByRole('checkbox', { name: /Mark The Concert/ })).not.toBeInTheDocument();
    } finally {
      signedIn = false;
    }
  });

  it('shows the tick of a work seen elsewhere that left before 1900, to be taken back', () => {
    // Ticked at the venue it went to: this list shows the tick, not the floor.
    signedIn = true;
    viewed.add(11);
    try {
      const old = [{ ...gone[0], left: { ending: 'moved' as const, until: { year: 1897, month: null, day: null, span: null, circa: false }, tickable: false } }];
      render(<ArtworksList contents={[work()]} total={1} noLonger={old} experienceId={7} />);
      fireEvent.click(screen.getByRole('button', { name: /No longer here \(1\)/ }));
      expect(screen.getByRole('checkbox', { name: 'Mark The Concert as not seen' })).toBeChecked();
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
    // Opened from Archaeology: the departed paintings are Art Museums' and stay out until that kind is chosen.
    render(<ArtworksList contents={[find]} total={1} noLonger={gone} experienceId={7} kindId={5} placeKinds={[ART, ARCHAEOLOGY]} />);
    expect(screen.queryByRole('button', { name: /No longer here/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByText(/^Art Museums/));
    expect(screen.getByRole('button', { name: /No longer here \(2\)/ })).toBeInTheDocument();
  });

  it('opens on the works that left alone where every work left, with no empty list above them', () => {
    render(<ArtworksList contents={[]} total={0} noLonger={gone} experienceId={7} />);
    expect(screen.getByRole('button', { name: /No longer here \(2\)/ })).toBeInTheDocument();
    expect(screen.queryByText(/Notable works/)).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('keeps the kinds to choose from where every work left, counting the works that left on them', () => {
    const ART = { kind_id: 2, kind_name: 'Art Museums', type: null };
    const ARCHAEOLOGY = { kind_id: 5, kind_name: 'Archaeology', type: 'museum' };
    const onHeightChange = vi.fn();
    // Opened from Archaeology; both works that left are Art Museums' paintings.
    render(
      <ArtworksList
        contents={[]} total={0} noLonger={gone} experienceId={7} kindId={5} placeKinds={[ART, ARCHAEOLOGY]}
        onHeightChange={onHeightChange}
      />,
    );
    expect(screen.queryByRole('button', { name: /No longer here/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Art Museums +2'));
    fireEvent.click(screen.getByRole('button', { name: /No longer here \(2\)/ }));
    // Dropping Art Museums again takes the fold's rows away, and the row is told before paint.
    const before = onHeightChange.mock.calls.length;
    fireEvent.click(screen.getByText(/^Art Museums/));
    expect(screen.queryByRole('button', { name: /No longer here/ })).not.toBeInTheDocument();
    expect(onHeightChange.mock.calls.length).toBeGreaterThan(before);
  });

  it('tells a virtualised list before paint when the works that left open', () => {
    const onHeightChange = vi.fn();
    render(<ArtworksList contents={[work()]} total={1} noLonger={gone} experienceId={7} onHeightChange={onHeightChange} />);
    const before = onHeightChange.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: /No longer here/ }));
    expect(onHeightChange.mock.calls.length).toBeGreaterThan(before);
  });

  it('draws nothing where no work left on a known day: a work its source merely stopped placing is not listed', () => {
    renderList();
    expect(screen.queryByText(/No longer here/)).not.toBeInTheDocument();
  });
});
