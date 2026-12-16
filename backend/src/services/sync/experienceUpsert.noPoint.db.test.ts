import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { upsertExperienceRecord, type ExperienceUpsertParams } from './experienceUpsert.js';

/**
 * A World Heritage site that UNESCO sends with no point and no component is still on the List.
 * The run writes it as a place of shape none, with a record that reports no coordinate.
 * Its parts then arrive from other sources (ADR-0218 decision 3, #3068).
 * Against PostgreSQL, since the shape and the ground are the database's to derive.
 * The fixture is the Routes of Santiago de Compostela in France under an id of the fixture's own.
 */

const ROUTES_WHC = '986801';
/** The Tour Saint-Jacques in Paris, the one point the List once gave the routes. */
const TOUR_SAINT_JACQUES = { lon: 2.3488, lat: 48.8579 };

let unesco = 0;

const routes = (): ExperienceUpsertParams => ({
  sourceId: unesco,
  externalId: ROUTES_WHC,
  name: 'Routes of Santiago de Compostela in France',
  nameLocal: { en: 'Routes of Santiago de Compostela in France' },
  subtitle: null,
  description: null,
  type: 'cultural',
  tags: [],
  lon: null,
  lat: null,
  imageUrl: null,
  metadata: { unescoUrl: `https://whc.unesco.org/en/list/${ROUTES_WHC}` },
});

async function clear(): Promise<void> {
  await pool.query(
    'DELETE FROM experiences WHERE id IN (SELECT experience_id FROM source_records WHERE source_id = $1 AND external_id = $2)',
    [unesco, ROUTES_WHC],
  );
}

interface Ground { shape: string; lon: number | null; lat: number | null; pinned: boolean; reported: boolean }

/** The place's shape, coordinate and pin, and whether its UNESCO record reports a coordinate. */
async function ground(placeId: number | null): Promise<Ground> {
  const result = await pool.query<Ground>(
    `SELECT e.shape, round(ST_X(e.location)::numeric, 4)::float8 AS lon, round(ST_Y(e.location)::numeric, 4)::float8 AS lat,
            e.pin IS NOT NULL AS pinned, r.reported_location IS NOT NULL AS reported
       FROM experiences e JOIN source_records r ON r.experience_id = e.id AND r.source_id = $2
      WHERE e.id = $1`,
    [placeId, unesco],
  );
  return result.rows[0];
}

const UNLOCATED: Ground = { shape: 'none', lon: null, lat: null, pinned: false, reported: false };
const AT_THE_TOWER: Ground = { shape: 'point', ...TOUR_SAINT_JACQUES, pinned: true, reported: true };

/** The fields a run's changeset files. */
const filed = (outcome: Awaited<ReturnType<typeof upsertExperienceRecord>>) =>
  outcome.changeSet.changedFields.map(change => change.field);

beforeAll(async () => {
  const source = await pool.query<{ id: number }>(
    "SELECT id FROM experience_sources WHERE name = 'UNESCO World Heritage Sites'",
  );
  expect(source.rowCount).toBe(1);
  unesco = source.rows[0].id;
});
beforeEach(clear);
afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a World Heritage site sent with no point (#3068)', () => {
  it('is written as a place of shape none, its record reporting no coordinate', async () => {
    const outcome = await upsertExperienceRecord(routes());

    expect(outcome.experienceId).toBeGreaterThan(0);
    expect(await ground(outcome.experienceId)).toEqual(UNLOCATED);
  });

  it('stands where the record once put it, unasked, once the record stops reporting a point', async () => {
    const sited = await upsertExperienceRecord({ ...routes(), ...TOUR_SAINT_JACQUES });
    expect(await ground(sited.experienceId)).toEqual(AT_THE_TOWER);

    // Twice: the first silent run still finds the point on the record's earlier view.
    const firstSilent = await upsertExperienceRecord(routes());
    expect(filed(firstSilent)).not.toContain('location');
    expect(await ground(sited.experienceId)).toEqual({ ...AT_THE_TOWER, reported: false });

    const secondSilent = await upsertExperienceRecord(routes());
    expect(secondSilent.experienceId).toBe(sited.experienceId);
    expect(filed(secondSilent)).not.toContain('location');
    expect(await ground(sited.experienceId)).toEqual({ ...AT_THE_TOWER, reported: false });
  });

  it('takes the first point its record reports', async () => {
    const unlocated = await upsertExperienceRecord(routes());
    expect(await ground(unlocated.experienceId)).toEqual(UNLOCATED);

    await upsertExperienceRecord({ ...routes(), ...TOUR_SAINT_JACQUES });
    expect(await ground(unlocated.experienceId)).toEqual(AT_THE_TOWER);
  });

  it('proposes no move of a coordinate the next run still does not report', async () => {
    const first = await upsertExperienceRecord(routes());
    expect(await ground(first.experienceId)).toEqual(UNLOCATED);

    const again = await upsertExperienceRecord(routes());
    expect(again.experienceId).toBe(first.experienceId);
    expect(filed(again)).not.toContain('location');
    expect(await ground(again.experienceId)).toEqual(UNLOCATED);
  });
});
