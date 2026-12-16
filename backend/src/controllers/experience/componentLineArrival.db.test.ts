import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { writeCasts } from '../../db/castWriter.js';
import { COMPONENT_SOURCE_ID, placeOfferedSql } from '../../db/membership.js';
import { contentsWaitingSql } from './waitingCounts.js';
import { writeComponentLines, type ComponentLine } from '../../services/sync/componentLineWriter.js';

/**
 * How a site's new lines arrive under World Heritage, a source that holds no
 * arrival for a curator, against PostgreSQL (#3078). A line the List gives
 * arrives published, as it always has. A line read from Wikidata, where the
 * List gives the site none, is a weaker witness and arrives unread whatever
 * the gate, a part of the site the curator reads on its card, but for a line
 * whose item is a place readers are already offered, which joins the site
 * published. The site stands for the Routes of Santiago de Compostela in
 * France, the offered place for the Périgueux Cathedral of Places of worship;
 * the work for a Public art work cast more than once, a serial object the join
 * never folds a line into.
 */

const ROUTES = 8868;
const CATHEDRAL = 8869;
const CATHEDRAL_ITEM = 'Q8869001';
const WORK = 8870;
const WORK_ITEM = 'Q8870001';

const PERIGUEUX: ComponentLine = { name: 'Périgueux Cathedral', ref: '8868-001', lon: 0.7228, lat: 45.1836, item: CATHEDRAL_ITEM };
const CADOUIN: ComponentLine = { name: 'Cadouin Abbey', ref: '8868-003', lon: 0.8738, lat: 44.8115, item: 'Q8868003' };
const BAZAS: ComponentLine = { name: 'Bazas Cathedral', ref: '8868-004', lon: -0.2097, lat: 44.4314, item: null };
// A line Wikidata keys by its inventory code, and one it keys by its item where
// the designation carries no code (1567's Tyne Cot, 868's Vézelay Abbey).
const TYNE_COT: ComponentLine = { name: 'Tyne Cot Cemetery and Tyne Cot Memorial', ref: '8868-FL08', lon: 2.9997, lat: 50.8873, item: null };
const VEZELAY: ComponentLine = { name: 'Vézelay Abbey', ref: '8868-Q8868005', lon: 3.7483, lat: 47.4661, item: 'Q8868005' };

let run: { sourceId: number; syncLogId: number | null };

async function source(name: string): Promise<{ id: number; kind_id: number }> {
  return (await pool.query<{ id: number; kind_id: number }>(
    'SELECT id, kind_id FROM experience_sources WHERE name = $1', [name],
  )).rows[0];
}

async function clear(): Promise<void> {
  await pool.query(
    'DELETE FROM experiences WHERE id IN (SELECT part_id FROM experience_parts WHERE whole_id = ANY($1::int[]))', [[ROUTES, WORK]],
  );
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [[ROUTES, CATHEDRAL, WORK]]);
}

/** Each line's record in the site: its reference and whether a curator has still to read it. */
async function arrivals(): Promise<Array<{ ref: string; state: string }>> {
  return (await pool.query<{ ref: string; state: string }>(
    `SELECT external_id AS ref, curation_state AS state FROM source_records
      WHERE source_id = $1 AND whole_id = $2 AND experience_id <> whole_id ORDER BY external_id`,
    [COMPONENT_SOURCE_ID, ROUTES],
  )).rows;
}

/** Whether the review queue offers the site's unread parts on its card. */
async function waitsOnItsCard(): Promise<boolean> {
  return (await pool.query<{ waits: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM experiences e
                      JOIN source_records m ON m.experience_id = e.id AND m.source_id = $2 AND m.kind_id IS NOT NULL
                     WHERE e.id = $1 AND ${contentsWaitingSql('e', 'm')}) AS waits`,
    [ROUTES, run.sourceId],
  )).rows[0].waits;
}

beforeEach(async () => {
  await clear();
  const heritage = await source('UNESCO World Heritage Sites');
  const worship = await source('Places of worship');
  run = { syncLogId: null, sourceId: heritage.id };
  // The List gives the site neither a point nor a line (#3068).
  await pool.query(`INSERT INTO experiences (id, name) VALUES ($1, 'Routes of Santiago (arrival fixture)')`, [ROUTES]);
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     VALUES ($1, $2, $3, '8868', 'auto', NOW())`,
    [ROUTES, heritage.kind_id, heritage.id],
  );
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, 'Périgueux Cathedral (arrival fixture)', ST_SetSRID(ST_MakePoint(0.7228, 45.1836), 4326))`,
    [CATHEDRAL],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     VALUES ($1, $2, $3, $4, 'auto', NOW())`,
    [CATHEDRAL, worship.kind_id, worship.id, CATHEDRAL_ITEM],
  );
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("a site's new lines under a source that holds no arrival (#3078)", () => {
  it('publishes the lines the List gives, as before', async () => {
    await writeComponentLines(ROUTES, [CADOUIN, BAZAS], run);

    expect(await arrivals()).toEqual([{ ref: '8868-003', state: 'auto' }, { ref: '8868-004', state: 'auto' }]);
    expect(await waitsOnItsCard()).toBe(false);
  });

  it("holds the lines read from Wikidata unread, the site's card asking a curator to read them", async () => {
    await writeComponentLines(ROUTES, [CADOUIN, BAZAS], run, { heldWhateverTheGate: true });

    expect(await arrivals()).toEqual([{ ref: '8868-003', state: 'pending' }, { ref: '8868-004', state: 'pending' }]);
    expect(await waitsOnItsCard()).toBe(true);
  });

  it('publishes a line read from Wikidata whose item a place readers are offered already is', async () => {
    await writeComponentLines(ROUTES, [PERIGUEUX, CADOUIN], run, { heldWhateverTheGate: true });

    expect(await arrivals()).toEqual([{ ref: '8868-001', state: 'auto' }, { ref: '8868-003', state: 'pending' }]);
  });

  it('holds a line read from Wikidata whose item an offered serial object holds, which the join leaves apart', async () => {
    const publicArt = await source('Public art');
    await pool.query(
      `INSERT INTO experiences (id, name, location) VALUES ($1, 'A work cast twice (arrival fixture)', ST_SetSRID(ST_MakePoint(0.73, 45.18), 4326))`,
      [WORK],
    );
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       VALUES ($1, $2, $3, $4, 'auto', NOW())`,
      [WORK, publicArt.kind_id, publicArt.id, WORK_ITEM],
    );
    const statement = (id: string) => `${WORK_ITEM}$1b2c3d4e-0000-4000-8000-00000000000${id}`;
    await writeCasts(WORK, [
      { key: statement('1'), name: 'Périgueux', lon: 0.7228, lat: 45.1836 },
      { key: statement('2'), name: 'Bordeaux', lon: -0.5792, lat: 44.8378 },
    ], { sourceId: publicArt.id, syncLogId: null });
    // The work is one readers are offered, claiming its item, and a whole.
    const work = (await pool.query<{ offered: boolean; whole: boolean; claims: boolean }>(
      `SELECT ${placeOfferedSql('e')} AS offered, place_is_whole(e.id) AS whole,
              EXISTS (SELECT 1 FROM place_identifiers WHERE experience_id = $1 AND scheme = 'wikidata'
                         AND value = $2 AND claims_identity) AS claims
         FROM experiences e WHERE e.id = $1`,
      [WORK, WORK_ITEM],
    )).rows[0];
    expect(work).toEqual({ offered: true, whole: true, claims: true });

    await writeComponentLines(ROUTES, [{ ...PERIGUEUX, item: WORK_ITEM }, CADOUIN], run, { heldWhateverTheGate: true });

    expect(await arrivals()).toEqual([{ ref: '8868-001', state: 'pending' }, { ref: '8868-003', state: 'pending' }]);
  });

  it('holds a line keyed by its code or its item as one keyed by the List, and the List naming it later takes its record', async () => {
    await writeComponentLines(ROUTES, [TYNE_COT, VEZELAY], run, { heldWhateverTheGate: true });

    expect(await arrivals()).toEqual([{ ref: '8868-FL08', state: 'pending' }, { ref: '8868-Q8868005', state: 'pending' }]);

    await writeComponentLines(ROUTES, [TYNE_COT, { ...VEZELAY, ref: '8868-077', item: undefined }], run);

    expect(await arrivals()).toEqual([{ ref: '8868-077', state: 'pending' }, { ref: '8868-FL08', state: 'pending' }]);
  });

  it('leaves a line it already holds as it is when Wikidata gives it again', async () => {
    await writeComponentLines(ROUTES, [CADOUIN], run, { heldWhateverTheGate: true });
    await pool.query(
      `UPDATE source_records SET curation_state = 'verified' WHERE source_id = $1 AND whole_id = $2`,
      [COMPONENT_SOURCE_ID, ROUTES],
    );
    await writeComponentLines(ROUTES, [CADOUIN, BAZAS], run, { heldWhateverTheGate: true });

    expect(await arrivals()).toEqual([{ ref: '8868-003', state: 'verified' }, { ref: '8868-004', state: 'pending' }]);
  });
});
