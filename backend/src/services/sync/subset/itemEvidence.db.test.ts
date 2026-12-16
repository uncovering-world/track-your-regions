import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../../../db/index.js';
import { evidenceOf } from './itemEvidence.js';

/**
 * What a candidate item states of itself (#1944), read from the local subset
 * against PostgreSQL. A fixture watchtower (Q98450) of a fixture Limes (Q98451):
 * described, named in German and French, a watchtower and an archaeological
 * site, part of the Limes, designated, in a municipality, with a World Heritage
 * reference; a deprecated class, an ended designation and a normal-rank
 * statement beside a preferred one are not read. A second item has nothing.
 */

const TOWER = 'Q98450';
const LIMES = 'Q98451';
const WATCHTOWER = 'Q98452';
const DIG = 'Q98453';
const MONUMENT = 'Q98454';
const MUNICIPALITY = 'Q98455';
const OLD_MUNICIPALITY = 'Q98456';
const CHURCH = 'Q98457';
const ENDED_DESIGNATION = 'Q98458';
const BARE = 'Q98459';
/** A value item the subset holds no label of. */
const UNLABELLED = 'Q98460';

let n = 0;
async function claim(subject: string, property: string, value: string | object, rank: -1 | 0 | 1 = 0, qualifiers?: object): Promise<void> {
  n += 1;
  const item = typeof value === 'string' && /^Q\d+$/.test(value) ? value : null;
  await pool.query(
    `INSERT INTO wikidata_claims (subject, property, statement_id, rank, value_item, value, qualifiers)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [subject, property, `${subject}$ev-${n}`, rank, item, item ? null : JSON.stringify(value), qualifiers ? JSON.stringify(qualifiers) : null],
  );
}
async function label(id: string, language: string, text: string, description: string | null = null): Promise<void> {
  await pool.query('INSERT INTO wikidata_labels (id, language, label, description) VALUES ($1, $2, $3, $4)', [id, language, text, description]);
}

beforeAll(async () => {
  await pool.query('TRUNCATE wikidata_claims, wikidata_labels');
  await label(TOWER, 'en', 'Watchtower Wp 1/36', 'Roman watchtower in Germany');
  await label(TOWER, 'de', 'Wachtturm Wp 1/36');
  await label(TOWER, 'fr', 'Watchtower Wp 1/36');
  await label(LIMES, 'en', 'Upper Germanic-Rhaetian Limes');
  await label(WATCHTOWER, 'en', 'watchtower');
  await label(DIG, 'en', 'archaeological site');
  await label(MONUMENT, 'en', 'cultural heritage monument in Germany');
  await label(MUNICIPALITY, 'en', 'Hönningen');
  await label(OLD_MUNICIPALITY, 'en', 'Old district');
  await label(CHURCH, 'en', 'church building');
  await label(ENDED_DESIGNATION, 'en', 'protected until 2001');
  await claim(TOWER, 'P31', WATCHTOWER);
  await claim(TOWER, 'P31', DIG);
  await claim(TOWER, 'P31', CHURCH, -1);
  await claim(TOWER, 'P361', LIMES);
  await claim(TOWER, 'P361', UNLABELLED);
  await claim(TOWER, 'P1435', MONUMENT);
  await claim(TOWER, 'P1435', ENDED_DESIGNATION, 0, { P582: [{ time: '+2001-01-01T00:00:00Z', precision: 11 }] });
  await claim(TOWER, 'P131', MUNICIPALITY, 1);
  await claim(TOWER, 'P131', OLD_MUNICIPALITY, 0);
  await claim(TOWER, 'P757', '430ter-001');
});

afterAll(async () => {
  await pool.query('TRUNCATE wikidata_claims, wikidata_labels');
});

describe('evidenceOf', () => {
  it("reads an item's description, other names and standing best statements by label, leaving out the label the card shows", async () => {
    const evidence = await evidenceOf([TOWER, BARE], new Map([[TOWER, 'Watchtower Wp 1/36']]));
    expect(evidence.get(TOWER)).toEqual({
      description: 'Roman watchtower in Germany',
      names: [['de', 'Wachtturm Wp 1/36']],
      kinds: ['watchtower', 'archaeological site'],
      partOf: ['Upper Germanic-Rhaetian Limes', UNLABELLED],
      designations: ['cultural heritage monument in Germany'],
      locatedIn: ['Hönningen'],
      references: ['430ter-001'],
    });
  });

  it('gives an item the subset holds nothing of empty evidence', async () => {
    expect((await evidenceOf([BARE], new Map())).get(BARE)).toEqual({
      description: null, names: [], kinds: [], partOf: [], designations: [], locatedIn: [], references: [],
    });
  });
});
