import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../../../db/index.js';
import {
  fetchBroadPool, fetchClassPool, fetchEntityDetails, fetchEntityEdges, fetchMuseumClasses, fetchMuseumParts,
  fetchVenueStatements,
} from '../museum/queries.js';
import { fetchVenueHoldings, fetchWorksByIds } from '../museum/venueSideQueries.js';
import { fetchCommonsCategories, fetchSeriesVersions, fetchWorkCopies } from '../museum/seriesVersionQueries.js';
import { closedForGood } from './museum.js';
import { subsetOnlyDoor } from './reader.js';

/**
 * Art Museums' questions answered from the local subset (#1460), against
 * PostgreSQL, through the fetchers the pipeline calls with the run's subset
 * door, which fails any question that reaches SPARQL. Fixture rows on real
 * items: the Mona Lisa (Q12418), a painting by Leonardo (Q762), is in the
 * Louvre's (Q19675) collection and stands in it, once stood in the Louvre
 * Palace (Q1075988) by an ended statement and stands there by one whose end
 * time is no value, and carries a deprecated location and an unknown one;
 * the Louvre is a museum with a point, part of the palace; Frick Madison
 * (Q105979668), an art museum with a point, is part of the Frick Collection
 * (Q682827) by a statement with no qualifiers and closed in 2024; Windsor
 * Castle (Q42646) is part of the Royal Collection (Q1459037) and typed a
 * historic house museum (Q2087181) alone, a class Wikidata makes an instance
 * of museum rather than a subclass.
 */

const door = subsetOnlyDoor();
const run = { sparql: door, phase: () => {}, step: async () => {} };
const LOUVRE = 'Q19675';
const MONA_LISA = 'Q12418';
const LEONARDO = 'Q762';
/** A maker with no label in the reading languages, whose one article is titled the way its wiki files a person (#3164). */
const UNLABELLED_MAKER = 'Q100000031';
const MUSEUM = 'Q33506';
const PAINTING = 'Q3305213';
const PALACE = 'Q1075988';
const FRANCE = 'Q142';
const FRICK = 'Q682827';
const FRICK_MADISON = 'Q105979668';
const ART_MUSEUM = 'Q207694';
const ROYAL_COLLECTION = 'Q1459037';
const WINDSOR = 'Q42646';
const HISTORIC_HOUSE_MUSEUM = 'Q2087181';

const statement = (id: string, value: unknown, extra: Record<string, unknown> = {}) => ({ id, value, ...extra });
const point = (latitude: number, longitude: number) => ({
  latitude, longitude, altitude: null, precision: 0.0001, globe: 'http://www.wikidata.org/entity/Q2',
});
const ENDED = { P582: [{ time: '+1800-00-00T00:00:00Z' }] };
/** An end time of no value, which WDQS writes as no `pq:P582` triple: the statement still holds. */
const OPEN_ENDED = { P582: [{ novalue: true }] };
/** Applies to part (`P518`): a part of the work, a synthetic item. */
const FOR_A_PART = { P518: ['Q100000032'] };

const ENTITIES: Array<[string, number, Record<string, unknown>]> = [
  [LOUVRE, 180, {
    claims: {
      P31: [statement('L1', MUSEUM)],
      P625: [statement('L2', point(48.861, 2.3358))],
      P18: [statement('L3', 'Louvre Museum Wikimedia Commons.jpg')],
      P856: [statement('L5', 'https://www.louvre.fr/')],
      P361: [statement('L6', PALACE)],
    },
    sitelinks: { enwiki: 'Louvre', frwiki: 'Musée du Louvre' },
  }],
  [MONA_LISA, 150, {
    claims: {
      P31: [statement('M1', PAINTING)],
      // A statement for a part of the work (#3168): read as applying to it alone.
      P195: [statement('M2', LOUVRE, { rank: 'preferred' }), statement('M13', PALACE, { qualifiers: FOR_A_PART })],
      P276: [
        // A part of no value names no part: the statement applies to the whole work.
        statement('M3', LOUVRE, { qualifiers: { P518: [{ novalue: true }] } }), statement('M4', PALACE, { qualifiers: ENDED }),
        statement('M5', FRANCE, { rank: 'deprecated' }), statement('M6', { somevalue: true }),
        statement('M11', PALACE, { qualifiers: OPEN_ENDED }),
      ],
      P170: [statement('M7', LEONARDO), statement('M8', { somevalue: true }), statement('M12', UNLABELLED_MAKER)],
      P18: [statement('M9', 'Mona Lisa.jpg')],
      P571: [statement('M10', { time: '+1503-00-00T00:00:00Z', precision: 9 })],
    },
    sitelinks: { enwiki: 'Mona Lisa' },
  }],
  [PALACE, 60, { claims: {}, sitelinks: {} }],
  [UNLABELLED_MAKER, 1, { claims: {}, sitelinks: { ruwiki: 'Репин, Илья Ефимович' } }],
  [FRICK, 40, { claims: { P31: [statement('F1', ART_MUSEUM)], P625: [statement('F2', point(40.7711, -73.9672))] }, sitelinks: {} }],
  [FRICK_MADISON, 1, {
    claims: {
      P31: [statement('K1', ART_MUSEUM)],
      P625: [statement('K2', point(40.7734, -73.9638))],
      P576: [statement('K3', { time: '+2024-00-00T00:00:00Z', precision: 9 })],
      P361: [statement('K4', FRICK)],
    },
    sitelinks: {},
  }],
  [WINDSOR, 85, {
    claims: {
      P31: [statement('W1', HISTORIC_HOUSE_MUSEUM)],
      P625: [statement('W2', point(51.483889, -0.604444))],
      P361: [statement('W3', ROYAL_COLLECTION)],
    },
    sitelinks: {},
  }],
];

/** Every Wikipedia edition counted, so each item clears the pool's floor of ten. */
const EDITIONS = ['en', 'fr', 'de', 'es', 'it', 'nl', 'pt', 'ru', 'ja', 'zh', 'ar', 'pl'];

beforeAll(async () => {
  await pool.query('TRUNCATE wikidata_entities, wikidata_claims, wikidata_labels, wikidata_sitelinks');
  for (const [id, sitelinks, body] of ENTITIES) {
    await pool.query('INSERT INTO wikidata_entities (id, sitelink_count, entity) VALUES ($1, $2, $3)',
      [id, sitelinks, JSON.stringify({ id, labels: {}, descriptions: {}, ...body })]);
  }
  await pool.query(
    `INSERT INTO wikidata_claims (subject, property, statement_id, rank, value_item, value, qualifiers) VALUES
       ($1, 'P31', 'L1', 0, $2, NULL, NULL), ($1, 'P361', 'L6', 0, $3, NULL, NULL),
       ($4, 'P31', 'M1', 0, $5, NULL, NULL), ($4, 'P195', 'M2', 1, $1, NULL, NULL),
       ($4, 'P276', 'M3', 0, $1, NULL, NULL), ($4, 'P276', 'M4', 0, $3, NULL, $6),
       ($4, 'P276', 'M5', -1, $7, NULL, NULL), ($4, 'P276', 'M11', 0, $3, NULL, $8),
       ($9, 'P279', 'C1', 0, $2, NULL, NULL), ($10, 'P31', 'F1', 0, $9, NULL, NULL),
       ($11, 'P31', 'K1', 0, $9, NULL, NULL), ($11, 'P361', 'K4', 0, $10, NULL, NULL),
       ($12, 'P31', 'H1', 0, $2, NULL, NULL), ($13, 'P31', 'W1', 0, $12, NULL, NULL),
       ($13, 'P361', 'W3', 0, $14, NULL, NULL)`,
    [LOUVRE, MUSEUM, PALACE, MONA_LISA, PAINTING, JSON.stringify(ENDED), FRANCE, JSON.stringify(OPEN_ENDED),
      ART_MUSEUM, FRICK, FRICK_MADISON, HISTORIC_HOUSE_MUSEUM, WINDSOR, ROYAL_COLLECTION],
  );
  for (const id of [LOUVRE, MONA_LISA]) {
    for (const language of EDITIONS) {
      await pool.query('INSERT INTO wikidata_sitelinks (id, site, title) VALUES ($1, $2, $3)', [id, `${language}wiki`, id]);
    }
  }
  await pool.query('INSERT INTO wikidata_sitelinks (id, site, title) VALUES ($1, $2, $3)', [MONA_LISA, 'commonswiki', 'Mona Lisa']);
  // A maker's article title is no maker's name: the work names its makers by their labels alone (#3164).
  await pool.query('INSERT INTO wikidata_sitelinks (id, site, title) VALUES ($1, $2, $3)', [UNLABELLED_MAKER, 'ruwiki', 'Репин, Илья Ефимович']);
  await pool.query(
    `INSERT INTO wikidata_labels (id, language, label, description) VALUES
       ($1, 'en', 'Louvre', 'art museum in Paris'), ($2, 'en', 'France', NULL), ($3, 'it', 'Leonardo da Vinci', NULL),
       ($4, 'en', 'Mona Lisa', NULL), ($5, 'en', 'painting', NULL)`,
    [LOUVRE, FRANCE, LEONARDO, MONA_LISA, PAINTING],
  );
});

afterAll(async () => {
  await pool.query('TRUNCATE wikidata_entities, wikidata_claims, wikidata_labels, wikidata_sitelinks');
  await pool.end();
});

const MADE = { year: 1503, month: null, day: null, span: null, circa: false };
const PICTURE = 'http://commons.wikimedia.org/wiki/Special:FilePath/Mona%20Lisa.jpg';
const monaLisaRow = {
  qid: MONA_LISA, label: 'Mona Lisa', sitelinks: EDITIONS.length, creators: ['Leonardo da Vinci'], made: MADE,
  imageUrl: PICTURE, type: 'painting', typeQid: PAINTING, stated: { imageUrl: [PICTURE], made: [MADE] },
};

describe('Art Museums read from the subset (#1460)', () => {
  it('names the versions of a series from either side, at best rank (#1733)', async () => {
    const [dance, danceI, danceII, outranked, wrong, bedroom] = ['Q164517', 'Q19883545', 'Q21244925', 'Q100000041', 'Q100000042', 'Q724377'];
    // Dance names Dance (I), which names it back, and Dance II names Dance alone.
    await pool.query(
      `INSERT INTO wikidata_claims (subject, property, statement_id, rank, value_item, value, qualifiers) VALUES
         ($1, 'P527', 'S1', 0, $2, NULL, NULL), ($2, 'P361', 'S2', 0, $1, NULL, NULL), ($3, 'P361', 'S3', 0, $1, NULL, NULL),
         ($4, 'P361', 'S4', 0, $1, NULL, NULL), ($4, 'P361', 'S5', 1, $6, NULL, NULL),
         ($5, 'P361', 'S6', -1, $1, NULL, NULL), ($1, 'P527', 'S7', 0, NULL, '{"somevalue": true}', NULL)`,
      [dance, danceI, danceII, outranked, wrong, bedroom],
    );
    try {
      expect(await fetchSeriesVersions(door, [dance, bedroom, MONA_LISA])).toEqual(new Map([[dance, [danceI, danceII]], [bedroom, [outranked]]]));
    } finally {
      await pool.query("DELETE FROM wikidata_claims WHERE statement_id = ANY('{S1,S2,S3,S4,S5,S6,S7}')");
    }
  });

  it('names what each museum holds of a print, the museum\'s own picture first and at any rank that stands (#1733)', async () => {
    const [wave, met, lacma, rijks, chicago] = ['Q252485', 'Q28912605', 'Q28924776', 'Q190804', 'Q239303'];
    const [METROPOLITAN, LACMA] = ['Q160236', 'Q1641836'];
    const file = (name: string) => `http://commons.wikimedia.org/wiki/Special:FilePath/${name}.jpg`;
    const keep = (id: string, claims: Record<string, unknown>) => pool.query(
      'INSERT INTO wikidata_entities (id, sitelink_count, entity) VALUES ($1, 1, $2)', [id, JSON.stringify({ id, labels: {}, descriptions: {}, claims })]);
    try {
      await keep(wave, {
        P195: [statement('W1', METROPOLITAN, { rank: 'preferred' }), statement('W2', rijks, { qualifiers: { P18: ['Rijks.jpg'] } }),
          statement('W3', chicago, { qualifiers: { P18: ['Sold.jpg'], ...ENDED } })],
        P18: [statement('W4', 'Library.jpg', { rank: 'preferred' }), statement('W5', 'Chicago.jpg', { qualifiers: { P195: [chicago] } }),
          statement('W6', 'Wrong.jpg', { rank: 'deprecated', qualifiers: { P195: [chicago] } })],
        P527: [statement('W7', met, { qualifiers: { P195: [METROPOLITAN] } })],
      });
      await keep(met, { P195: [statement('W8', METROPOLITAN), statement('W9', chicago)], P18: [statement('W10', 'Met.jpg')] });
      await keep(lacma, { P276: [statement('W11', LACMA)], P373: [statement('W13', 'The Great Wave (LACMA)')] });
      await pool.query(
        `INSERT INTO wikidata_claims (subject, property, statement_id, rank, value_item, value, qualifiers) VALUES
           ($1, 'P527', 'W7', 0, $2, NULL, NULL), ($3, 'P361', 'W12', 0, $1, NULL, NULL)`, [wave, met, lacma]);
      expect(await fetchCommonsCategories(door, [lacma, met])).toEqual(new Map([[lacma, 'The Great Wave (LACMA)']]));
      expect(await fetchWorkCopies(door, [wave, MONA_LISA])).toEqual([
        { work: wave, venue: rijks, item: null, imageUrl: file('Rijks') },
        { work: wave, venue: chicago, item: null, imageUrl: file('Chicago') },
        { work: wave, venue: METROPOLITAN, item: met, imageUrl: file('Met'), named: true },
        { work: wave, venue: chicago, item: met, imageUrl: file('Met'), named: false },
        { work: wave, venue: LACMA, item: lacma, imageUrl: null, named: false },
      ]);
    } finally {
      await pool.query("DELETE FROM wikidata_claims WHERE statement_id = ANY('{W7,W12}')");
      await pool.query('DELETE FROM wikidata_entities WHERE id = ANY($1)', [[wave, met, lacma]]);
    }
  });

  it('marks a maker held by attribution, and leaves out one whose attribution was taken back (ADR-0320)', async () => {
    const creator = (qualifiers: Record<string, string[]>) => JSON.stringify([statement('M7', LEONARDO, { qualifiers })]);
    const read = async (creators: string) => {
      await pool.query(`UPDATE wikidata_entities SET entity = jsonb_set(entity, '{claims,P170}', $2::jsonb) WHERE id = $1`, [MONA_LISA, creators]);
      const [work] = await fetchClassPool(door, [PAINTING]);
      return [work.creators, work.attributedCreators];
    };
    const { rows: [{ creators: stored }] } = await pool.query<{ creators: string }>(
      `SELECT entity->'claims'->>'P170' AS creators FROM wikidata_entities WHERE id = $1`, [MONA_LISA]);
    try {
      expect(await read(creator({ P5102: ['Q230768'] }))).toEqual([['Leonardo da Vinci'], ['Leonardo da Vinci']]);
      expect(await read(creator({ P1480: ['Q18122778'] }))).toEqual([['Leonardo da Vinci'], ['Leonardo da Vinci']]);
      expect(await read(creator({ P1480: ['Q230768'], P5102: ['Q70918737'] }))).toEqual([[], undefined]);
    } finally {
      await read(stored);
    }
  });

  it('pools the works of a broad root and of narrow classes, held to Wikipedia editions', async () => {
    // A pool row carries every class the item is, for a gather several kinds share
    // (`PoolWork.classes`, #1821): labelled where a narrow question asked it, and not
    // by a broad root's question, which types its works by the root's own word.
    expect(await fetchBroadPool(run, { qid: PAINTING, type: 'painting' }))
      .toEqual([{ ...monaLisaRow, classes: [{ qid: PAINTING, label: null }] }]);
    expect(await fetchClassPool(door, [PAINTING]))
      .toEqual([{ ...monaLisaRow, classes: [{ qid: PAINTING, label: 'painting' }] }]);
    // A class no kept item is an instance of pools nothing; the Louvre, an instance of museum, pools as a live run would.
    expect(await fetchClassPool(door, [FRANCE])).toEqual([]);
  });

  it('reads where a work says and said it is: an ended statement with its end, no deprecated one, an unknown one with no venue', async () => {
    // A statement's own dates are what a link's periods are read from (#2622);
    // placement keeps only the ones that still stand.
    const held = (statement: string, until: number | null = null) => ({
      statement, from: null, causes: [],
      until: until === null ? null : { year: until, month: null, day: null, span: null, circa: false },
    });
    expect(await fetchVenueStatements(door, [MONA_LISA])).toEqual([
      { work: MONA_LISA, venue: LOUVRE, property: 'P195', rank: 'preferred', ended: false, held: held('M2') },
      { work: MONA_LISA, venue: PALACE, property: 'P195', rank: 'normal', ended: false, forAPart: true, held: held('M13') },
      { work: MONA_LISA, venue: LOUVRE, property: 'P276', rank: 'normal', ended: false, held: held('M3') },
      { work: MONA_LISA, venue: PALACE, property: 'P276', rank: 'normal', ended: true, held: held('M4', 1800) },
      { work: MONA_LISA, venue: null, property: 'P276', rank: 'normal', ended: false, held: held('M6') },
      { work: MONA_LISA, venue: PALACE, property: 'P276', rank: 'normal', ended: false, held: held('M11') },
    ]);
  });

  it('reads a candidate venue\'s details, its edges, and the museums an entity counts among its parts', async () => {
    expect((await fetchEntityDetails(door, [LOUVRE])).get(LOUVRE)).toEqual({
      qid: LOUVRE, label: 'Louvre', description: 'art museum in Paris', lat: 48.861, lon: 2.3358,
      imageUrl: 'http://commons.wikimedia.org/wiki/Special:FilePath/Louvre%20Museum%20Wikimedia%20Commons.jpg',
      stated: {
        imageUrl: ['http://commons.wikimedia.org/wiki/Special:FilePath/Louvre%20Museum%20Wikimedia%20Commons.jpg'], website: ['https://www.louvre.fr/'],
      },
      website: 'https://www.louvre.fr/', articleUrl: 'https://en.wikipedia.org/wiki/Louvre', sitelinks: EDITIONS.length,
    });
    expect((await fetchEntityEdges(door, [LOUVRE])).get(LOUVRE)).toEqual({ classes: [MUSEUM], parents: [PALACE], locations: [] });
    // The Louvre names the palace as its whole by a statement with no qualifiers, which the claims
    // table stores as NULL: it stands. Frick Madison names the Frick the same way and closed for good:
    // a house the whole has closed is no part (#1617).
    expect((await fetchMuseumParts(door, [PALACE])).get(PALACE)).toEqual([{ qid: LOUVRE, lat: 48.861, lon: 2.3358 }]);
    expect((await fetchMuseumParts(door, [FRICK])).get(FRICK)).toEqual([]);
  });

  it('reads a historic house museum as a museum class and a house of its whole, though no P279 reaches museum', async () => {
    // Wikidata types the class an instance of museum: the tree under museum
    // misses it, and the rule's own root reaches it (MUSEUM_CLASS_ROOTS).
    const classes = await fetchMuseumClasses(door);
    expect(classes).toContain(HISTORIC_HOUSE_MUSEUM);
    expect(classes).toContain(ART_MUSEUM);
    expect((await fetchMuseumParts(door, [ROYAL_COLLECTION])).get(ROYAL_COLLECTION))
      .toEqual([{ qid: WINDSOR, lat: 51.483889, lon: -0.604444 }]);
  });

  it('reads what a venue holds by a statement that still holds, and an object asked for by id', async () => {
    const holdings = await fetchVenueHoldings(door, [LOUVRE, PALACE], 10);
    expect(holdings.map(({ work, venue, property }) => `${work} ${venue} ${property}`).sort()).toEqual([
      `${MONA_LISA} ${LOUVRE} P195`, `${MONA_LISA} ${LOUVRE} P276`, `${MONA_LISA} ${PALACE} P276`,
    ].sort());
    const details = (await fetchWorksByIds(door, [MONA_LISA])).get(MONA_LISA);
    expect(details?.work).toEqual(monaLisaRow);
    expect([...details!.classes]).toEqual([[PAINTING, 'painting']]);
  });

  it('reads a house as closed for good by an end no start follows, an end of unknown value included', () => {
    const at = (id: string, time: string) => ({ id, value: { time } });
    // Frick Madison: dissolved in 2024, no start after it.
    expect(closedForGood({ P576: [at('D1', '+2024-03-03T00:00:00Z')] })).toBe(true);
    // The official closure alone (Platt Hall) counts as the end.
    expect(closedForGood({ P3999: [at('D2', '+2003-05-00T00:00:00Z')] })).toBe(true);
    // A start before the end does not reopen it; one after does: a house again.
    expect(closedForGood({ P576: [at('D3', '+2024-03-03T00:00:00Z')], P571: [at('D4', '+1793-00-00T00:00:00Z')] })).toBe(true);
    expect(closedForGood({ P576: [at('D5', '+1793-00-00T00:00:00Z')], P1619: [at('D6', '+2003-05-00T00:00:00Z')] })).toBe(false);
    expect(closedForGood({ P576: [{ id: 'D7', value: { somevalue: true } }] })).toBe(true);
    expect(closedForGood({ P576: [{ id: 'D8', value: { novalue: true } }] })).toBe(false);
    expect(closedForGood({})).toBe(false);
  });
});
