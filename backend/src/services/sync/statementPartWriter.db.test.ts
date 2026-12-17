import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { inTransaction, pool } from '../../db/index.js';
import { MEMBERSHIPS } from '../../db/membership.js';
import { writeStatementPartRecords, type StatementPart, type StatementPartsWritten } from './statementPartWriter.js';

/**
 * The records of Wikidata part-of statements are held to the chain rule a
 * curator's word is held to (#2126, `part_chain_refusal()`), against
 * PostgreSQL: wholes nest four places deep at most, and no record closes a
 * loop.
 *
 * Modelled on the Frontiers of the Roman Empire, the World Heritage site whose
 * item has Hadrian's Wall as a part, the wall's central sector along the Whin
 * Sill, Milecastle 39 at Steel Rigg in that sector, and the milecastle's north
 * gateway, and Segedunum, the fort at the wall's east end at Wallsend. Ids,
 * items and statements are the fixture's own, deleted before and after.
 */

const FRONTIERS = 927101;
const WALL = 927102;
const SECTOR = 927103;
const MILECASTLE = 927104;
const GATEWAY = 927105;
const SEGEDUNUM = 927106;
const CHAPEL = 927107;
const ALL = [FRONTIERS, WALL, SECTOR, MILECASTLE, GATEWAY, SEGEDUNUM, CHAPEL];

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [ALL]);
}

/** A place with its kind record from `source` (by name), offered, the record reporting its point. */
async function place(id: number, name: string, source: string, lon: number, lat: number): Promise<void> {
  await pool.query(
    'INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))',
    [id, name, lon, lat],
  );
  await pool.query(
    `INSERT INTO ${MEMBERSHIPS} (experience_id, kind_id, source_id, external_id, curation_state, published_at, reported_location)
     SELECT $1::int, s.kind_id, s.id, CASE WHEN s.id_scheme = 'whc-site' THEN $1::int::text ELSE 'Q' || $1::int END,
            'auto', NOW(), ST_SetSRID(ST_MakePoint($3, $4), 4326)
       FROM experience_sources s WHERE s.name = $2`,
    [id, source, lon, lat],
  );
}

/** The part's item states it is a part of (P361) the whole: one statement, keyed by the part. */
const statement = (whole: number, part: number): StatementPart => ({
  wholeId: whole, partId: part, statementId: `Q${part}$00000000-0000-0000-0000-${String(whole).padStart(12, '0')}`,
});

/** One batch of statements, in its own transaction as the drain's batch is. */
const write = (pairs: StatementPart[]): Promise<StatementPartsWritten> =>
  inTransaction(client => writeStatementPartRecords(client, pairs));

/** The part relations among the fixture's places, as whole>part, in order. */
async function parts(): Promise<string[]> {
  const rows = await pool.query<{ pair: string }>(
    `SELECT whole_id || '>' || part_id AS pair FROM experience_parts
      WHERE whole_id = ANY($1::int[]) ORDER BY whole_id, part_id`,
    [ALL],
  );
  return rows.rows.map(row => row.pair);
}

/** What the chain rule answers of a new relation `whole` over `part`. */
async function chainRule(whole: number, part: number): Promise<{ refusal: string | null; chain: number[] }> {
  const rows = await pool.query<{ refusal: string | null; chain: number[] }>(
    'SELECT refusal, chain FROM part_chain_refusal($1, $2)', [whole, part],
  );
  return rows.rows[0];
}

beforeEach(async () => {
  await clear();
  await place(FRONTIERS, 'Frontiers of the Roman Empire (fixture)', 'UNESCO World Heritage Sites', -2.2919, 55.0241);
  await place(WALL, "Hadrian's Wall (fixture)", 'Archaeology', -2.3306, 55.0133);
  await place(SECTOR, "Hadrian's Wall, the Whin Sill sector (fixture)", 'Archaeology', -2.3700, 55.0030);
  await place(MILECASTLE, 'Milecastle 39 (fixture)', 'Archaeology', -2.3741, 55.0036);
  await place(GATEWAY, 'Milecastle 39, its north gateway (fixture)', 'Archaeology', -2.3741, 55.0037);
  await place(SEGEDUNUM, 'Segedunum (fixture)', 'Archaeology', -1.5335, 54.9882);
  await place(CHAPEL, 'A chapel by the wall (fixture)', 'Places of worship', -2.3300, 55.0140);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("a Wikidata statement's part, held to the chain rule (#2126)", () => {
  it('nests the frontiers over the wall over its sector over a milecastle: four places, every record written', async () => {
    const chain = [statement(FRONTIERS, WALL), statement(WALL, SECTOR), statement(SECTOR, MILECASTLE)];
    expect(await write(chain)).toEqual({ written: chain, refused: [] });
    expect(await parts()).toEqual([`${FRONTIERS}>${WALL}`, `${WALL}>${SECTOR}`, `${SECTOR}>${MILECASTLE}`]);
    // The deepest relation stands in a chain of exactly the most places.
    expect(await chainRule(SECTOR, MILECASTLE)).toEqual({ refusal: null, chain: [FRONTIERS, WALL, SECTOR, MILECASTLE] });
  });

  it('writes no record that would nest a fifth place, the gateway under the milecastle', async () => {
    // One batch: the first three make four places, the fourth would make five.
    const chain = [statement(FRONTIERS, WALL), statement(WALL, SECTOR), statement(SECTOR, MILECASTLE)];
    const gateway = statement(MILECASTLE, GATEWAY);
    expect(await write([...chain, gateway])).toEqual({ written: chain, refused: [gateway] });
    expect(await parts()).toEqual([`${FRONTIERS}>${WALL}`, `${WALL}>${SECTOR}`, `${SECTOR}>${MILECASTLE}`]);
    const records = await pool.query(`SELECT 1 FROM ${MEMBERSHIPS} WHERE whole_id = $1 AND experience_id = $2`, [MILECASTLE, GATEWAY]);
    expect(records.rowCount).toBe(0);
    expect(await chainRule(MILECASTLE, GATEWAY))
      .toEqual({ refusal: 'too-deep', chain: [FRONTIERS, WALL, SECTOR, MILECASTLE, GATEWAY] });
  });

  it('writes no record that would close a loop, the wall under its own milecastle', async () => {
    expect((await write([statement(WALL, MILECASTLE)])).written).toHaveLength(1);
    expect(await chainRule(MILECASTLE, WALL)).toMatchObject({ refusal: 'loop' });
    expect(await write([statement(MILECASTLE, WALL)])).toEqual({ written: [], refused: [statement(MILECASTLE, WALL)] });
    expect(await parts()).toEqual([`${WALL}>${MILECASTLE}`]);
  });
});

describe("a Wikidata statement's part that would make its whole shown by its parts (ADR-0255)", () => {
  const shape = async (id: number) =>
    (await pool.query<{ shape: string }>('SELECT shape FROM experiences WHERE id = $1', [id])).rows[0].shape;

  it("writes the wall's sector, and leaves Segedunum, 50 km east of it, for a curator: the wall stays an area", async () => {
    const sector = statement(WALL, SECTOR);
    const fort = statement(WALL, SEGEDUNUM);
    expect(await write([sector, fort])).toEqual({ written: [sector], refused: [fort] });
    expect(await parts()).toEqual([`${WALL}>${SECTOR}`]);
    const records = await pool.query(`SELECT 1 FROM ${MEMBERSHIPS} WHERE whole_id = $1 AND experience_id = $2`, [WALL, SEGEDUNUM]);
    expect(records.rowCount).toBe(0);
    expect(await shape(WALL)).toBe('area');
  });

  it('writes Segedunum when its statement comes first, and refuses the sector: which part stands follows the batch, the shape does not', async () => {
    const fort = statement(WALL, SEGEDUNUM);
    const sector = statement(WALL, SECTOR);
    expect(await write([fort, sector])).toEqual({ written: [fort], refused: [sector] });
    expect(await shape(WALL)).toBe('area');
  });
});

/** The site's list names `part` as its `n`th line: a World Heritage components record in the site. */
async function component(part: number, n: number): Promise<void> {
  await pool.query(
    `INSERT INTO ${MEMBERSHIPS} (experience_id, whole_id, source_id, external_id, curation_state, published_at)
     SELECT $1::int, $2::int, s.id, $2::int || '-' || lpad($3::int::text, 3, '0'), 'auto', NOW()
       FROM experience_sources s WHERE s.id_scheme = 'whc-component'`,
    [part, FRONTIERS, n],
  );
}

describe("a section of a site by a statement holds the site's components, two components never each other (ADR-0263)", () => {
  it("writes the wall's milecastle and sector, components of the Frontiers, under the wall, a part of the Frontiers by a statement", async () => {
    // The Upper Germanic-Rhaetian Limes' shape: a section of the Frontiers by its item's P361, and the site's
    // listed watchtowers along it, whose items state P361 toward the section's.
    await write([statement(FRONTIERS, WALL)]);
    await component(SECTOR, 1);
    await component(MILECASTLE, 2);
    const held = [statement(WALL, SECTOR), statement(WALL, MILECASTLE)];
    expect(await write(held)).toEqual({ written: held, refused: [] });
    expect(await parts()).toEqual([
      `${FRONTIERS}>${WALL}`, `${FRONTIERS}>${SECTOR}`, `${FRONTIERS}>${MILECASTLE}`, `${WALL}>${SECTOR}`, `${WALL}>${MILECASTLE}`,
    ]);
  });

  it('refuses a component of the site under another component, as Lokrum Island is never a part of the old town', async () => {
    await component(SECTOR, 1);
    await component(MILECASTLE, 2);
    const sibling = statement(SECTOR, MILECASTLE);
    expect(await write([sibling])).toEqual({ written: [], refused: [sibling] });
    expect(await parts()).toEqual([`${FRONTIERS}>${SECTOR}`, `${FRONTIERS}>${MILECASTLE}`]);
    const records = await pool.query(`SELECT 1 FROM ${MEMBERSHIPS} WHERE whole_id = $1 AND experience_id = $2`, [SECTOR, MILECASTLE]);
    expect(records.rowCount).toBe(0);
  });

  it('refuses a component under a place that lies under another component of the site', async () => {
    // The gateway, no component, is a part of the sector by a statement; the milecastle, the site's other
    // component, would then lie under the sector through it.
    await component(SECTOR, 1);
    await component(MILECASTLE, 2);
    await write([statement(SECTOR, GATEWAY)]);
    const through = statement(GATEWAY, MILECASTLE);
    expect(await write([through])).toEqual({ written: [], refused: [through] });
    expect(await parts()).not.toContain(`${GATEWAY}>${MILECASTLE}`);
  });

  it('refuses a place holding a component under another component of the site', async () => {
    // The wall, no component, holds the milecastle by a statement; the wall under the sector would put the
    // site's one component under its other.
    await component(SECTOR, 1);
    await component(MILECASTLE, 2);
    await write([statement(WALL, MILECASTLE)]);
    const above = statement(SECTOR, WALL);
    expect(await write([above])).toEqual({ written: [], refused: [above] });
    expect(await parts()).not.toContain(`${SECTOR}>${WALL}`);
  });
});

describe("a Wikidata statement toward two wholes one of which lies below the other (ADR-0259 decision 4, narrowed by ADR-0263)", () => {
  // A chapel whose item states P361 toward the site and toward its wall, the site's part by a statement: the
  // drain found both pairs in one round, neither record standing, and writes them one after the other.
  const wall = () => write([statement(FRONTIERS, WALL)]);

  it('writes both pairs when the site comes first: the wall is a section of the site, and the chapel a part of each', async () => {
    await wall();
    const site = statement(FRONTIERS, CHAPEL);
    const below = statement(WALL, CHAPEL);
    expect(await write([site, below])).toEqual({ written: [site, below], refused: [] });
    expect(await parts()).toEqual([`${FRONTIERS}>${WALL}`, `${FRONTIERS}>${CHAPEL}`, `${WALL}>${CHAPEL}`]);
  });

  it('writes the wall below when its statement comes first, and refuses the site above, a part of it already through the wall', async () => {
    await wall();
    const below = statement(WALL, CHAPEL);
    const site = statement(FRONTIERS, CHAPEL);
    expect(await write([below, site])).toEqual({ written: [below], refused: [site] });
    expect(await parts()).toEqual([`${FRONTIERS}>${WALL}`, `${WALL}>${CHAPEL}`]);
    const records = await pool.query(`SELECT 1 FROM ${MEMBERSHIPS} WHERE whole_id = $1 AND experience_id = $2`, [FRONTIERS, CHAPEL]);
    expect(records.rowCount).toBe(0);
  });

  it('writes the wall below also when the site was written by an earlier batch', async () => {
    await wall();
    const site = statement(FRONTIERS, CHAPEL);
    const below = statement(WALL, CHAPEL);
    expect((await write([site])).written).toEqual([site]);
    expect(await write([below])).toEqual({ written: [below], refused: [] });
  });
});
