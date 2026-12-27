/**
 * The places the kept biographies link and what Jev is sent of them (ADR-0336),
 * over a small copy of Wikidata. The places are real, their articles cut short.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../../../db/index.js';
import { biographiesAre, clearBiographies } from '../../../testSupport/biographyCopy.js';
import { biographyPairs, linkedPlaces } from './biographies.js';
import { givingWayAmong } from './biographyPlaces.js';

const [BOLEYN, PICASSO] = ['Q80823', 'Q5593'];
const LISTED = new Map([[BOLEYN, { name: 'Anne Boleyn' }], [PICASSO, { name: 'Pablo Picasso' }]]);
const [TOWER, HEVER, BATEAU, UNPLACED, CRATER, TOMB, STREET, TOWN, STATUE, GARDEN] = [
  'Q990033601', 'Q990033602', 'Q990033603', 'Q990033604', 'Q990033605', 'Q990033606', 'Q990033607', 'Q990033608', 'Q990033609', 'Q990033610',
];
const [BUILDING, MAUSOLEUM, AVENUE, CITY, MONUMENT, PARK] = ['Q41176', 'Q162875', 'Q79007', 'Q515', 'Q4989906', 'Q22698'];
const [LONDON, ENGLAND, CASTLE] = ['Q990033620', 'Q990033621', 'Q23413'];
const BUILT = 'Q811979';
const EARTH = 'http://www.wikidata.org/entity/Q2';

const claim = (subject: string, property: string, value: string, rank = 0) => pool.query(
  "INSERT INTO wikidata_claims (subject, property, statement_id, rank, value_item) VALUES ($1::text, $2::text, $1::text || '$' || $2::text || $3::text, $4, $3::text)",
  [subject, property, value, rank],
);
const label = (id: string, text: string) => pool.query("INSERT INTO wikidata_labels (id, language, label) VALUES ($1, 'en', $2)", [id, text]);

async function place(item: string, classes: string[], titles: Record<string, string>, globe: string | null = EARTH): Promise<void> {
  for (const one of classes) await claim(item, 'P31', one);
  if (globe) {
    await pool.query("INSERT INTO wikidata_claims (subject, property, statement_id, rank, value) VALUES ($1, 'P625', $1 || '$point', 0, $2)",
      [item, JSON.stringify({ latitude: 51.5, longitude: -0.07, globe })]);
  }
  for (const [wiki, title] of Object.entries(titles)) await pool.query('INSERT INTO wikidata_sitelinks (id, site, title) VALUES ($1, $2, $3)', [item, wiki, title]);
}

async function clear(): Promise<void> {
  await clearBiographies();
  await pool.query('TRUNCATE wikidata_entities, wikidata_claims, wikidata_labels, wikidata_sitelinks, wikidata_class_closure');
  await pool.query("DELETE FROM wikipedia_redirects WHERE title = 'Fixture White Tower'");
}

beforeAll(async () => {
  await clear();
  await pool.query('INSERT INTO wikidata_class_closure (class, ancestor) SELECT * FROM unnest($1::text[], $2::text[])', [
    [BUILDING, BUILDING, CASTLE, MAUSOLEUM, MAUSOLEUM, MAUSOLEUM, AVENUE, AVENUE, CITY, CITY, MONUMENT, MONUMENT, PARK, PARK],
    [BUILDING, BUILT, BUILT, BUILDING, BUILT, MAUSOLEUM, AVENUE, BUILT, CITY, BUILT, MONUMENT, BUILT, PARK, BUILT],
  ]);
  await place(TOWER, [CASTLE, BUILDING], { enwiki: 'Tower of London', frwiki: 'Tour de Londres' });
  await place(HEVER, [CASTLE], { enwiki: 'Hever Castle' });
  await place(BATEAU, [BUILDING], { enwiki: 'Le Bateau-Lavoir' });
  await place(UNPLACED, [BUILDING], { enwiki: 'York Place' }, null);
  await place(CRATER, [BUILDING], { enwiki: 'Moon Base' }, 'http://www.wikidata.org/entity/Q405');
  await place(TOMB, [MAUSOLEUM], { enwiki: 'Royal Mausoleum' });
  await place(STREET, [AVENUE, BUILDING], { enwiki: 'Rue Ravignan' });
  await place(TOWN, [CITY], { enwiki: 'Calais' });
  await place(STATUE, [MONUMENT, BUILDING], { enwiki: 'Boleyn Monument' });
  await place(GARDEN, [PARK], { enwiki: 'Hever Gardens' });
  await label(TOWER, 'Tower of London');
  await label(CASTLE, 'castle');
  await label(LONDON, 'London');
  await label(ENGLAND, 'England');
  await claim(TOWER, 'P131', LONDON);
  await claim(TOWER, 'P17', ENGLAND);
  await claim(TOWER, 'P31', PARK, -1);
  await pool.query("INSERT INTO wikipedia_redirects (site, title, target) VALUES ('enwiki', 'Fixture White Tower', 'Tower of London')");
  await biographiesAre([
    {
      person: BOLEYN, wikitext: [
        '== Early life ==', 'She grew up at [[Hever Castle]] with its [[Hever Gardens|gardens]], and sailed from [[Calais]] and [[York Place]] and [[Moon Base]].',
        '== Queen ==', 'Before her coronation she stayed at the [[fixture White Tower|Tower of London]].',
        'She was held at the Tower of London until her death.', 'See the [[Royal Mausoleum]], the [[Boleyn Monument]] and [[No Such Page]].',
      ].join('\n'),
    },
    { person: BOLEYN, wiki: 'frwiki', wikitext: 'Elle est morte à la [[Tour de Londres]].' },
    { person: PICASSO, wikitext: 'He worked at the [[Le Bateau-Lavoir|Bateau-Lavoir]] in the [[Rue Ravignan]].' },
  ]);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('the places a biography links', () => {
  it('are buildings and sites with a point on earth, a redirect followed, and no town, street, monument or tomb', async () => {
    const { places, byPerson, people } = await linkedPlaces([BOLEYN, PICASSO, 'Q1']);
    expect(places.map(({ item }) => item).sort()).toEqual([TOWER, HEVER, BATEAU, GARDEN].sort());
    expect([...people].sort()).toEqual([PICASSO, BOLEYN].sort());
    expect([...byPerson.get(PICASSO)!.keys()]).toEqual([BATEAU]);
    expect(Object.fromEntries(byPerson.get(BOLEYN)!.get(TOWER)!)).toEqual({ enwiki: new Set(['Fixture White Tower']), frwiki: new Set(['Tour de Londres']) });
  });

  it('are asked about once a person, over both of their articles, the longer first, each described by its kind, town and country', async () => {
    const pairs = await biographyPairs(await linkedPlaces([BOLEYN, PICASSO]), LISTED);
    expect(pairs.map(({ name, item }) => [name, item]).sort()).toEqual([
      ['Anne Boleyn', TOWER], ['Anne Boleyn', HEVER], ['Anne Boleyn', GARDEN], ['Pablo Picasso', BATEAU],
    ].sort());
    const tower = pairs.find(({ item }) => item === TOWER)!;
    // A class with no English label by its id, and a deprecated one not at all.
    expect(tower.article.place).toBe(`Tower of London (${BUILDING}; castle; in London, England)`);
    expect(tower.article.text.split('\n\n')).toEqual([
      '[Queen] Before her coronation she stayed at the >>>Tower of London<<< .',
      'She was held at the >>>Tower of London<<< until her death.',
      'Elle est morte à la >>>Tour de Londres<<< .',
    ]);
    // With no label and nothing said of where it is.
    expect(pairs.find(({ item }) => item === BATEAU)!.article.place).toBe(`Le Bateau-Lavoir (${BUILDING}; in an unknown place)`);
  });
});

describe('of two places, the one that gives way', () => {
  it('is the part to its whole, the park to the building in it, and none for a place not asked of', async () => {
    await claim(BATEAU, 'P361', TOWER);
    await claim(HEVER, 'P276', GARDEN);
    expect(await givingWayAmong([TOWER, HEVER, BATEAU, GARDEN])).toEqual(new Map([[BATEAU, [TOWER]], [GARDEN, [HEVER]]]));
    expect(await givingWayAmong([HEVER, BATEAU])).toEqual(new Map());
  });
});
