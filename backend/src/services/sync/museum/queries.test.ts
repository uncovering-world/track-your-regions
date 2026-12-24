/**
 * What the pool parse makes of an answer that names a work more than once.
 *
 * The query carries five OPTIONALs, so a work with two creators and two images
 * arrives four times; a parse keeping whichever row came first loses a maker,
 * which is a one-name-per-work attribution (#720).
 * `parsePool` is private, so the questions are asked through `fetchClassPool`,
 * which is the whole of what it does with one answer.
 */

import { describe, it, expect } from 'vitest';
import { fetchClassPool, fetchEntityEdges, fetchMuseumParts, fetchVenueStatements } from './queries.js';
import { standing } from '../wikidataQueries.js';
import type { SparqlFn } from '../wikidataQueries.js';
import type { SparqlBinding } from '../wikidataUtils.js';
import { answeringWith } from '../wikipediaEditionsFixture.js';

const ENTITY = 'http://www.wikidata.org/entity/';
/** How the query service spells Wikidata's *unknown value*: a skolem node, not an entity. */
const UNKNOWN = 'http://www.wikidata.org/.well-known/genid/8d8c7b3f4a1e';
const RANK = 'http://wikiba.se/ontology#';

/** One row of the pool answer, with only the columns a case is about. */
function row(
  qid: string, label: string, creator?: { qid?: string; label: string }, img?: string,
): SparqlBinding {
  const binding: SparqlBinding = {
    w: { value: `${ENTITY}${qid}` },
    wLabel: { value: label },
    sl: { value: '30' },
    cls: { value: `${ENTITY}Q3305213` },
    clsLabel: { value: 'painting' },
  };
  if (creator) {
    binding.creatorLabel = { value: creator.label };
    if (creator.qid) binding.creator = { value: `${ENTITY}${creator.qid}` };
  }
  if (img) binding.img = { value: img };
  return binding;
}

/** One canned answer, and the recount every fetcher now asks answered from its own counts. */
function answering(rows: SparqlBinding[]): SparqlFn {
  return answeringWith(rows);
}

describe('the pool parse', () => {
  it('keeps every creator a work names, in the order of the rows it was handed', async () => {
    // The contract is the rows' order and nothing more. It is deliberately *not*
    // the source's order: the banded pool answers in reverse of Wikidata's own
    // (ADR-0040), so what this pins is that the parse adds nothing of its own —
    // no sorting, no reversing — and leaves the ordering question to a curator.
    const pool = await fetchClassPool(answering([
      row('Q2666439', 'Morning in a Pine Forest', { qid: 'Q159905', label: 'Ivan Shishkin' }),
      row('Q2666439', 'Morning in a Pine Forest', { qid: 'Q551563', label: 'Konstantin Savitsky' }),
    ]), ['Q3305213']);

    expect(pool).toHaveLength(1);
    expect(pool[0].creators).toEqual(['Ivan Shishkin', 'Konstantin Savitsky']);
  });

  it('keeps one picture of a work whatever order its rows arrive in (#1246)', async () => {
    for (const images of [['b.jpg', 'a.jpg'], ['a.jpg', 'b.jpg']]) {
      const pool = await fetchClassPool(answering(
        images.map(img => row('Q12418', 'Mona Lisa', { qid: 'Q762', label: 'Leonardo da Vinci' }, img)),
      ), ['Q3305213']);
      expect(pool[0].imageUrl).toBe('a.jpg');
    }
  });

  it('keeps the six of the Moon Museum rather than the first of them', async () => {
    const makers = [
      'Andy Warhol', 'Claes Oldenburg', 'Robert Rauschenberg',
      'John Chamberlain', 'Forrest Myers', 'David Novros',
    ];
    const pool = await fetchClassPool(answering(
      makers.map((label, i) => row('Q3988385', 'Moon Museum', { qid: `Q90000${i}`, label })),
    ), ['Q3305213']);

    expect(pool[0].creators).toEqual(makers);
  });

  it('counts one creator once however many rows carry it', async () => {
    // Two images and two creators is four rows, and the same two people.
    const pool = await fetchClassPool(answering([
      row('Q465762', 'Laocoön', { qid: 'Q311243', label: 'Athanadoros' }, 'a.jpg'),
      row('Q465762', 'Laocoön', { qid: 'Q380704', label: 'Polydoros' }, 'a.jpg'),
      row('Q465762', 'Laocoön', { qid: 'Q311243', label: 'Athanadoros' }, 'b.jpg'),
      row('Q465762', 'Laocoön', { qid: 'Q380704', label: 'Polydoros' }, 'b.jpg'),
    ]), ['Q3305213']);

    expect(pool[0].creators).toEqual(['Athanadoros', 'Polydoros']);
    // The first row still fixes everything single-valued, as it always did.
    expect(pool[0].imageUrl).toBe('a.jpg');
  });

  it('counts one person once when the source names them under two entities', async () => {
    // Q2415079, *The Washington Family*: two `P170` statements, both Edward
    // Savage. Deduping by entity alone would put him on the card twice.
    const pool = await fetchClassPool(answering([
      row('Q2415079', 'The Washington Family', { qid: 'Q1290173', label: 'Edward Savage' }),
      row('Q2415079', 'The Washington Family', { qid: 'Q5343095', label: 'Edward  Savage' }),
    ]), ['Q3305213']);

    expect(pool[0].creators).toEqual(['Edward Savage']);
  });

  it('gathers what a statement says of itself across the rows that repeat it (ADR-0320)', async () => {
    const goya = (nature?: string): SparqlBinding => ({
      ...row('Q2413468', 'The Colossus', { qid: 'Q5432', label: 'Francisco Goya' }),
      creatorStatement: { value: 's1' }, ...(nature ? { creatorNature: { value: `${ENTITY}${nature}` } } : {}),
    });
    const [attributed] = await fetchClassPool(answering([goya('Q230768')]), ['Q3305213']);
    expect(attributed).toMatchObject({ creators: ['Francisco Goya'], attributedCreators: ['Francisco Goya'] });
    // A doubt in one row and its withdrawal in the next are one statement's.
    const [takenBack] = await fetchClassPool(answering([goya('Q230768'), goya('Q70918737')]), ['Q3305213']);
    expect(takenBack.creators).toEqual([]);
    const [certain] = await fetchClassPool(answering([goya()]), ['Q3305213']);
    expect(certain).toMatchObject({ creators: ['Francisco Goya'] });
    expect(certain.attributedCreators).toBeUndefined();
  });

  it('asks for the best-ranked creator statements with what says how sure they are', async () => {
    let sent = '';
    await fetchClassPool(async (query) => { sent = query; return []; }, ['Q3305213']);
    expect(sent).toMatch(/SELECT[^{]*\?creatorStatement \?creator \?creatorLabel \?creatorNature/);
    expect(sent).toContain('?w p:P170 ?creatorStatement . ?creatorStatement a wikibase:BestRank ; ps:P170 ?creator .');
    expect(sent).toContain('OPTIONAL { ?creatorStatement pq:P5102|pq:P1480 ?creatorNature }');
  });

  it('names nobody where the label service answered with a bare entity id', async () => {
    // The same shape `typeOf` drops for a class: a QID is not a name, and it
    // would read as one on a card.
    const pool = await fetchClassPool(answering([
      row('Q1', 'A work', { qid: 'Q2', label: 'Q2' }),
    ]), ['Q3305213']);

    expect(pool[0].creators).toEqual([]);
  });

  it('leaves a work with no creator with an empty list, not a hole', async () => {
    const pool = await fetchClassPool(answering([row('Q1', 'An anonymous work')]), ['Q3305213']);
    expect(pool[0].creators).toEqual([]);
  });

  it('asks the source for the creator entity, not only its label', async () => {
    // Without `?creator` in the SELECT there is nothing to tell two people with
    // one name apart by, and the dedupe above would be label-only.
    let sent = '';
    await fetchClassPool(async (query) => { sent = query; return []; }, ['Q3305213']);
    expect(sent).toContain('?creator ?creatorLabel');
  });
});

describe("a work's made date read live (#2564, #2651)", () => {
  // The Lion Capital of Ashoka (Q3595955) states an inception of -0250, 250 BC,
  // to the year; the query service numbers that year astronomically, -249.
  const lionCapital = (precision: string, circa = false) => ({
    ...row('Q3595955', 'Lion Capital of Ashoka'), inception: { value: '-0249-01-01T00:00:00Z' },
    inceptionPrecision: { value: precision },
    ...(circa ? { inceptionCirca: { value: 'http://www.wikidata.org/entity/Q5727902' } } : {}),
  });

  it('reads a BC year given to the year in the item\'s own numbering', async () => {
    const [work] = await fetchClassPool(answering([lionCapital('9')]), ['Q3305213']);
    expect(work.made).toEqual({ year: -250, month: null, day: null, span: null, circa: false });
  });

  it('keeps a BC date given to the century as the service gave it, as a century', async () => {
    const [work] = await fetchClassPool(answering([lionCapital('7')]), ['Q3305213']);
    expect(work.made).toEqual({ year: -249, month: null, day: null, span: 'century', circa: false });
  });

  it('says about where the statement says circa', async () => {
    const [work] = await fetchClassPool(answering([lionCapital('9', true)]), ['Q3305213']);
    expect(work.made).toMatchObject({ year: -250, circa: true });
  });

  it('reads the Mona Lisa as Wikidata states it, 1503 to the decade, and a work nobody dates as none', async () => {
    const [mona, undated] = await fetchClassPool(answering([
      { ...row('Q12418', 'Mona Lisa'), inception: { value: '1503-01-01T00:00:00Z' }, inceptionPrecision: { value: '8' } },
      row('Q1', 'Undated'),
    ]), ['Q3305213']);
    expect(mona.made).toEqual({ year: 1503, month: null, day: null, span: 'decade', circa: false });
    expect(undated.made).toBeNull();
  });

  it('reads an inception from the earliest date alone that bounds it, about 1503 (#2724)', async () => {
    const [mona] = await fetchClassPool(answering([{
      ...row('Q12418', 'Mona Lisa'), inception: { value: '1503-01-01T00:00:00Z' }, inceptionPrecision: { value: '8' },
      inceptionEarliest: { value: '1503-01-01T00:00:00Z' }, inceptionEarliestPrecision: { value: '9' },
    }]), ['Q3305213']);
    expect(mona.made).toEqual({ year: 1503, month: null, day: null, span: null, circa: true });
  });

  it('reads the range an inception gives as the subset reads it, across its rows (#3354)', async () => {
    const said = (last: string) => ({
      ...row('Q128910', 'The Last Supper'), inception: { value: '1490-01-01T00:00:00Z' }, inceptionPrecision: { value: '8' },
      inceptionStart: { value: '1494-01-01T00:00:00Z' }, inceptionStartPrecision: { value: '9' },
      inceptionEnd: { value: last }, inceptionEndPrecision: { value: '9' },
    });
    const [supper] = await fetchClassPool(answering([said('1497-01-01T00:00:00Z'), said('1498-01-01T00:00:00Z')]), ['Q3305213']);
    expect(supper.made).toMatchObject({ year: 1494, circa: false, until: { year: 1498, circa: false } });
  });

  it('reads an inception from its bound to the year whichever row the service sends first', async () => {
    const bound = (time: string, precision: string) => ({
      ...row('Q12418', 'Mona Lisa'), inception: { value: '1503-01-01T00:00:00Z' }, inceptionPrecision: { value: '8' },
      inceptionEarliest: { value: time }, inceptionEarliestPrecision: { value: precision },
    });
    const about1503 = { year: 1503, month: null, day: null, span: null, circa: true };
    const [later] = await fetchClassPool(answering([bound('1507-01-01T00:00:00Z', '9'), bound('1503-01-01T00:00:00Z', '9')]), ['Q3305213']);
    expect(later.made).toEqual(about1503);
    const [coarse] = await fetchClassPool(answering([bound('1500-01-01T00:00:00Z', '8'), bound('1503-01-01T00:00:00Z', '9')]), ['Q3305213']);
    expect(coarse.made).toEqual(about1503);
  });

  it('asks for the precision beside the best-ranked inception', async () => {
    const asked: string[] = [];
    await fetchClassPool((query) => { asked.push(query); return answering([])(query); }, ['Q3305213']);
    const pool = asked.find((query) => query.includes('?inceptionPrecision'));
    expect(pool).toMatch(/SELECT[^{]*\?inception \?inceptionPrecision \?inceptionCirca/);
    expect(pool).toContain('pq:P1480 ?inceptionCirca');
    for (const [property, name] of [['P1319', 'Earliest'], ['P1326', 'Latest'], ['P580', 'Start'], ['P582', 'End']]) {
      expect(pool).toMatch(new RegExp(`pqv:${property} \\[\\s+wikibase:timeValue \\?inception${name} ; wikibase:timePrecision \\?inception${name}Precision \\]`));
      expect(pool).toMatch(new RegExp(`SELECT[^{]*\\?inception${name} \\?inception${name}Precision`));
    }
    expect(pool).toContain('a wikibase:BestRank');
    expect(pool).toContain('wikibase:timePrecision ?inceptionPrecision');
  });
});

describe('the entity edges', () => {
  it('reads where an entity is located beside what it is part of', async () => {
    // The Egyptian Museum of Berlin is located in (P276) and part of (P361) the Neues Museum,
    // and part of the Staatliche Museen zu Berlin. The door rule needs the location: the Palace
    // Museum is located in the Forbidden City and part of nothing.
    const edges = await fetchEntityEdges(answering([
      { e: { value: `${ENTITY}Q254156` }, cls: { value: `${ENTITY}Q1229164` } },
      { e: { value: `${ENTITY}Q254156` }, parent: { value: `${ENTITY}Q157316` } },
      { e: { value: `${ENTITY}Q254156` }, parent: { value: `${ENTITY}Q700216` } },
      { e: { value: `${ENTITY}Q254156` }, loc: { value: `${ENTITY}Q157316` } },
    ]), ['Q254156']);

    expect(edges.get('Q254156')).toEqual({
      classes: ['Q1229164'], parents: ['Q157316', 'Q700216'], locations: ['Q157316'],
    });
  });

  it('reads the location edge statement by statement, as a work\'s venue and the public-art facts are read', async () => {
    // A container's P276 carrying an end time (pq:P582) is a building it has left, and is
    // dropped — but per statement, not per value: a collection that left a building and came
    // back has an ended and a standing statement with the same value, and keeps the building.
    // One phrasing for the question across the importers (`standing`, #812), best-ranked the
    // way the truthy value was.
    let sent = '';
    await fetchEntityEdges(async (query) => { sent = query; return []; }, ['Q254156']);
    const flat = sent.replace(/\s+/g, ' ');
    expect(flat).toContain(
      '?e p:P276 ?st276 . ?st276 a wikibase:BestRank ; ps:P276 ?loc . FILTER NOT EXISTS { ?st276 pq:P582 ?ended }',
    );
    expect(flat).toContain(standing('?e', 'P276', '?loc').replace(/\s+/g, ' '));
    // The per-value filter is gone: it dropped a building a standing statement still names.
    expect(flat).not.toContain('?st ps:P276 ?loc ; pq:P582 ?ended');
    // Part-of is read unfiltered on purpose: an ended membership is a question for resolution.
    expect(flat).toContain('{ ?e wdt:P361 ?parent }');
  });
});

describe('the museum parts of a door candidate', () => {
  it('asks what an entity has and what names it as its whole, museums only, with where they stand', async () => {
    // The Staatliche Kunstsammlungen Dresden list the Grassi Museum in Leipzig
    // among their parts (P527); the Galleria Palatina names Palazzo Pitti as
    // the whole it is part of (P361). Either way the part must be a museum.
    let sent = '';
    const parts = await fetchMuseumParts(async (query) => {
      sent = query;
      return [
        { e: { value: `${ENTITY}Q653002` }, part: { value: `${ENTITY}Q876610` }, coord: { value: 'Point(12.3886 51.3369)' } },
        { e: { value: `${ENTITY}Q653002` }, part: { value: `${ENTITY}Q876610` }, coord: { value: 'Point(12.3886 51.3369)' } },
      ];
    }, ['Q653002', 'Q29286']);

    const flat = sent.replace(/\s+/g, ' ');
    expect(flat).toContain('ps:P527 ?part . FILTER NOT EXISTS { ?st527 pq:P582 ?ended } } UNION { ?part p:P361');
    expect(flat).toContain('FILTER NOT EXISTS { ?part wdt:P576|wdt:P3999 ?gone . FILTER NOT EXISTS { ?part wdt:P571|wdt:P1619 ?again . FILTER(?again > ?gone) } }');
    // A museum is of a class under museum or under a house museum class Wikidata's tree misses.
    expect(flat).toContain('VALUES ?museum { wd:Q33506 wd:Q112132542 wd:Q2087181 wd:Q5755620 } ?part wdt:P31/wdt:P279* ?museum ; wdt:P625 ?coord');
    // Once per part, and an entity asked about with none answers an empty list.
    expect(parts.get('Q653002')).toEqual([{ qid: 'Q876610', lat: 51.3369, lon: 12.3886 }]);
    expect(parts.get('Q29286')).toEqual([]);
  });
});

describe('the venue statements', () => {
  const statement = (
    work: string, rel: 'P195' | 'P276', venue: string, rank = 'Normal',
  ): SparqlBinding => ({
    w: { value: `${ENTITY}${work}` },
    rel: { value: rel },
    venue: { value: venue },
    rank: { value: `${RANK}${rank}Rank` },
  });

  it('keeps a statement whose value is unknown, as a venue of nobody', async () => {
    // The Concert: located in the Gardner until 18 March 1990, and since then at an
    // unknown value, preferred. Dropping the unknown value is how the older venue
    // came to stand (#868).
    const read = await fetchVenueStatements(answering([
      statement('Q1169395', 'P276', UNKNOWN, 'Preferred'),
      statement('Q1169395', 'P195', `${ENTITY}Q49135`),
    ]), ['Q1169395']);

    const undated = { statement: '', from: null, until: null, causes: [] };
    expect(read).toEqual([
      { work: 'Q1169395', venue: null, property: 'P276', rank: 'preferred', ended: false, held: undated },
      { work: 'Q1169395', venue: 'Q49135', property: 'P195', rank: 'normal', ended: false, held: undated },
    ]);
  });

  it('keeps an ended statement, dated, one statement however many rows its qualifiers make (#2622)', async () => {
    // The Concert's location in the Gardner: from 1892 to the theft, with an end
    // cause answered twice; the service names the statement `wds:Q1169395-…`.
    const st = { value: 'http://www.wikidata.org/entity/statement/Q1169395-5D3E0D4A' };
    const timed = (cause: string): SparqlBinding => ({
      ...statement('Q1169395', 'P276', `${ENTITY}Q49135`), st,
      from: { value: '1892-01-01T00:00:00Z' }, fromPrecision: { value: '9' },
      ended: { value: '1990-03-18T00:00:00Z' },
      until: { value: '1990-03-18T00:00:00Z' }, untilPrecision: { value: '11' },
      cause: { value: `${ENTITY}${cause}` },
    });
    const read = await fetchVenueStatements(answering([timed('Q2727213'), timed('Q2727213')]), ['Q1169395']);

    expect(read).toEqual([{
      work: 'Q1169395', venue: 'Q49135', property: 'P276', rank: 'normal', ended: true,
      held: {
        statement: 'Q1169395$5D3E0D4A',
        from: { year: 1892, month: null, day: null, span: null, circa: false },
        until: { year: 1990, month: 3, day: 18, span: null, circa: false },
        causes: ['Q2727213'],
      },
    }]);
  });

  it('marks a statement that applies to a part of the work (#3168)', async () => {
    // The Barbadori Altarpiece: the Uffizi holds its predella, the Louvre its panel.
    const read = await fetchVenueStatements(answering([
      { ...statement('Q3889196', 'P276', `${ENTITY}Q51252`), part: { value: `${ENTITY}Q1411766` } },
      statement('Q3889196', 'P276', `${ENTITY}Q19675`),
    ]), ['Q3889196']);

    expect(read.map(({ venue, forAPart }) => ({ venue, forAPart }))).toEqual([
      { venue: 'Q51252', forAPart: true },
      { venue: 'Q19675', forAPart: undefined },
    ]);
  });

  it('still drops a deprecated statement, unknown value or not', async () => {
    const read = await fetchVenueStatements(answering([
      statement('Q1169395', 'P276', UNKNOWN, 'Deprecated'),
      statement('Q1169395', 'P276', `${ENTITY}Q49135`, 'Deprecated'),
    ]), ['Q1169395']);

    expect(read).toEqual([]);
  });
});
