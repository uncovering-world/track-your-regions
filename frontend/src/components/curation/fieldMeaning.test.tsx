/**
 * Tests for what each curated fact means to a person.
 *
 * Every case is a row this catalogue holds, because the vocabulary is a set of claims
 * about what the data means on the ground: a negative year is a BC date, a listing string
 * is a year, an area is an afternoon or an expedition, a moved pin is a distance and a
 * direction. A rendering that got one of those wrong would be a false statement to the
 * person whose job is to catch false statements.
 */

import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import {
  fieldLabel, keyMeaningOf, languageName, meaningOf, tagLabel, type ChangeContext,
} from './fieldMeaning';

const NO_CONTEXT: ChangeContext = { proposed: [] };

/** A render as text, for values the vocabulary says in words. */
function said(field: string, value: unknown, context = NO_CONTEXT): string {
  const rendered = meaningOf(field).render?.(value, context);
  if (typeof rendered === 'string') return rendered;
  cleanup();
  render(<>{rendered}</>);
  return document.body.textContent ?? '';
}

function change(field: string, before: unknown, after: unknown, context = NO_CONTEXT): string | null {
  return meaningOf(field).describeChange?.(before, after, context) ?? null;
}

/** A stay on a list as the change record files it (`heritageWrites.ts`): open without an end year. */
function stay(from: number, until?: number) {
  const day = (year: number) => ({ year, month: null, day: null });
  return { from: day(from), ended: until !== undefined, until: until === undefined ? null : day(until) };
}

describe('the label', () => {
  it('says what the field is, not what the column is called', () => {
    expect(fieldLabel('subtitle')).toBe('subtitle');
    expect(fieldLabel('description')).toBe('description');
    expect(fieldLabel('imageUrl')).toBe('picture');
    expect(fieldLabel('nameLocal')).toBe('name in other languages');
    expect(fieldLabel('location')).toBe('coordinates');
    expect(fieldLabel('metadata.totalArtworkSitelinks')).toBe('fame total');
  });

  it('names a language as a language', () => {
    // A run files `nameLocal.ko` on its own since #728, and a row that read
    // "extra data from the source, stored under this name" would not say
    // which name it is.
    expect(meaningOf('nameLocal.ko')).toEqual(keyMeaningOf('nameLocal', 'ko'));
    expect(fieldLabel('nameLocal.ko')).toBe('name in Korean');
    // No surface draws a local name, and the mark the gate reads says so (#1834).
    expect(meaningOf('nameLocal.ko').unseen).toBe(true);
    // A code no one has described is still a language and not "extra data": the
    // language arm is decided by the field's family, never by whether the
    // vocabulary happens to have heard of the code.
    expect(fieldLabel('nameLocal.zz-quux')).toMatch(/^name in /);
  });

  it('falls back to spaced words for a field nobody has described yet, and says so', () => {
    const unknown = meaningOf('metadata.someNewField');
    expect(unknown.label).toBe('some new field');
    expect(unknown.what).toContain('Nothing on the site reads it by name today');
  });

  it('leaves a key alone when there is no camelCase in it to open up', () => {
    expect(meaningOf('metadata.zh-Hans').label).toBe('zh-Hans');
  });

  it('names a work’s fields, which arrive without a prefix from one level down', () => {
    expect(fieldLabel('artists')).toBe('attribution');
    expect(fieldLabel('image_url')).toBe('picture');
  });

  it('says of each side which makers are held by attribution (ADR-0320)', () => {
    const [old, next] = [['Francisco Goya'], ['Asensio Juliá', 'Francisco Goya']];
    const proposed = [{ field: 'artists', old, new: next, attributed: { old, new: ['Asensio Juliá'] } }];
    const { render: say } = meaningOf('artists');
    expect(say?.(old, { proposed }, 'before')).toBe('Attributed to Francisco Goya');
    expect(say?.(next, { proposed }, 'after')).toBe('Asensio Juliá (attributed) and Francisco Goya');
    // A record written before the marks.
    expect(say?.(old, { proposed: [{ field: 'artists', old, new: next }] }, 'before')).toBe('Francisco Goya');
  });
});

describe('tag and language names', () => {
  it('says a criterion tag as the criterion', () => {
    expect(tagLabel('criterion_ii')).toBe('Exchange of influences');
    expect(tagLabel('in_danger')).toBe('in danger');
    expect(tagLabel('outdoor')).toBe('outdoor');
  });

  it('names the six languages UNESCO publishes in, and whatever else arrives', () => {
    expect(languageName('fr')).toBe('French');
    expect(languageName('zh')).toBe('Chinese');
    expect(keyMeaningOf('nameLocal', 'ar').label).toBe('name in Arabic');
    expect(languageName('de')).toBe('German');
  });
});

describe('values as readers see them', () => {
  it('reads a work\'s made date as precisely as it is stated, BC and circa included (#2651)', () => {
    const made = (year: number, span: 'century' | null = null, circa = false) => ({ year, month: null, day: null, span, circa });
    expect(said('made', made(1503))).toBe('1503');
    expect(said('made', made(1550, 'century'))).toBe('16th century');
    expect(said('made', made(-100, null, true))).toBe('about 100 BC');
    expect(said('made', made(-400000))).toBe('400,000 BC');
    // A held change of a range reads by both its ends (#3354).
    expect(said('made', { ...made(1536), until: made(1541) })).toBe('1536–1541');
    expect(said('made', null)).toBe('not known');
  });

  it('names a place\'s makers by role, as its card lists them (#2651)', () => {
    // The Lincoln Memorial.
    expect(said('makers', [
      { item: 'Q720910', label: 'Daniel Chester French', role: 'creator' }, { item: 'Q2530379', label: 'Henry Bacon', role: 'architect' },
    ])).toBe('Made by: Daniel Chester French; Architect: Henry Bacon');
    expect(said('makers', null)).toBe('nobody recorded');
  });

  it('puts the unit a traveller thinks in beside the hectares', () => {
    // Rietveld Schröder House, and the French Austral Lands and Seas.
    expect(said('heritage.area', 0.0075)).toBe('0.01 ha (75 m²)');
    expect(said('heritage.area', 158.9265)).toBe('158.93 ha (1.59 km²)');
    expect(said('heritage.area', 166267100)).toBe('166,267,100 ha (1,662,671 km²)');
    expect(said('heritage.area', 3.04)).toBe('3.04 ha');
  });

  it('shows an open danger stay as the badge readers see, with its year, and a past one as history', () => {
    // Bamiyan: on the Danger List since 2003, still open.
    expect(said('heritage.danger', [stay(2003)])).toBe('In Danger since 2003');
    // The Everglades: 1993–2007, and again since 2010.
    expect(said('heritage.danger', [stay(1993, 2007), stay(2010)])).toBe('In Danger since 20101993 – 2007');
    // Cologne Cathedral: 2004–2006, no badge today.
    expect(said('heritage.danger', [stay(2004, 2006)])).toBe('2004 – 2006');
    expect(said('heritage.danger', null)).toBe('None');
  });

  it('names the page a proposed World Heritage value was read from, and links it', () => {
    const cologne: ChangeContext = { proposed: [], place: { name: 'Cologne Cathedral', externalId: '292' } };
    // Cologne Cathedral's stay of July 2004 to July 2006, which Wikidata states.
    const stated = { from: { year: 2004, month: 7, day: null, statement: 'Q4176$A1' }, ended: true, until: { year: 2006, month: 7, day: null, statement: 'Q4176$A1' } };
    cleanup();
    render(<>{meaningOf('heritage.danger').render?.([stated], cologne, 'after')}</>);
    expect(screen.getByRole('link', { name: 'From Wikidata: Cologne Cathedral' })).toHaveAttribute('href', 'https://www.wikidata.org/wiki/Q4176');
    // The criteria are UNESCO's, read from its page about the site.
    cleanup();
    render(<>{meaningOf('heritage.criteria').render?.(['(i)', '(ii)', '(iv)'], cologne, 'after')}</>);
    expect(screen.getByRole('link', { name: 'From UNESCO: Cologne Cathedral' })).toHaveAttribute('href', 'https://whc.unesco.org/en/list/292');
    // Each criterion by its label, never its numeral.
    expect(screen.getByText('Masterpiece of genius')).toBeInTheDocument();
    expect(screen.getByText('Outstanding of its type')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/\([ivx]+\)/);
    // What readers see names no page.
    cleanup();
    render(<>{meaningOf('heritage.criteria').render?.(['(i)'], cologne, 'before')}</>);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  describe('a range of days in the year it starts', () => {
    afterEach(() => vi.useRealTimers());

    it('names the year of both ends, or the start reads as the end year', () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(2026, 10, 30));
      const day = (year: number, month: number, d: number) => ({ year, month, day: d });
      const span = { from: day(2026, 2, 9), ended: true, until: day(2028, 12, 2) };
      expect(said('heritage.listing', [span])).toMatch(/^(9 Feb 2026|Feb 9, 2026) – (2 Dec 2028|Dec 2, 2028)$/);
      // An open stay has one end: this year's day stays as it reads elsewhere.
      expect(said('heritage.listing', [{ ...span, ended: false, until: null }])).toMatch(/^Since (9 Feb|Feb 9)$/);
    });
  });

  it('reads a listing as its span, and a delisting as one', () => {
    // Seville: inscribed 1987, still on the List.
    expect(said('heritage.listing', [stay(1987)])).toBe('Since 1987');
    // Liverpool: 2004 until the Committee delisted it in 2021.
    expect(said('heritage.listing', [{ ...stay(2004, 2021), ending: 'delisted' }])).toBe('2004 – 2021, removed');
    // A listing a curator ended with no day known says so.
    expect(said('heritage.listing', [{ from: null, ended: true, until: null, ending: 'delisted' }])).toBe('not known – not known, removed');
    expect(said('heritage.listing', null)).toBe('None');
  });

  it('names the photographer and links the terms', () => {
    render(<>{meaningOf('metadata.imageCredit').render?.({
      author: 'Graciela Gonzalez Brigas', license: '© UNESCO',
      detailsUrl: 'https://whc.unesco.org/en/list/208', licenseUrl: null,
    }, NO_CONTEXT)}</>);
    expect(screen.getByText(/Graciela Gonzalez Brigas · © UNESCO/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'terms' })).toHaveAttribute('href', 'https://whc.unesco.org/en/list/208');
  });

  it('glosses a Wikidata identifier and refuses to link one that is not one', () => {
    render(<>{meaningOf('metadata.wikidataQid').render?.('Q19675', NO_CONTEXT)}</>);
    expect(screen.getByRole('link', { name: 'Q19675 (Wikidata)' })).toBeInTheDocument();
    expect(said('metadata.wikidataQid', 'javascript:alert(1)')).toBe('javascript:alert(1)');
  });

  it('calls a Wikidata item different only where there was one before (#1794)', () => {
    // Ajanta Caves held no item: Q184427 arriving is the item the source knows it by.
    expect(change('metadata.wikidataQid', undefined, 'Q184427')).toBe('The Wikidata item this source knows the object by.');
    expect(change('metadata.wikidataQid', 'Q184427', 'Q1')).toBe('A different Wikidata item — check the name and the pin.');
  });

  it('says tags as a list of words', () => {
    expect(said('tags', ['criterion_ii', 'in_danger'])).toBe('Exchange of influences, in danger');
  });

  it("names an article by its title, and by its language where it is not English (#1964)", () => {
    expect(said('metadata.wikipediaUrl', 'https://en.wikipedia.org/wiki/Buddhas_of_Bamiyan')).toBe('Buddhas of Bamiyan');
    // Ephesus, the World Heritage site: its item links one article, in Turkish.
    expect(said('metadata.wikipediaUrl', 'https://tr.wikipedia.org/wiki/Efes_(D%C3%BCnya_Miras%C4%B1)')).toBe('Efes (Dünya Mirası) · Türkçe');
  });
});

/**
 * A picture row draws the picture (#801).
 *
 * Dona i Ocell — Miró's sculpture in Barcelona — as run 93 proposed to replace its
 * picture: the file readers see today carries no credit, the proposed one is CC BY-SA
 * with no author named. One of 86 such cards that run filed, each of which would put
 * two addresses in front of the curator and no picture at all.
 */
describe('a picture on the card', () => {
  const CURRENT = 'http://commons.wikimedia.org/wiki/Special:FilePath/Joan%20Miro%20-%20Dona%20i%20ocell%20%281%29.jpg';
  const PROPOSED = 'http://commons.wikimedia.org/wiki/Special:FilePath/Dona%20i%20Ocell.JPG';
  const proposedCredit = {
    author: null,
    license: 'CC BY-SA 3.0',
    licenseUrl: 'http://creativecommons.org/licenses/by-sa/3.0/',
    detailsUrl: 'https://commons.wikimedia.org/wiki/File:Dona_i_Ocell.JPG',
  };
  const donaIOcell: ChangeContext = {
    proposed: [
      { field: 'imageUrl', old: CURRENT, new: PROPOSED },
      { field: 'metadata.imageCredit', old: null, new: proposedCredit },
    ],
    imageCredit: null,
  };
  const picture = (value: unknown, context: ChangeContext, side: 'before' | 'after') =>
    render(<>{meaningOf('imageUrl').render?.(value, context, side)}</>);

  it('draws the picture as readers would see it, named by its file, the address behind the name', () => {
    picture(PROPOSED, donaIOcell, 'after');

    expect(screen.getByRole('img', { name: 'Proposed picture' }))
      .toHaveAttribute('src', 'https://commons.wikimedia.org/wiki/Special:FilePath/Dona%20i%20Ocell.JPG?width=250');
    expect(screen.getByRole('link', { name: 'Dona i Ocell.JPG' })).toHaveAttribute('href', PROPOSED);
  });

  it('credits each side with the photographer of that side’s picture', () => {
    // Uncredited today, and the proposed credit must not be borrowed for it: a
    // credit under the wrong picture names a person for a photograph that is not theirs.
    const { unmount } = picture(CURRENT, donaIOcell, 'before');
    expect(screen.getByRole('img', { name: 'Current picture' })).toBeInTheDocument();
    expect(screen.queryByText(/CC BY-SA/)).not.toBeInTheDocument();
    unmount();

    picture(PROPOSED, donaIOcell, 'after');
    expect(screen.getByText('CC BY-SA 3.0')).toBeInTheDocument();
  });

  it('credits what readers see today, and nobody for the proposal, where no credit row was filed', () => {
    // A conflict card's shape: the picture is claimed, so the run resends the
    // stored credit rather than resolving the source's (`creditToWrite`) and files
    // no credit row. The only credit the card knows is the current picture's, and
    // borrowed for the proposed one it would name a photographer for a photograph
    // that is not theirs.
    const bamiyanCredit = {
      author: 'Carl Montgomery', license: 'CC BY 2.0',
      licenseUrl: 'https://creativecommons.org/licenses/by/2.0',
      detailsUrl: 'https://commons.wikimedia.org/wiki/File:Bamiyan_Valley2.jpg',
    };
    const context: ChangeContext = {
      proposed: [{ field: 'imageUrl', old: CURRENT, new: PROPOSED }],
      imageCredit: bamiyanCredit,
    };
    const { unmount } = picture(CURRENT, context, 'before');
    expect(screen.getByRole('link', { name: 'Carl Montgomery' })).toBeInTheDocument();
    unmount();

    picture(PROPOSED, context, 'after');
    expect(screen.getByRole('img', { name: 'Proposed picture' })).toBeInTheDocument();
    expect(screen.queryByText('Carl Montgomery')).not.toBeInTheDocument();
  });

  it('says an address that is not one as text, and draws no frame', () => {
    picture('not an address', donaIOcell, 'after');

    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.getByText('not an address')).toBeInTheDocument();
  });

  it('reads as the address alone where a caller has no side to credit', () => {
    expect(said('imageUrl', PROPOSED)).toBe(PROPOSED);
  });
});

describe('what a change means, in one line', () => {
  /**
   * The contexts the queue can actually produce. `withDangerFields` dates a listing only
   * on a row whose flag is true, so a card about a site the Committee has just listed —
   * flag false, about to be true — carries the year in its own proposal, not on the object.
   */
  const listedNow = [stay(2026)];

  it('reads a site entering the danger list against what readers see, dated from its stay', () => {
    expect(change('heritage.danger', null, listedNow, { proposed: [], inDanger: false, dangerSince: null }))
      .toBe('In danger since 2026. Publishing adds the In Danger badge.');
    // A stay whose start the source does not give says so by leaving the year out, never
    // by borrowing the stored one.
    const undated = [{ from: null, ended: false, until: null }];
    expect(change('heritage.danger', null, undated, { proposed: [], inDanger: false, dangerSince: null }))
      .toBe('Publishing adds the In Danger badge.');
  });

  it('reads a stay readers already see as changing nothing, and an end as the badge going', () => {
    expect(change('heritage.danger', null, [stay(2003)], { proposed: [], inDanger: true, dangerSince: 2003 }))
      .toBe('Readers already see the In Danger badge. Publishing changes nothing here.');
    // Kathmandu Valley: 2003–2007.
    expect(change('heritage.danger', [stay(2003)], [stay(2003, 2007)])).toBe('Off the Danger List. Publishing takes the In Danger badge away.');
  });

  it('reads a past stay arriving as the place\'s history, with no badge either side', () => {
    // Cologne Cathedral's 2004–2006, which Wikidata states and UNESCO's dataset does not.
    expect(change('heritage.danger', null, [stay(2004, 2006)]))
      .toBe('Readers see no In Danger badge either way. The stay goes into the site’s history.');
  });

  it('keeps the badge in the sentence where a past stay arrives beside an open one', () => {
    // The Bamiyan Valley, in danger since 2003, gaining a stay Wikidata states before it.
    expect(change('heritage.danger', [stay(2003)], [stay(1995, 1998), stay(2003)]))
      .toBe('Readers still see the In Danger badge. The stay goes into the site’s history.');
  });

  it('dates an undated open stay with the stored year on the current side only', () => {
    // Stored since 2003; a proposal whose open stay states no start.
    const context = { proposed: [{ field: 'heritage.danger', old: [stay(2003)], new: [] }], dangerSince: 2003 } as unknown as ChangeContext;
    const undated = [{ from: null, ended: false, until: null }];
    cleanup();
    render(<>{meaningOf('heritage.danger').render?.(undated, context, 'before')}</>);
    expect(document.body.textContent).toMatch(/2003/);
    cleanup();
    render(<>{meaningOf('heritage.danger').render?.(undated, context, 'after')}</>);
    expect(document.body.textContent).not.toMatch(/2003/);
    expect(change('heritage.danger', null, undated, { proposed: [], dangerSince: 2003 })).toBe('UNESCO’s list now names it as in danger.');
  });

  it('does not turn an unknown badge status into "no badge"', () => {
    // A context built without the object's own status must not claim what readers see.
    expect(change('heritage.danger', null, listedNow)).toBe('In danger since 2026.');
  });

  it('reads a listing as an event: inscribed, delisted, back on the List, and warns of a start that moved', () => {
    expect(change('heritage.listing', null, [stay(2004)])).toBe('Inscribed in 2004.');
    // Liverpool, delisted in 2021.
    expect(change('heritage.listing', [stay(2004)], [{ ...stay(2004, 2021), ending: 'delisted' }]))
      .toBe('Removed from the List. Readers see it under “No longer listed”.');
    expect(change('heritage.listing', [stay(2004, 2021)], [stay(2004)])).toBe('Back on the List. Readers see it in the country’s list again.');
    // Garamba National Park: inscribed 1980; a card proposed 2026.
    expect(change('heritage.listing', [stay(1980)], [stay(2026)])).toBe('A listing year does not move. Check the source page before you publish.');
  });

  it('says how far and which way a pin moved, and warns only of a crossing the queue names', () => {
    // No divisions on the field: nothing is said about regions, however far (#2203).
    expect(change('location', { lon: 4.0, lat: 49.0 }, { lon: 4.0, lat: 49.3 }))
      .toBe('33.4 km north of the current point.');
    // 500 m east: minor to the server, and no warning here.
    expect(change('location', { lon: 34.8333, lat: -2.3333 }, { lon: 34.8378, lat: -2.3333 }))
      .toBe('500 m east of the current point.');
  });

  it('never words a point within the server’s ten metres as a move (#1846)', () => {
    // The Genbaku Dome: a source's point 5 cm from the one it named.
    expect(change('location', { lon: 132.4536, lat: 34.3956 }, { lon: 132.4536, lat: 34.39560045 }))
      .toBe('Not a move: the source writes the same place again, within 10 m.');
  });

  it('says an extent in the card\'s own units, and names none where a row had none', () => {
    // Troy's excavation polygon, re-traced from 5.7 ha; the record carries the
    // area, and the hash that decided the change is nobody's to read.
    expect(fieldLabel('boundary')).toBe('extent');
    // The credit rides on the sentence: a review card draws no map, so no
    // attribution corner answers for OpenStreetMap's data on it.
    expect(change('boundary', { areaKm2: 0.056761 }, { areaKm2: 0.061 }))
      .toBe('Extent 5.7 ha → 6.1 ha · © OpenStreetMap contributors.');
    expect(change('boundary', null, { areaKm2: 0.056761 }))
      .toBe('Extent none → 5.7 ha · © OpenStreetMap contributors.');
    // Two tracings that round to the same hectares: the hash said the outline
    // moved, and a line reading "5.7 ha → 5.7 ha" would hide it.
    expect(change('boundary', { areaKm2: 0.0568 }, { areaKm2: 0.0571 }))
      .toBe('The outline was re-traced; the extent still reads 5.7 ha — look at the shape on the map · © OpenStreetMap contributors.');
  });

  it('reads a boundary change as a factor, and a small move as a re-measurement', () => {
    expect(change('heritage.area', 100, 250)).toBe('Boundary grew ×2.5. An extension, or a correction.');
    expect(change('heritage.area', 250, 100)).toBe('Boundary shrank ×2.5. An extension, or a correction.');
    expect(change('heritage.area', 1476300, 1476999)).toBe('Re-measured. Same boundary.');
    // Arriving: the row already says "new", and a sentence would repeat it.
    expect(change('heritage.area', null, 3.04)).toBeNull();
  });

  it('reads a credit arriving as readers seeing the picture uncredited, and tells a renamed author from another file', () => {
    const brigas = {
      author: 'Graciela Gonzalez Brigas', license: '© UNESCO',
      detailsUrl: 'https://commons.wikimedia.org/wiki/File:Tehuacan.jpg',
    };
    expect(change('metadata.imageCredit', null, brigas)).toBe('Readers see the picture uncredited today.');
    // A credit has a row of its own only where no picture is proposed beside it
    // (`rowsFor`), so the same file page under another name is Commons
    // correcting its record — and another file page is another photograph.
    expect(change('metadata.imageCredit', brigas, { ...brigas, author: 'Someone Else' }))
      .toBe('The same file: Wikimedia Commons names its author differently now.');
    expect(change('metadata.imageCredit', brigas, { ...brigas, detailsUrl: 'https://commons.wikimedia.org/wiki/File:Other.jpg' }))
      .toBe('The credit of a different file — check the picture readers see is the one it is for.');
    expect(change('metadata.imageCredit', brigas, { ...brigas, license: 'CC BY 4.0' })).toBeNull();
  });

  it('says criteria arriving as what readers see, and a change as a likely correction', () => {
    expect(change('heritage.criteria', null, ['(i)', '(ii)'])).toBe('Readers see no criteria for this site today.');
    expect(change('heritage.criteria', ['(i)'], ['(i)', '(ii)'])).toBe('Criteria rarely change, so this is likely a correction in UNESCO’s data.');
  });

  it('has no sentence for a text a person simply rewrote', () => {
    expect(change('subtitle', 'a', 'b')).toBeNull();
    expect(change('name', 'a', 'b')).toBeNull();
  });

  it("names whose text a new description is, since only UNESCO's run proposes one (ADR-0149)", () => {
    expect(change('description', 'a', 'b')).toBe("The new text is UNESCO World Heritage Centre's, under CC BY-SA 4.0.");
  });

  it('credits no one for a description the row proposes to remove', () => {
    expect(change('description', 'a', null)).toBeNull();
    expect(change('description', 'a', '')).toBeNull();
  });

  it('knows which facts no reader surface shows, so a card can say what publishing changes', () => {
    // Measured against the expanded row, Discover's card and its detail panel: they read
    // the date, the badge, the two links, the picture and its credit — and nothing else.
    ['heritage.criteria', 'heritage.area', 'metadata.sitelinksCount', 'tags', 'metadata.someNewField']
      .forEach(field => expect(meaningOf(field).unseen, field).toBe(true));
    ['imageUrl', 'description', 'metadata.imageCredit', 'heritage.danger', 'heritage.listing', 'metadata.website']
      .forEach(field => expect(meaningOf(field).unseen, field).toBeUndefined());
  });

  it('marks the facts whose change is an event in the world, and only those', () => {
    const events = ['heritage.danger', 'heritage.listing', 'location'];
    events.forEach(field => expect(meaningOf(field).event, field).toBe(true));
    // An item arriving is the source's own id; only one replaced by another is an event (ADR-0129).
    expect(meaningOf('metadata.wikidataQid').event).toBe('replaced');
    ['name', 'description', 'heritage.criteria', 'metadata.imageCredit'].forEach(field => expect(meaningOf(field).event, field).toBeUndefined());
  });
});

describe('whom a place commemorates (#2144)', () => {
  // The Monument to Minin and Pozharsky (Q187531) depicts Dmitry Pozharsky (Q15756) and Kuzma Minin (Q469785).
  const POZHARSKY = { item: 'Q15756', label: 'Dmitry Pozharsky', articleUrl: 'https://en.wikipedia.org/wiki/Dmitry_Pozharsky' };
  const MININ = { item: 'Q469785', label: 'Kuzma Minin', articleUrl: null };
  const both = { via: 'depicts', subjects: [POZHARSKY, MININ] };

  it('names the subjects as the card does, each linked to its article where it has one', () => {
    expect(fieldLabel('subjects.commemorates')).toBe('commemorates');
    expect(said('subjects.commemorates', both)).toBe('Dmitry Pozharsky, Kuzma Minin');
    expect(screen.getByRole('link', { name: 'Dmitry Pozharsky' }).getAttribute('href')).toBe(POZHARSKY.articleUrl);
    expect(screen.queryByRole('link', { name: 'Kuzma Minin' })).toBeNull();
    // On a famous person's marker, as its card says it (ADR-0279).
    expect(said('subjects.commemorates', { via: 'curator', subjects: [{ ...POZHARSKY, acts: ['lived'], near: true }] })).toBe('Dmitry Pozharsky lived near here');
    expect(screen.getByRole('link', { name: 'Dmitry Pozharsky' })).toHaveAttribute('href', POZHARSKY.articleUrl);
  });

  it('says who a proposal adds and drops, and where the proposed names were read', () => {
    expect(change('subjects.commemorates', undefined, both))
      .toBe('Added: Dmitry Pozharsky, Kuzma Minin. Read from Wikidata’s “depicts”, someone the work shows.');
    expect(change('subjects.commemorates', both, { via: 'depicts', subjects: [POZHARSKY] })).toBe('Removed: Kuzma Minin. Read from Wikidata’s “depicts”, someone the work shows.');
    expect(change('subjects.commemorates', both, undefined)).toBe('Removed: Dmitry Pozharsky, Kuzma Minin.');
  });

  it('says a dedication read from the lead was named alike by two language models (#2472)', () => {
    // The Shaheed Minar in Dhaka (Q2425991) commemorates the Bengali language movement (Q1975418), which only its lead states.
    const movement = { item: 'Q1975418', label: 'Bengali language movement', articleUrl: 'https://en.wikipedia.org/wiki/Bengali_language_movement' };
    expect(change('subjects.commemorates', undefined, { via: 'lead', subjects: [movement] })).toBe('Added: Bengali language movement. '
      + 'Read from the lead of the place’s English Wikipedia article, where two language models both named the same linked article.');
  });

  it("says a curator's list is theirs, and reads their empty list as nobody named", () => {
    expect(change('subjects.commemorates', both, { via: 'curator', subjects: [MININ] }))
      .toBe('Removed: Dmitry Pozharsky. Listed by a curator.');
    expect(said('subjects.commemorates', { via: 'curator', subjects: [] })).toBe('nobody named');
    // A run proposing someone against the curator's "nobody": who it adds, and where it read them.
    expect(change('subjects.commemorates', { via: 'curator', subjects: [] }, { via: 'depicts', subjects: [MININ] }))
      .toBe('Added: Kuzma Minin. Read from Wikidata’s “depicts”, someone the work shows.');
  });

  it('is a fact readers see, so publishing it changes the card', () => {
    expect(meaningOf('subjects.commemorates').unseen).toBeUndefined();
  });

  it("says a curator's list of what a work depicts is theirs, and reads their empty list as no figure named (#2421)", () => {
    // Big Vishnu read "Depicts: Garuda"; the curator adds Vishnu, whom the statue shows riding him.
    const GARUDA = { item: 'Q188676', label: 'Garuda', articleUrl: 'https://en.wikipedia.org/wiki/Garuda' };
    const VISHNU = { item: 'Q11380', label: 'Vishnu', articleUrl: 'https://en.wikipedia.org/wiki/Vishnu' };
    expect(change('subjects.depicts', { via: 'main-subject', subjects: [GARUDA] }, { via: 'curator', subjects: [GARUDA, VISHNU] }))
      .toBe('Added: Vishnu. Listed by a curator.');
    expect(said('subjects.depicts', { via: 'curator', subjects: [] })).toBe('no figure named');
  });

  it('words the form a figure is shown in, and says when only that changed (#2485)', () => {
    // The Lady Godiva equestrian statue (Q17540305) depicts Lady Godiva (Q106077) as an equestrian.
    const GODIVA = { item: 'Q106077', label: 'Lady Godiva', articleUrl: null };
    const roled = { via: 'depicts', subjects: [{ ...GODIVA, role: 'equestrian' }] };
    expect(said('subjects.depicts', roled)).toBe('Lady Godiva as equestrian');
    expect(change('subjects.depicts', { via: 'depicts', subjects: [GODIVA] }, roled))
      .toBe('Shown now: Lady Godiva as equestrian. Read from Wikidata’s “depicts”, someone the work shows.');
    expect(change('subjects.depicts', roled, { via: 'curator', subjects: [GODIVA] })).toBe('Shown now: Lady Godiva, no longer as equestrian. Listed by a curator.');
  });
});
