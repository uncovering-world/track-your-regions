import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { COMPONENT_SOURCE_ID } from '../../db/membership.js';
import { queryWithdrawn } from './reviewQueueContents.js';
import { writeComponentLines, type ComponentLine } from '../../services/sync/componentLineWriter.js';

/**
 * A serial site whose list UNESCO renumbers keeps one part per component
 * (#2182), against PostgreSQL. Western Tien-Shan (1490) on the development
 * catalogue: the run of 2026-10-25 met a list renumbered from 13 components to
 * 11, read each new number as the component the old number had named, and made
 * a second part of every reserve, while the two numbers that left the list,
 * 1490-012 and 1490-013, were asked about as lost though the Chatkal reserve's
 * two areas are still listed under 1490-010 and 1490-011.
 *
 * The fixture keeps the coordinates of the real list: the Maidantal area
 * renumbered at its point, the Bashkizilsay area renumbered and moved 3.5 km,
 * the Boraldaitau area renumbered and moved 85 km onto the number the dropped
 * Karabastau area held, the Karatau reserve moved 1.9 km under its own number,
 * and the Karabastau area dropped. Each line is its part's record in the site
 * (`componentLineWriter.ts`), paired with the record it already has.
 */

const SITE = 9953;

/** A line of the list, which in this fixture always carries its name. */
type Line = ComponentLine & { name: string };

const KARATAU: Line = { name: 'Karatau State Nature Reserve', ref: '1490-001', lon: 68.6789, lat: 43.7333 };
const KARABASTAU: Line = { name: 'Aksu-Jabagly State Nature Reserve – Karabastau paleontological area', ref: '1490-003', lon: 69.9150, lat: 42.9400 };
const BORALDAITAU: Line = { name: 'Sairam-Ugam State National Nature Park – Boraldaitau area', ref: '1490-005', lon: 70.0135, lat: 41.9577 };
const MAIDANTAL: Line = { name: 'The Chatkal State Biosphere Nature Reserve – Maidantal area', ref: '1490-012', lon: 70.2550, lat: 41.3014 };
const BASHKIZILSAY: Line = { name: 'The Chatkal State Biosphere Nature Reserve – Bashkizilsay area', ref: '1490-013', lon: 69.9342, lat: 41.2100 };

const BEFORE = [KARATAU, KARABASTAU, BORALDAITAU, MAIDANTAL, BASHKIZILSAY];
const AFTER: Line[] = [
  { ...KARATAU, lat: 43.7167 },
  { ...BORALDAITAU, ref: '1490-003', lon: 70.2211, lat: 42.7158 },
  { ...MAIDANTAL, ref: '1490-010' },
  { ...BASHKIZILSAY, ref: '1490-011', lon: 69.8917 },
];
const MOVED: Array<[Line, string]> = [[BORALDAITAU, '1490-003'], [BASHKIZILSAY, '1490-011'], [KARATAU, '1490-001']];

let run: { sourceId: number; syncLogId: number | null };
let sourceId: number;

interface PartRow {
  part_id: number;
  record_id: number;
  ref: string;
  part_name: string;
  missing: boolean;
  line_lon: number | null;
  lon: number | null;
  lat: number | null;
}

/** Each part of the site with its record in it, by the name the part carries. */
async function parts(): Promise<Map<string, PartRow>> {
  const rows = (await pool.query<PartRow>(
    `SELECT p.part_id, rec.id AS record_id, rec.external_id AS ref, e.name AS part_name,
            rec.missing_since IS NOT NULL AS missing, ST_X(rec.reported_location) AS line_lon,
            ST_X(e.location) AS lon, ST_Y(e.location) AS lat
       FROM experience_parts p
       JOIN source_records rec ON rec.experience_id = p.part_id AND rec.whole_id = p.whole_id AND rec.source_id = $2
       JOIN experiences e ON e.id = p.part_id
      WHERE p.whole_id = $1 AND p.reason = 'component'`, [SITE, COMPONENT_SOURCE_ID],
  )).rows;
  return new Map(rows.map(row => [row.part_name, row]));
}

/** The withdrawn card's lines for the site, as the review queue reads them. */
async function withdrawnCard(): Promise<Array<{ name: string; replacedRef: string | null }>> {
  const result = await queryWithdrawn({ scopeFilter: 'TRUE', sourceFilter: 'AND TRUE', params: [0], ids: [SITE] });
  const lines = (result.rows[0]?.withdrawn_points ?? []) as Array<{ name: string; replacedRef: string | null }>;
  return lines.map(line => ({ name: line.name, replacedRef: line.replacedRef }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

async function gate(on: boolean): Promise<void> {
  await pool.query('UPDATE experience_sources SET requires_curation = $2 WHERE id = $1', [sourceId, on]);
}

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id IN (SELECT part_id FROM experience_parts WHERE whole_id = $1)', [SITE]);
  await pool.query('DELETE FROM experiences WHERE id = $1', [SITE]);
}

let wasGated: boolean;

beforeEach(async () => {
  await clear();
  const source = (await pool.query<{ id: number; kind_id: number; requires_curation: boolean }>(
    `SELECT id, kind_id, requires_curation FROM experience_sources WHERE name = 'UNESCO World Heritage Sites'`,
  )).rows[0];
  sourceId = source.id;
  wasGated ??= source.requires_curation;
  await gate(false);
  run = { syncLogId: null, sourceId };
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, 'Western Tien-Shan (renumbering fixture)', ST_SetSRID(ST_MakePoint(70.27, 42.40), 4326))`,
    [SITE],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     VALUES ($1, $2, $3, '9953', 'auto', NOW())`,
    [SITE, source.kind_id, sourceId],
  );
  await writeComponentLines(SITE, BEFORE, run);
});

afterAll(async () => {
  await clear();
  if (wasGated !== undefined) await gate(wasGated);
  await pool.end();
});

describe('a renumbered list keeps one part per component (#2182)', () => {
  it('keeps a component renumbered at its point on its one record, under the new number', async () => {
    const before = (await parts()).get(MAIDANTAL.name)!;
    await writeComponentLines(SITE, AFTER, run);

    const maidantal = (await parts()).get(MAIDANTAL.name)!;
    expect(maidantal).toMatchObject({
      part_id: before.part_id, record_id: before.record_id, ref: '1490-010', missing: false,
    });
  });

  it('moves a moved component, renumbered or not, on the record and the part it had, without a gate', async () => {
    const before = await parts();
    await writeComponentLines(SITE, AFTER, run);
    const after = await parts();

    // No part is made: the five components are the five parts they were.
    expect([...after.values()].map(p => p.part_id).sort()).toEqual([...before.values()].map(p => p.part_id).sort());
    for (const [component, ref] of MOVED) {
      const part = after.get(component.name)!;
      expect(part).toMatchObject({
        part_id: before.get(component.name)!.part_id, record_id: before.get(component.name)!.record_id, ref, missing: false,
      });
      const arrival = AFTER.find(line => line.name === component.name)!;
      expect(part.lon).toBeCloseTo(arrival.lon, 4);
      expect(part.lat).toBeCloseTo(arrival.lat, 4);
    }
    // The component the list dropped keeps its part, its record marked (ADR-0216).
    expect(after.get(KARABASTAU.name)).toMatchObject({ ref: '1490-003', missing: true });
  });

  it('keeps two records under 1490-003 in the site, the dropped Karabastau area\'s and the renumbered Boraldaitau area\'s (ADR-0198)', async () => {
    await writeComponentLines(SITE, AFTER, run);
    const after = await parts();

    // A reference is not a record's key: the list gave 1490-003 to the Karabastau
    // area and now gives it to the Boraldaitau area, two places, each its own record.
    const records = await pool.query<{ experience_id: number }>(
      `SELECT experience_id FROM source_records
        WHERE whole_id = $1 AND source_id = $2 AND external_id = '1490-003' ORDER BY experience_id`,
      [SITE, COMPONENT_SOURCE_ID],
    );
    expect(records.rows.map(row => row.experience_id))
      .toEqual([after.get(KARABASTAU.name)!.part_id, after.get(BORALDAITAU.name)!.part_id].sort((a, b) => a - b));
  });

  it('asks about the dropped component alone as gone, and about no renumbered one', async () => {
    await writeComponentLines(SITE, AFTER, run);

    expect(await withdrawnCard()).toEqual([{ name: KARABASTAU.name, replacedRef: null }]);
  });

  it('holds each moved component on its own record, its part where readers see it, under a gate', async () => {
    const before = await parts();
    await gate(true);
    let written: Awaited<ReturnType<typeof writeComponentLines>>;
    try {
      written = await writeComponentLines(SITE, AFTER, run);
    } finally {
      await gate(false);
    }
    const after = await parts();

    expect([...after.values()].map(p => p.part_id).sort()).toEqual([...before.values()].map(p => p.part_id).sort());
    for (const [component, ref] of MOVED) {
      const part = after.get(component.name)!;
      // The record takes the new number; its view and the part stay where readers see them until a curator publishes the move.
      expect(part).toMatchObject({ record_id: before.get(component.name)!.record_id, ref, missing: false });
      expect(part.line_lon).toBeCloseTo(component.lon, 6);
      expect(part.lon).toBeCloseTo(component.lon, 4);
      const change = written.delta.changed.find(entry => entry.item.ref === ref)!;
      expect(change.fields.filter(field => field.held).map(field => field.field)).toEqual(['location']);
    }
    expect(after.get(MAIDANTAL.name)!.ref).toBe('1490-010');
    expect(after.get(KARABASTAU.name)!.missing).toBe(true);
  });

  it('keeps a record under the number that stayed, though a namesake under a new number is listed first', async () => {
    const before = (await parts()).get(MAIDANTAL.name)!;
    // Two numbers, one name, one spot, the new one first: the record is the
    // number that names it, and the namesake arrives as a component of its own.
    await writeComponentLines(SITE, [
      { ...MAIDANTAL, ref: '1490-014' }, KARATAU, KARABASTAU, BORALDAITAU, MAIDANTAL, BASHKIZILSAY,
    ], run);

    const kept = await pool.query<{ external_id: string; missing: boolean }>(
      'SELECT external_id, missing_since IS NOT NULL AS missing FROM source_records WHERE id = $1', [before.record_id],
    );
    expect(kept.rows[0]).toEqual({ external_id: '1490-012', missing: false });
    const named = await pool.query<{ external_id: string }>(
      `SELECT external_id FROM source_records
        WHERE whole_id = $1 AND source_id = $2 AND reported_name = $3 AND missing_since IS NULL
        ORDER BY external_id`, [SITE, COMPONENT_SOURCE_ID, MAIDANTAL.name],
    );
    expect(named.rows.map(row => row.external_id)).toEqual(['1490-012', '1490-014']);
  });

  it('writes the renumbered list again without a change', async () => {
    await writeComponentLines(SITE, AFTER, run);
    const first = await parts();
    await writeComponentLines(SITE, AFTER, run);
    expect(await parts()).toEqual(first);
  });
});
