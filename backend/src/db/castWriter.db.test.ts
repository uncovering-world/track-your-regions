import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from './index.js';
import { writeCasts, type CastWrite } from './castWriter.js';
import { MEMBERSHIPS } from './membership.js';
import { admittedExternalIds } from '../services/sync/admission.js';

/**
 * A work cast more than once is a whole of its casts (ADR-0225 decision 24,
 * ADR-0232 decision 4), against PostgreSQL: each cast a place of its own, a
 * part of the reason `copy` through Public art's record of it in the work,
 * keyed by its coordinate statement; the work `none`, with no coordinate.
 *
 * *Maman* (Q180887) as Wikidata states it: four casts, each a coordinate
 * statement qualified with the place it stands at. The Gates of Hell, whose
 * one cast the catalogue holds stands at Heimplatz, Zurich. Everything is
 * deleted before and after; the dependants cascade.
 */

const MAMAN = 926100;
const GATES = 926200;
const FIXTURE = [926100, 926299];
const statement = (qid: string, id: string) => `${qid}$${id}`;
const BILBAO: CastWrite = { key: statement('Q180887', '7aa67150-4bde-58b7-c2eb-17ae6f3926e0'), name: 'Bilbao', lon: -2.932958, lat: 43.269189 };
const OTTAWA: CastWrite = { key: statement('Q180887', '1b2c3d4e-0000-4000-8000-000000000001'), name: 'Ottawa', lon: -75.697277, lat: 45.429333 };
const LONDON: CastWrite = { key: statement('Q180887', '1b2c3d4e-0000-4000-8000-000000000002'), name: 'London', lon: -0.099333, lat: 51.507694 };
const MINATO: CastWrite = { key: statement('Q180887', '1b2c3d4e-0000-4000-8000-000000000003'), name: 'Minato', lon: 139.7296602, lat: 35.6610104 };
const HEIMPLATZ: CastWrite = { key: statement('Q1130434', 'abcdef01-0000-4000-8000-000000000001'), name: 'Heimplatz', lon: 8.548, lat: 47.370 };

let publicArt = 0;
const run = () => ({ sourceId: publicArt, syncLogId: null });

async function clear(): Promise<void> {
  await pool.query(`DELETE FROM experiences WHERE id BETWEEN $1 AND $2
                       OR id IN (SELECT experience_id FROM ${MEMBERSHIPS} WHERE whole_id BETWEEN $1 AND $2)`, FIXTURE);
}

/** A Public art place in its kind, at its item's own point, as the run writes one. */
async function work(id: number, qid: string, name: string, at: [number, number]): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))`,
    [id, name, at[0], at[1]],
  );
  await pool.query(
    `INSERT INTO ${MEMBERSHIPS} (experience_id, kind_id, source_id, external_id, curation_state, published_at, reported_location)
     SELECT $1, s.kind_id, s.id, $2, 'auto', NOW(), ST_SetSRID(ST_MakePoint($4, $5), 4326) FROM experience_sources s WHERE s.id = $3`,
    [id, qid, publicArt, at[0], at[1]],
  );
}

interface CastRow { place: number; name: string; at: string | null; reason: string | null; key: string; missing: boolean }

/** The work's casts as the catalogue holds them, by key. */
async function castsOf(workId: number): Promise<CastRow[]> {
  return (await pool.query<CastRow>(
    `SELECT rec.experience_id AS place, e.name, ST_AsText(e.location) AS at, p.reason, rec.external_id AS key,
            rec.missing_since IS NOT NULL AS missing
       FROM ${MEMBERSHIPS} rec
       JOIN experiences e ON e.id = rec.experience_id
       LEFT JOIN experience_parts p ON p.whole_id = rec.whole_id AND p.part_id = rec.experience_id
      WHERE rec.whole_id = $1 AND rec.part_role = 'copy'
      ORDER BY rec.external_id`,
    [workId],
  )).rows;
}

async function groundOf(id: number): Promise<{ shape: string; location: string | null }> {
  return (await pool.query<{ shape: string; location: string | null }>(
    'SELECT shape, ST_AsText(location) AS location FROM experiences WHERE id = $1', [id],
  )).rows[0];
}

beforeEach(async () => {
  publicArt = (await pool.query<{ id: number }>("SELECT id FROM experience_sources WHERE name = 'Public art'")).rows[0].id;
  await clear();
  await work(MAMAN, 'Q180887', 'Maman', [139.7296602, 35.6610104]);
  await work(GATES, 'Q1130434', 'The Gates of Hell', [2.3158, 48.8553]);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a work cast more than once, a whole of its casts (ADR-0232 decision 4)', () => {
  it('writes each cast as a place of its own at its point, a part of the reason copy, and the work none', async () => {
    const written = await writeCasts(MAMAN, [BILBAO, OTTAWA, LONDON, MINATO], run());

    expect(written?.standing.map(cast => cast.name)).toEqual(['Bilbao', 'Ottawa', 'London', 'Minato']);
    // Each a place this write created, which the run counts (#2790).
    expect(written?.standing.every(cast => cast.created)).toBe(true);
    expect(written?.left).toEqual([]);
    const casts = await castsOf(MAMAN);
    expect(casts).toHaveLength(4);
    expect(casts.every(cast => cast.reason === 'copy' && !cast.missing)).toBe(true);
    expect(casts.find(cast => cast.key === BILBAO.key)).toMatchObject({ name: 'Bilbao', at: 'POINT(-2.932958 43.269189)' });
    // The work stands nowhere of its own: every cast is it.
    expect(await groundOf(MAMAN)).toEqual({ shape: 'none', location: null });
  });

  it('makes a work of one cast none too, as the Gates of Hell at Heimplatz, never an area around it', async () => {
    await writeCasts(GATES, [HEIMPLATZ], run());

    expect(await castsOf(GATES)).toEqual([expect.objectContaining({ name: 'Heimplatz', reason: 'copy' })]);
    expect(await groundOf(GATES)).toEqual({ shape: 'none', location: null });
  });

  it('finds a cast again by its statement however far it moved, its place and visits kept', async () => {
    const first = await writeCasts(MAMAN, [BILBAO, LONDON], run());
    const london = first!.standing.find(cast => cast.key === LONDON.key)!.placeId;

    // Tate Modern's cast moved across the river, its statement the same.
    const again = await writeCasts(MAMAN, [BILBAO, { ...LONDON, lon: -0.1276, lat: 51.5072 }], run());

    expect(again!.standing.find(cast => cast.key === LONDON.key)!.placeId).toBe(london);
    expect(again!.standing.some(cast => cast.created)).toBe(false);
    expect(await castsOf(MAMAN)).toHaveLength(2);
    expect((await groundOf(london)).location).toBe('POINT(-0.1276 51.5072)');
    // No gate holds a cast: what its record reports is accepted (ADR-0287).
    const { rows } = await pool.query(
      `SELECT accepted_name, ST_AsText(accepted_location) AS at, accepted_location = reported_location AS agrees
         FROM source_records WHERE experience_id = $1`, [london],
    );
    expect(rows).toEqual([{ accepted_name: 'London', at: 'POINT(-0.1276 51.5072)', agrees: true }]);
  });

  it("ends the listing of a cast the source no longer reads, keeping its place, and opens it again when it returns", async () => {
    await writeCasts(MAMAN, [BILBAO, OTTAWA, LONDON, MINATO], run());
    const london = (await castsOf(MAMAN)).find(cast => cast.key === LONDON.key)!.place;

    const gone = await writeCasts(MAMAN, [BILBAO, OTTAWA, MINATO], run());
    expect(gone?.left).toEqual([london]);
    // A cast whose listing ended is no longer a part of the work.
    expect((await castsOf(MAMAN)).find(cast => cast.key === LONDON.key)).toMatchObject({ place: london, missing: true, reason: null });
    // The next write answers it again, so a withdrawal of its point that failed is made then.
    expect((await writeCasts(MAMAN, [BILBAO, OTTAWA, MINATO], run()))?.left).toEqual([london]);

    const back = await writeCasts(MAMAN, [BILBAO, OTTAWA, LONDON, MINATO], run());
    expect(back?.left).toEqual([]);
    expect((await castsOf(MAMAN)).find(cast => cast.key === LONDON.key)).toMatchObject({ place: london, missing: false, reason: 'copy' });
  });

  it('writes no cast read at 0°, 0°, and ends the listing of one held before (#2766)', async () => {
    await writeCasts(MAMAN, [BILBAO, LONDON], run());
    const london = (await castsOf(MAMAN)).find(cast => cast.key === LONDON.key)!.place;

    // London's statement now reads Point(0 0), a coordinate read from nothing.
    const written = await writeCasts(MAMAN, [BILBAO, { ...LONDON, lon: 0, lat: 0 }], run());
    expect(written?.standing.map(cast => cast.key)).toEqual([BILBAO.key]);
    expect(written?.left).toEqual([london]);
    expect(await writeCasts(GATES, [{ key: 'Q1049887$00000000-0000-0000-0000-000000000000', name: 'Nowhere', lon: 0, lat: 0 }], run()))
      .toEqual({ standing: [], left: [] });
  });

  it('ends every cast of a work the source reads in one place again, and touches nothing of a work it never cast', async () => {
    await writeCasts(MAMAN, [BILBAO, OTTAWA], run());

    const ended = await writeCasts(MAMAN, [], run());
    expect(ended?.left).toHaveLength(2);
    expect((await castsOf(MAMAN)).every(cast => cast.missing && cast.reason === null)).toBe(true);
    // No part is left, so the work is a place at the point its record reports again.
    expect(await groundOf(MAMAN)).toEqual({ shape: 'point', location: 'POINT(139.7296602 35.6610104)' });
    expect(await writeCasts(GATES, [], run())).toEqual({ standing: [], left: [] });
  });

  it("keeps a curator's name on a cast the source reads again", async () => {
    await writeCasts(MAMAN, [MINATO], run());
    const minato = (await castsOf(MAMAN))[0].place;
    await pool.query(
      `UPDATE experiences SET name = 'Roppongi Hills', curated_fields = array_append(curated_fields, 'name') WHERE id = $1`,
      [minato],
    );

    await writeCasts(MAMAN, [MINATO], run());

    expect((await castsOf(MAMAN))[0].name).toBe('Roppongi Hills');
  });

  it('leaves the name and the point of a cast in a kind of its own to its sources', async () => {
    const london = (await writeCasts(MAMAN, [BILBAO, LONDON], run()))!.standing.find(cast => cast.key === LONDON.key)!.placeId;
    await pool.query(
      `INSERT INTO ${MEMBERSHIPS} (experience_id, kind_id, source_id, external_id, curation_state, published_at, reported_name, accepted_name,
                                   reported_location, accepted_location)
       SELECT $1, s.kind_id, s.id, 'Q9261001', 'auto', NOW(), 'Maman at Tate Modern', 'Maman at Tate Modern', p.at, p.at
         FROM experience_sources s, ST_SetSRID(ST_MakePoint(-0.0994, 51.5076), 4326) AS p(at) WHERE s.id = $2`, [london, publicArt],
    );

    await writeCasts(MAMAN, [BILBAO, { ...LONDON, name: 'London, again', lon: -0.1276 }], run());

    expect((await castsOf(MAMAN)).find(cast => cast.key === LONDON.key))
      .toMatchObject({ place: london, name: 'Maman at Tate Modern', at: 'POINT(-0.0994 51.5076)' });
  });

  it('keeps one place for a cast the source states under two works, a part of both', async () => {
    // The Thinker began as a figure of the Gates of Hell, and a cast of it can be stated part of both.
    const THINKER = 926150;
    await work(THINKER, 'Q18003128', 'The Thinker', [2.315, 48.855]);
    await writeCasts(GATES, [HEIMPLATZ], run());

    const written = await writeCasts(THINKER, [HEIMPLATZ], run());
    const [inGates] = await castsOf(GATES);
    expect(written?.standing.map(cast => cast.placeId)).toEqual([inGates.place]);
    // A record in the second work, on the place the first one's created: no place created.
    expect(written?.standing.map(cast => cast.created)).toEqual([false]);
    expect(await castsOf(THINKER)).toEqual([inGates]);
  });

  it('leaves a cast one work stops naming standing while the other still holds it, and answers it once neither does', async () => {
    const THINKER = 926150;
    await work(THINKER, 'Q18003128', 'The Thinker', [2.315, 48.855]);
    await writeCasts(GATES, [HEIMPLATZ], run());
    await writeCasts(THINKER, [HEIMPLATZ], run());
    const [shared] = await castsOf(GATES);

    // The Thinker no longer names the cast; the Gates of Hell still does, so its pin stays.
    expect((await writeCasts(THINKER, [], run()))?.left).toEqual([]);
    expect(await castsOf(GATES)).toEqual([shared]);
    expect((await castsOf(THINKER))[0]).toMatchObject({ place: shared.place, missing: true });

    expect((await writeCasts(GATES, [], run()))?.left).toEqual([shared.place]);
  });

  it("leaves a cast's record out of the source's list: no sweep admits, refuses or misses it", async () => {
    await writeCasts(MAMAN, [BILBAO], run());

    const admitted = await admittedExternalIds(publicArt);
    expect(admitted.has('Q180887')).toBe(true);
    expect(admitted.has(BILBAO.key)).toBe(false);
  });

  it('refuses a statement id as the key of a record in a kind, and from a source whose ids are no Wikidata items', async () => {
    await expect(pool.query(
      `INSERT INTO ${MEMBERSHIPS} (experience_id, kind_id, source_id, external_id)
       SELECT $1, s.kind_id, s.id, $2 FROM experience_sources s WHERE s.id = $3`,
      [GATES, HEIMPLATZ.key, publicArt],
    )).rejects.toThrow(/does not fit the wikidata scheme/);
    await expect(pool.query(
      `INSERT INTO ${MEMBERSHIPS} (experience_id, whole_id, source_id, external_id, part_role)
       SELECT $1, $2, s.id, $3, 'copy' FROM experience_sources s WHERE s.name = 'UNESCO World Heritage Sites'`,
      [GATES, MAMAN, HEIMPLATZ.key],
    )).rejects.toThrow(/does not fit the whc-site scheme/);
  });
});
