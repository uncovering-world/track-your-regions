import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../dumps/wikidata/subsetTables.js', () => ({ heldSubset: vi.fn(async () => ({ dumpDate: '2026-12-01' })) }));

import { pool } from '../../../db/index.js';
import { heldSubset } from '../../dumps/wikidata/subsetTables.js';
import { subsetWebsites } from './websites.js';

/**
 * The official websites of the World Heritage components' items (#3650), read
 * off the local subset against PostgreSQL. Fixture items on real shapes: Casa
 * Batlló's, which states one address a language, and one that states only the
 * World Heritage Centre's page.
 */

const BATLLO = 'Q93465001';
const CENTRE_ONLY = 'Q93465002';
const SILENT = 'Q93465003';
const NOT_KEPT = 'Q93465004';
const wipe = () => pool.query('DELETE FROM wikidata_entities WHERE id = ANY($1::text[])', [[BATLLO, CENTRE_ONLY, SILENT]]);
const item = (id: string, addresses: string[]) => pool.query(
  'INSERT INTO wikidata_entities (id, sitelink_count, entity) VALUES ($1, 1, $2)',
  [id, JSON.stringify({ sitelinks: {}, claims: addresses.length ? { P856: addresses.map((value, i) => ({ id: `${id}$${i}`, value })) } : {} })],
);

beforeEach(async () => {
  await wipe();
  await item(BATLLO, ['https://www.casabatllo.es/ca/', 'https://www.casabatllo.es/en/', 'https://www.casabatllo.cn/']);
  await item(CENTRE_ONLY, ['http://whc.unesco.org/en/list/400']);
  await item(SILENT, []);
});

afterAll(async () => {
  await wipe();
  await pool.end();
});

describe("the components' official websites off the subset (#3650)", () => {
  it('reads every one the item states, in its order, none for the Centre\'s page or no statement, and leaves out an item it does not keep', async () => {
    expect(await subsetWebsites([BATLLO, CENTRE_ONLY, SILENT, NOT_KEPT])).toEqual(new Map([
      [BATLLO, ['https://www.casabatllo.es/ca/', 'https://www.casabatllo.es/en/', 'https://www.casabatllo.cn/']], [CENTRE_ONLY, []], [SILENT, []],
    ]));
  });

  it('says nothing of any item where no subset is held', async () => {
    vi.mocked(heldSubset).mockResolvedValueOnce(null);
    expect(await subsetWebsites([BATLLO])).toEqual(new Map());
  });
});
