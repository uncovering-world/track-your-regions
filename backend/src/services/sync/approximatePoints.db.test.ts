import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { COMPONENT_SOURCE_ID } from '../../db/membership.js';
import { recordRoughSql } from '../../db/placePins.js';
import { writeComponentLines } from './componentLineWriter.js';

/**
 * The World Heritage run records how roughly the list placed each component
 * (#1853) on the line's record, and every reader reads it through
 * `recordRoughSql`, against the place the record is on. The fixture is
 * Echmiatsin and Zvartnots (1011) as the list gives it: three components on
 * the property's own point, one given to the second, and the Longmen Grottoes'
 * kind of point, to the whole minute. Ids are the fixture's own, deleted
 * before and after.
 */

const SITE = 9853;
const UNESCO = 1;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id IN (SELECT part_id FROM experience_parts WHERE whole_id = $1)', [SITE]);
  await pool.query('DELETE FROM experiences WHERE id = $1', [SITE]);
}

/** Each line as a reader reads it, off its record and the place it is on. */
const read = async () => (await pool.query<{ ref: string; approximate: string | null }>(
  `SELECT rec.external_id AS ref, ${recordRoughSql('rec', 'e')} AS approximate
     FROM source_records rec JOIN experiences e ON e.id = rec.experience_id
    WHERE rec.source_id = $2 AND rec.whole_id = $1
    ORDER BY rec.external_id, ST_X(rec.reported_location)`, [SITE, COMPONENT_SOURCE_ID],
)).rows;

/** What each line's record says of the list's coordinate. */
const records = async () => (await pool.query<{ ref: string; rough: string | null }>(
  `SELECT external_id AS ref, reported_location_rough AS rough FROM source_records
    WHERE source_id = $2 AND whole_id = $1 ORDER BY external_id, ST_X(reported_location)`, [SITE, COMPONENT_SOURCE_ID],
)).rows;

/** A curator's claim on the coordinate of the part the line `ref` is on. */
const claim = (ref: string, fields: string[]) => pool.query(
  `UPDATE experiences SET curated_fields = $3::varchar[]
    WHERE id = (SELECT experience_id FROM source_records WHERE source_id = 10 AND whole_id = $1 AND external_id = $2)`,
  [SITE, ref, fields],
);

const RUN = { syncLogId: null, sourceId: UNESCO };

const SHARED = { lon: 44.2951388889, lat: 40.1593055556 };
const lines = [
  { ref: '1011-001', name: 'Mother Cathedral of Echmiatsin', ...SHARED },
  { ref: '1011-002', name: 'Church Saint Gayaneh', ...SHARED },
  { ref: '1011-003', name: 'Cemetery of Congregation', ...SHARED },
  { ref: '1011-006', name: 'Archaeological site of Zvartnots', lon: 44.3246388889, lat: 40.1586666667 },
  { ref: '1011-007', name: 'A component to the whole minute', lon: 44.3, lat: 40.15 },
];
const MARKS = [
  { ref: '1011-001', approximate: 'shared' },
  { ref: '1011-002', approximate: 'shared' },
  { ref: '1011-003', approximate: 'shared' },
  { ref: '1011-006', approximate: null },
  { ref: '1011-007', approximate: 'whole-minute' },
];

beforeEach(async () => {
  await clear();
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, 'Echmiatsin fixture', ST_SetSRID(ST_MakePoint(44.2951388889, 40.1593055556), 4326))`,
    [SITE],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, '9853', 'verified', NOW() FROM experience_sources s WHERE s.id = $2`,
    [SITE, UNESCO],
  );
});

/** The area UNESCO inscribed, on the site's World Heritage membership (#2648). */
const inscribe = (hectares: number) => pool.query(
  `INSERT INTO record_heritage_inscriptions (record_id, area_ha)
   SELECT id, $2 FROM source_records WHERE experience_id = $1 AND kind_id = 1
   ON CONFLICT (record_id) DO UPDATE SET area_ha = EXCLUDED.area_ha`, [SITE, hectares],
);

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('how roughly the list placed a component', () => {
  it('records a shared point and a whole minute, and nothing for a point given to the second', async () => {
    await writeComponentLines(SITE, lines, RUN);

    expect(await records()).toEqual(MARKS.map(({ ref, approximate }) => ({ ref, rough: approximate })));
    expect(await read()).toEqual(MARKS);
  });

  it('reads a component a curator placed as placed, whatever the record holds', async () => {
    await writeComponentLines(SITE, lines, RUN);
    await claim('1011-007', ['location']);
    // A second run with a component more, so the writer leaves its fast path.
    const added = { ref: '1011-008', name: 'A component given to the second', lon: 44.3112222222, lat: 40.1612777778 };
    await writeComponentLines(SITE, [...lines, added], RUN);

    const after = await read();
    expect(after.find(p => p.ref === '1011-007')?.approximate).toBeNull();
    expect(after.find(p => p.ref === '1011-001')?.approximate).toBe('shared');
    expect(after.find(p => p.ref === '1011-008')?.approximate).toBeNull();
    expect((await records()).find(r => r.ref === '1011-007')?.rough).toBe('whole-minute');
  });

  it('judges each line of a reference listed once per country by its own coordinate', async () => {
    // One reference, two countries: one line to the whole minute, one given to the second.
    await writeComponentLines(SITE, [
      { ref: '1011-009', name: 'Across the border (one side)', lon: 44.3, lat: 40.15 },
      { ref: '1011-009', name: 'Across the border (other side)', lon: 44.3112222222, lat: 40.1612777778 },
    ], RUN);

    expect((await records()).map(row => row.rough)).toEqual(['whole-minute', null]);
  });

  it('leaves a line that stands for a site ten times its minute unmarked (#1903)', async () => {
    // The Okavango Delta, 2 023 590 ha, given one point to the whole minute: it stands for the delta well enough.
    await inscribe(2023590);
    await writeComponentLines(SITE, [{ ref: '9853', name: 'Okavango fixture', lon: 22.9, lat: -19.3 }], RUN);
    expect(await records()).toEqual([{ ref: '9853', rough: null }]);
  });

  it("still marks a compact site's own line (#1903)", async () => {
    // The Longmen Grottoes, 331 ha, whose list point stands 10 km from the caves: still asked.
    await inscribe(331);
    await writeComponentLines(SITE, [{ ref: '9853', name: 'Longmen fixture', lon: 112.4666666667, lat: 34.4666666667 }], RUN);
    expect(await records()).toEqual([{ ref: '9853', rough: 'whole-minute' }]);
  });

  it('marks the same line again when only the site\'s area crosses its minute ten times', async () => {
    const wholeSite = [{ ref: '9853', name: 'Okavango fixture', lon: 22.9, lat: -19.3 }];
    await inscribe(331);
    await writeComponentLines(SITE, wholeSite, RUN);
    expect(await records()).toEqual([{ ref: '9853', rough: 'whole-minute' }]);

    // The same line offered again: only the area moved, past the fast path that leaves records as they are.
    await inscribe(2023590);
    await writeComponentLines(SITE, wholeSite, RUN);
    expect(await records()).toEqual([{ ref: '9853', rough: null }]);
  });
});

describe("the line's record holds how roughly the list placed it", () => {
  it('holds the list\'s view whatever a curator made of the part, and the reading follows the claim', async () => {
    await writeComponentLines(SITE, lines, RUN);

    // A curator who keeps the list's point answers where it stands: same coordinate, a claim on it.
    await claim('1011-007', ['location']);
    expect((await read()).find(p => p.ref === '1011-007')?.approximate).toBeNull();
    expect((await records()).find(r => r.ref === '1011-007')?.rough).toBe('whole-minute');
    // The claim taken back, the part is the list's rough one again, with no run in between.
    await claim('1011-007', []);
    expect((await read()).find(p => p.ref === '1011-007')?.approximate).toBe('whole-minute');
  });

  it('reads a part that no longer stands at its line\'s coordinate as placed', async () => {
    await writeComponentLines(SITE, lines, RUN);
    await pool.query(
      `UPDATE experiences SET location = ST_SetSRID(ST_MakePoint(44.3001, 40.1501), 4326)
        WHERE id = (SELECT experience_id FROM source_records WHERE source_id = 10 AND whole_id = $1 AND external_id = '1011-007')`,
      [SITE],
    );
    expect((await read()).find(p => p.ref === '1011-007')?.approximate).toBeNull();
  });

  it('is written again by a run whose list reads otherwise, past the fast path', async () => {
    await writeComponentLines(SITE, lines, RUN);
    await pool.query(
      `UPDATE source_records SET reported_location_rough = NULL WHERE source_id = $2 AND whole_id = $1`,
      [SITE, COMPONENT_SOURCE_ID],
    );
    await writeComponentLines(SITE, lines, RUN);
    expect((await records()).map(r => r.rough)).toEqual(['shared', 'shared', 'shared', null, 'whole-minute']);
  });
});
