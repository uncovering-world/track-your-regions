import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../../../db/index.js';
import { fetchClassPool, fetchContainerFacts, fetchEntitiesByIds, fetchEntityFacts } from '../publicArt/queries.js';
import { fetchSubjectFacts } from '../publicArt/subjects.js';
import { fetchItemStatements } from '../publicArt/gardens.js';
import { subsetOnlyDoor } from './reader.js';
import { attachMakers } from '../places/attachMakers.js';
import type { GatheredPlaces } from '../places/gather.js';
import type { Maker } from '@tyr/shared/makers';

/**
 * Public Art's questions answered from the local subset (#1459), against
 * PostgreSQL, through the fetchers the pipeline calls with the run's subset
 * door, which fails any question that reaches SPARQL. Fixture rows on real
 * items: the Louvre (Q19675) is a museum with a point and a picture, the
 * Mona Lisa (Q12418) names it as its location and Leonardo (Q762) as its
 * maker, Room 325 (Q19119449) is in the Sully Wing (Q17309954), and the
 * Louvre Palace (Q1075988) once stood where a fixture says it no longer does.
 */

const door = subsetOnlyDoor();
const LOUVRE = 'Q19675';
const MONA_LISA = 'Q12418';
const KAILASH = 'Q229107';
const MOUNTAIN = 'Q8502';
const HINDUISM = 'Q9089';
const LISA_DEL_GIOCONDO = 'Q153032';
const PORTRAIT = 'Q134307';
const LEONARDO = 'Q762';
const THE_BUDDHA = 'Q9441';
const BUDDHISM = 'Q748';
const HUMAN = 'Q5';
const MUSEUM = 'Q33506';
const PAINTING = 'Q3305213';
const ROOM_325 = 'Q19119449';
const SULLY_WING = 'Q17309954';
const PALACE = 'Q1075988';
// Louise Bourgeois's Maman (Q180887), cast in Bilbao (Q8692), Ottawa (Q1930), London (Q84)
// and Tokyo's Minato (Q190088), each cast a P625 with its host as P518.
const MAMAN = 'Q180887';
const PEPLOS_KORE = 'Q492894';
const ACROPOLIS = 'Q131013';
const ACROPOLIS_MUSEUM = 'Q421084';
const CASTS: Array<[host: string, latitude: number, longitude: number]> = [
  ['Q8692', 43.269189, -2.932958], ['Q1930', 45.429333, -75.697277],
  ['Q84', 51.507694, -0.099333], ['Q190088', 35.6610104, 139.7296602],
];

const statement = (id: string, value: unknown, extra: Record<string, unknown> = {}) => ({ id, value, ...extra });
const point = (latitude: number, longitude: number) => ({
  latitude, longitude, altitude: null, precision: 0.0001, globe: 'http://www.wikidata.org/entity/Q2',
});

const ENTITIES: Array<[string, number, Record<string, unknown>]> = [
  [LOUVRE, 180, {
    claims: {
      P31: [statement('L1', MUSEUM)],
      P625: [statement('L2', point(48.861, 2.3358))],
      P18: [statement('L3', 'Louvre Museum Wikimedia Commons.jpg'), statement('L4', 'Abc Louvre.jpg', { rank: 'deprecated' })],
      P856: [statement('L6', 'https://www.louvre.fr/')],
      P571: [statement('L7', { time: '+1793-08-10T00:00:00Z' })],
    },
    sitelinks: { enwiki: 'Louvre', frwiki: 'Musée du Louvre' },
  }],
  [MONA_LISA, 150, {
    claims: {
      P31: [statement('M1', PAINTING)],
      P276: [statement('M2', LOUVRE), statement('M3', PALACE, { qualifiers: { P582: [{ time: '+1800-00-00T00:00:00Z' }] } })],
      P170: [statement('M4', LEONARDO), statement('M5', { somevalue: true })],
      // Whom it depicts and its genre, read from the entity like every other statement here.
      P180: [statement('M6', LISA_DEL_GIOCONDO)],
      P136: [statement('M7', PORTRAIT)],
    },
    sitelinks: { enwiki: 'Mona Lisa' },
  }],
  [ROOM_325, 0, { claims: { P276: [statement('R1', SULLY_WING)] }, sitelinks: {} }],
  // Found on the Acropolis and dated two ways, in the Acropolis Museum's collection (#2730).
  [PEPLOS_KORE, 40, {
    claims: {
      P189: [statement('P1', ACROPOLIS)],
      P195: [statement('P2', ACROPOLIS_MUSEUM)],
      P276: [statement('P3', ACROPOLIS)],
      P571: [statement('P4', { time: '-0530-00-00T00:00:00Z' }), statement('P5', { time: '-0540-00-00T00:00:00Z' })],
    },
    sitelinks: {},
  }],
  // The faiths a holy mountain is holy to (#1978).
  [KAILASH, 85, { claims: { P31: [statement('K1', MOUNTAIN)], P140: [statement('K2', HINDUISM), statement('K3', BUDDHISM)] }, sitelinks: {} }],
  [MAMAN, 30, {
    claims: {
      P625: [
        ...CASTS.map(([host, lat, lon], i) => statement(`X${i}`, point(lat, lon), { qualifiers: { P518: [host] } })),
        // Minato's point once more, rounded — the same cast written twice — and once
        // more at the precise point named for the park in it too: one cast under two
        // names (#880).
        statement('X9', point(35.66, 139.73), { qualifiers: { P518: ['Q190088'] } }),
        statement('X10', point(35.6610104, 139.7296602), { qualifiers: { P518: ['Q1071084', 'Q190088'] } }),
      ],
    },
    sitelinks: {},
  }],
  // A depicted person the scope keeps as a seed's subject (#1832), worshipped by Buddhism.
  [THE_BUDDHA, 200, {
    claims: { P31: [statement('B1', HUMAN)], P1049: [statement('B2', BUDDHISM)] },
    sitelinks: {},
  }],
];

beforeAll(async () => {
  await pool.query('TRUNCATE wikidata_entities, wikidata_claims, wikidata_labels, wikidata_sitelinks');
  for (const [id, sitelinks, body] of ENTITIES) {
    await pool.query('INSERT INTO wikidata_entities (id, sitelink_count, entity) VALUES ($1, $2, $3)',
      [id, sitelinks, JSON.stringify({ id, labels: {}, descriptions: {}, ...body })]);
  }
  await pool.query(
    `INSERT INTO wikidata_claims (subject, property, statement_id, rank, value_item, value) VALUES
       ($1, 'P31', 'L1', 0, $2, NULL), ($1, 'P625', 'L2', 0, NULL, $3), ($4, 'P31', 'M1', 0, $5, NULL)`,
    [LOUVRE, MUSEUM, JSON.stringify(point(48.861, 2.3358)), MONA_LISA, PAINTING],
  );
  // The pool counts Wikipedia editions after it collects (inWikipediaEditions), and holds the Louvre to the floor of 15.
  const editions = ['en', 'fr', 'de', 'es', 'it', 'nl', 'pt', 'ru', 'ja', 'zh', 'ar', 'pl', 'sv', 'uk', 'ca', 'cs'];
  for (const language of editions) {
    await pool.query('INSERT INTO wikidata_sitelinks (id, site, title) VALUES ($1, $2, $3)', [LOUVRE, `${language}wiki`, 'Louvre']);
  }
  await pool.query(
    `INSERT INTO wikidata_labels (id, language, label, description) VALUES
       ($1, 'fr', 'Musée du Louvre', NULL), ($1, 'en', 'Louvre', 'art museum in Paris'),
       ($2, 'it', 'Leonardo da Vinci', NULL), ($3, 'en', 'Room 325', NULL)`,
    [LOUVRE, LEONARDO, ROOM_325],
  );
  await pool.query(`INSERT INTO wikidata_labels (id, language, label) VALUES ($1, 'en', 'Maman')`, [MAMAN]);
  // The Mona Lisa's English article, as its entity's sitelinks name it, is how a run names it without a label.
  await pool.query('INSERT INTO wikidata_sitelinks (id, site, title) VALUES ($1, $2, $3)', [MONA_LISA, 'enwiki', 'Mona Lisa']);
  for (const [host] of CASTS) {
    await pool.query(`INSERT INTO wikidata_labels (id, language, label) VALUES ($1, 'en', $2)`, [host, `place ${host}`]);
  }
});

afterAll(async () => {
  await pool.query('TRUNCATE wikidata_entities, wikidata_claims, wikidata_labels, wikidata_sitelinks');
  await pool.end();
});

describe('Public Art read from the subset (#1459)', () => {
  it('pools the entities of a class with a point, with the facts the live pool row carries', async () => {
    const [louvre, ...rest] = await fetchClassPool(door, [MUSEUM]);
    expect(rest).toEqual([]);
    expect(louvre).toMatchObject({
      qid: LOUVRE, label: 'Louvre', description: 'art museum in Paris', lat: 48.861, lon: 2.3358, onEarth: true,
      imageUrl: 'http://commons.wikimedia.org/wiki/Special:FilePath/Louvre%20Museum%20Wikimedia%20Commons.jpg',
      articleUrl: 'https://en.wikipedia.org/wiki/Louvre', website: 'https://www.louvre.fr/',
    });
    expect(await fetchClassPool(door, [PAINTING])).toEqual([]);
  });

  it('reads an edition\'s casts off its qualified points, each named for where it stands (#880)', async () => {
    const [maman] = await fetchEntitiesByIds(door, [MAMAN]);
    // Each keyed by the statement stating its point (ADR-0232 decision 4); Minato's is stated
    // twice, by X3 and X10, and takes the lower id.
    const keys = ['X0', 'X1', 'X2', 'X10'];
    expect(maman.casts).toEqual(CASTS.map(([host, lat, lon], i) => ({
      key: keys[i], lat, lon, placeQid: host, placeLabel: `place ${host}`,
    })));
    // A place with one point has no casts, whatever its other statements say.
    const [louvre] = await fetchEntitiesByIds(door, [LOUVRE]);
    expect(louvre.casts).toBeUndefined();
  });

  it('answers an entity asked for by id with no point, placeless', async () => {
    const [mona] = await fetchEntitiesByIds(door, [MONA_LISA]);
    // No label in the reading languages: named from its English article, never by its id (#3164).
    expect(mona).toMatchObject({ qid: MONA_LISA, label: 'Mona Lisa', lat: null, lon: null });
  });

  it('pools no entity it can name neither from a label nor from an article (#3164)', async () => {
    expect(await fetchEntitiesByIds(door, [KAILASH])).toEqual([]);
  });

  it('reads where a work stands today, who made it, whom it depicts and its genre', async () => {
    expect((await fetchEntityFacts(door, [MONA_LISA])).get(MONA_LISA)).toEqual({
      classes: [PAINTING], outrankedClasses: [], locations: [LOUVRE], parents: [], collections: [],
      makers: [{ item: LEONARDO, label: 'Leonardo da Vinci', role: 'creator' }],
      commemorates: [], depicts: [LISA_DEL_GIOCONDO], genres: [PORTRAIT],
    });
  });

  it('marks a maker held by attribution, and leaves out one whose attribution was taken back (ADR-0320)', async () => {
    const read = async (qualifiers: Record<string, string[]> | null) => {
      await pool.query(`UPDATE wikidata_entities SET entity = jsonb_set(entity, '{claims,P170,0}', $2::jsonb) WHERE id = $1`,
        [MONA_LISA, JSON.stringify(statement('M4', LEONARDO, qualifiers ? { qualifiers } : {}))]);
      return (await fetchEntityFacts(door, [MONA_LISA])).get(MONA_LISA)!.makers;
    };
    try {
      expect(await read({ P5102: ['Q230768'] })).toEqual([{ item: LEONARDO, label: 'Leonardo da Vinci', role: 'creator', attributed: true }]);
      expect(await read({ P1480: ['Q230768'], P5102: ['Q70918737'] })).toEqual([]);
    } finally {
      await read(null);
    }
  });

  it('reads the makers a work names, items only, and nothing of one that names none (#2037)', async () => {
    const makers = await fetchItemStatements(door, [MONA_LISA, KAILASH], 'P170');
    expect([...makers]).toEqual([[MONA_LISA, [LEONARDO]]]);
  });

  it("takes a building's creator of no trade off, and leaves the list of one whose creator the subset does not hold (#3376)", async () => {
    // The Buddha is kept with no trade here; Leonardo is named by the Mona Lisa and not kept.
    const creator = (item: string): Maker => ({ item, label: item, role: 'creator' });
    const facts = new Map([[KAILASH, { makers: [creator(THE_BUDDHA)] }], [LOUVRE, { makers: [creator(THE_BUDDHA), creator(LEONARDO)] }]]);
    const gathered: GatheredPlaces = { shares: new Map([[{} as never, { facts } as never]]), pooled: 2, classes: new Set() };
    const records: Array<{ qid: string; makers?: Maker[] }> = [{ qid: KAILASH }, { qid: LOUVRE }];
    await attachMakers(records, { gathered, run: { sparql: door, phase: () => undefined, step: async () => undefined } }, new Set());
    expect(records).toEqual([{ qid: KAILASH, makers: [] }, { qid: LOUVRE, makers: undefined }]);
  });

  it('reads where a work was found and the earliest year it was made in, and leaves both absent where none is stated (#2730)', async () => {
    const facts = await fetchEntityFacts(door, [PEPLOS_KORE, MONA_LISA]);
    expect(facts.get(PEPLOS_KORE)).toMatchObject({ findspots: [ACROPOLIS], madeYear: -540, collections: [ACROPOLIS_MUSEUM] });
    expect(facts.get(MONA_LISA)).not.toHaveProperty('findspots');
    expect(facts.get(MONA_LISA)).not.toHaveProperty('madeYear');
  });

  it('reads the faiths a holy place is holy to, and leaves them absent where none is named', async () => {
    const facts = await fetchEntityFacts(door, [KAILASH, MONA_LISA]);
    expect(facts.get(KAILASH)?.religions).toEqual([HINDUISM, BUDDHISM]);
    expect(facts.get(MONA_LISA)).not.toHaveProperty('religions');
  });

  it('reads what a depicted subject is, and nothing of one the subset did not keep', async () => {
    const subjects = await fetchSubjectFacts(door, [THE_BUDDHA, LISA_DEL_GIOCONDO]);
    expect(subjects.get(THE_BUDDHA)).toEqual({ classes: [HUMAN], worshipped: true });
    expect(subjects.has(LISA_DEL_GIOCONDO)).toBe(false);
  });

  it('reads what a container is called and is in', async () => {
    expect((await fetchContainerFacts(door, [ROOM_325])).get(ROOM_325)).toEqual({ label: 'Room 325', classes: [], parents: [SULLY_WING] });
  });
});
