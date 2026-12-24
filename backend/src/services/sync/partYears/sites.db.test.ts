/** The extended sites as the database holds them, and the answers kept of them (#3562, ADR-0322). */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../../db/index.js';
import { COMPONENT_SOURCE_ID, WORLD_HERITAGE_SOURCE_ID } from '../../../db/membership.js';
import { writeComponentLines } from '../componentLineWriter.js';
import { databasePartYears } from './readingStore.js';
import { extendedSites } from './sites.js';

const SITE = 935640;
const KEY = 'a'.repeat(64);

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = $1 OR id IN (SELECT experience_id FROM source_records WHERE whole_id = $1)', [SITE]);
  await pool.query('DELETE FROM workbench.part_year_readings WHERE site = $1', [String(SITE)]);
}
const list = (...refs: string[]) => writeComponentLines(
  SITE, refs.map((ref) => ({ name: `Part ${ref}`, ref: `${SITE}${ref}`, lon: 2 + Number(ref.slice(-1)) / 100, lat: 41 })),
  { sourceId: WORLD_HERITAGE_SOURCE_ID, syncLogId: null }, { extension: { year: 2005, recent: false } },
);

beforeEach(async () => {
  await clear();
  await pool.query(
    `INSERT INTO experiences (id, name, location, metadata) VALUES ($1, 'Site (parts fixture)', ST_SetSRID(ST_MakePoint(2, 41), 4326), '{"wikipediaUrl": "https://en.wikipedia.org/wiki/Site"}')`, [SITE]);
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, kind_id, id, $3, 'auto', NOW() FROM experience_sources WHERE id = $2`, [SITE, WORLD_HERITAGE_SOURCE_ID, String(SITE)]);
});
afterAll(async () => {
  await clear();
  await pool.end();
});

describe('an extended site', () => {
  it('comes with the parts the list names, and with what each one\'s record holds of its start', async () => {
    await list('-001', 'bis-002');
    await pool.query(
      `UPDATE record_listings SET from_year = 2005, from_basis = 'number'
        WHERE record_id = (SELECT id FROM source_records WHERE source_id = $1 AND external_id = $2)`, [COMPONENT_SOURCE_ID, `${SITE}bis-002`]);
    const [site] = await extendedSites([String(SITE)]);
    expect(site).toMatchObject({ site: String(SITE), url: 'https://en.wikipedia.org/wiki/Site', lost_parts: false });
    expect(site.parts.map(({ ref, listed, held }) => [ref, listed, held])).toEqual([
      [`${SITE}-001`, 'Part -001', { year: null, with_site: false, basis: null, settled: false }],
      [`${SITE}bis-002`, 'Part bis-002', { year: 2005, with_site: false, basis: 'number', settled: false }],
    ]);
  });

  it('says that a part has left the list, and leaves it out', async () => {
    await list('-001', '-002', '-003');
    await list('-002', '-003');
    const [site] = await extendedSites([String(SITE)]);
    expect([site.lost_parts, site.parts.map(({ ref }) => ref)]).toEqual([true, [`${SITE}-002`, `${SITE}-003`]]);
  });

  it('is none where the list names no part of it', async () => {
    expect(await extendedSites([String(SITE)])).toEqual([]);
  });
});

it('answers a call from its newest whole answer, and from none of another question or model', async () => {
  const asked = { site: String(SITE), key: KEY, question: 1, model: 'jev', articles: [], inputTokens: 10 };
  await databasePartYears.keep({ ...asked, answers: [{ y1984: 0.9 }] });
  await databasePartYears.keep({ ...asked, answers: [{ y1984: 0.95 }] });
  await databasePartYears.keep({ ...asked, answers: [null] });
  expect(await databasePartYears.kept([String(SITE)], 1, 'jev')).toEqual(new Map([[KEY, [{ y1984: 0.95 }]]]));
  expect((await databasePartYears.kept([String(SITE)], 2, 'jev')).size + (await databasePartYears.kept([String(SITE)], 1, 'other')).size).toBe(0);
});
