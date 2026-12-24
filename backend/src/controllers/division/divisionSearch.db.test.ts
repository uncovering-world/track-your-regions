import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { searchDivisions } from './divisionSearch.js';

/**
 * The search over GADM's divisions, executed against PostgreSQL (#3409): what
 * matches, in what order, and that the cut keeps the best.
 *
 * The fixture is a small GADM of its own: Germany with Bayern, München,
 * Weißensee and Weissenau in it, France with Île-de-France, Paris and Le
 * Kremlin-Bicêtre, and the United States with New York, its New York County
 * and Yorktown in Virginia. Every other division of the test database is none
 * of its names. Deleted after.
 */

const ID = {
  europe: 99301, germany: 99302, bayern: 99303, munchen: 99304,
  france: 99305, ileDeFrance: 99306, paris: 99307, kremlin: 99308,
  america: 99309, unitedStates: 99310, newYork: 99311, newYorkCounty: 99312, virginia: 99313, yorktown: 99314,
  weissensee: 99315, weissenau: 99316,
};

const TREE: ReadonlyArray<[id: number, name: string, parent: number | null]> = [
  [ID.europe, 'Europe', null],
  [ID.germany, 'Germany', ID.europe],
  [ID.bayern, 'Bayern', ID.germany],
  [ID.munchen, 'München', ID.bayern],
  [ID.france, 'France', ID.europe],
  [ID.ileDeFrance, 'Île-de-France', ID.france],
  [ID.paris, 'Paris', ID.ileDeFrance],
  [ID.kremlin, 'Le Kremlin-Bicêtre', ID.paris],
  [ID.america, 'North America', null],
  [ID.unitedStates, 'United States', ID.america],
  [ID.newYork, 'New York', ID.unitedStates],
  [ID.newYorkCounty, 'New York County', ID.newYork],
  [ID.virginia, 'Virginia', ID.unitedStates],
  [ID.yorktown, 'Yorktown', ID.virginia],
  [ID.weissensee, 'Weißensee', ID.germany],
  [ID.weissenau, 'Weissenau', ID.germany],
];

const clear = () => pool.query('DELETE FROM administrative_divisions WHERE id = ANY($1::int[])', [Object.values(ID)]);

const search = (query: string, limit = 20) => searchDivisions({ query: { query, limit, worldViewId: 1 } });
const paths = async (query: string, limit?: number) => (await search(query, limit)).map((division) => division.path);

beforeAll(async () => {
  await clear();
  for (const [id, name, parent] of TREE) {
    await pool.query('INSERT INTO administrative_divisions (id, name, parent_id, has_children) VALUES ($1, $2, $3, $4)',
      [id, name, parent, TREE.some(([, , above]) => above === id)]);
  }
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('the search over the divisions', () => {
  it('finds a name typed without its accent, and shows the path as it is written', async () => {
    expect(await paths('munchen')).toEqual(['Europe > Germany > Bayern > München']);
    expect(await paths('ILE-DE-FRANCE')).toEqual(['Europe > France > Île-de-France']);
  });

  it('finds a division that stands under nothing', async () => {
    expect(await paths('europe')).toEqual(['Europe']);
  });

  it('puts the name itself first, then a name that starts with it', async () => {
    expect(await paths('new york')).toEqual([
      'North America > United States > New York',
      'North America > United States > New York > New York County',
    ]);
  });

  it('finds the terms in any order, and a town by its country', async () => {
    expect(await paths('york new')).toEqual(await paths('new york'));
    // Le Kremlin-Bicêtre lies in both, and its own name holds neither.
    expect(await paths('paris france')).toEqual(['Europe > France > Île-de-France > Paris']);
  });

  it('answers only what holds every term, though one term matches a name', async () => {
    expect(await paths('yorktown virginia')).toEqual(['North America > United States > Virginia > Yorktown']);
  });

  it('keeps the best where the limit cuts, not the first it read', async () => {
    expect(await paths('york', 1)).toEqual(['North America > United States > Virginia > Yorktown']);
    expect(await paths('york')).toHaveLength(3);
  });

  it('counts a name as it is written, where ß is one letter', async () => {
    expect(await paths('weissen')).toEqual(['Europe > Germany > Weißensee', 'Europe > Germany > Weissenau']);
  });

  it('answers the names most alike where nothing holds the letters', async () => {
    expect(await paths('virgina')).toEqual(['North America > United States > Virginia']);
    expect(await paths('zzzzqq')).toEqual([]);
  });

  it('asks nothing for a single letter', async () => {
    expect(await search(' e ')).toEqual([]);
  });
});
