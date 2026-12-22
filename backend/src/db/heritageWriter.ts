/**
 * The writes to what UNESCO's list says of a World Heritage Site (#2648): the
 * inscription's criteria and area (`record_heritage_inscriptions`) and the
 * stays on the List of World Heritage in Danger (`record_danger_periods`),
 * each keyed by the site's World Heritage membership
 * (`db/init/10-world-heritage.sql`). The periods the site is on the List are
 * its listings, which every membership holds and `listingWriter.ts` writes;
 * `heritageOf` reads them with the rest. The inscribed areas of the site's
 * components are in the first table too, each on the component's record in the
 * site (`writeComponentAreas`, #2811).
 *
 * The two tables' writer is this module alone, which the backend lint holds
 * (`HERITAGE_WRITE_RULES`, ADR-0069). Every write is made under the place's lock
 * and requires its `LockedExperience`, so a run writing a site and a curator
 * answering it never interleave. Whether to write (the gate, a curator's claim)
 * is the caller's: `services/sync/heritageWrites.ts` for a run and the
 * publish of a held change, `heritageCorrectionController.ts` for a curator.
 *
 * A list is written whole and in time order: the writer numbers it, takes off
 * the rows past its length and rewrites only a row that differs, so a run that
 * reads what it read writes nothing.
 */

import type { PoolClient } from 'pg';
import { outerDaysOf } from '@tyr/shared/lifetime';
import type { HeritageCriterion } from '@tyr/shared/heritage';
import type { LockedExperience } from './experienceWriter.js';
import { listingsOf, type StoredListing } from './listingWriter.js';
import { dateColumns, dateOf } from './periodRows.js';
import type { SourcedDate } from './placePeriodsWriter.js';
import { DECIDED_TEXT, requireDecider, statedByOf, type DecidedRow, type StatedBy } from './statedBy.js';

/** One period on a list, as a source or a curator states it. */
export interface HeritagePeriod {
  /** When it began; null where that is not known. */
  from: SourcedDate | null;
  ended: boolean;
  /** When it ended; null on an open period, and on one that ended at a date not known. */
  until: SourcedDate | null;
}

export type StoredStay = HeritagePeriod & StatedBy;

/** What the inscription says: its criteria and its area, each null where none is given. */
export interface Inscription {
  criteria: HeritageCriterion[] | null;
  areaHa: number | null;
}

/** One component's areas, on its record in the site: each null where it has none. */
export interface ComponentAreas {
  areaHa: number | null;
  /** Its buffer zone's area. */
  bufferHa: number | null;
  /** The Wikidata item the areas were read from; null where there are none. */
  item: string | null;
}

/** What a World Heritage membership holds. `inscription` is null where no row was written yet. */
export interface HeldHeritage {
  inscription: Inscription | null;
  stays: StoredStay[];
  listings: StoredListing[];
}

const PERIOD_COLUMNS = [
  ['from_year', 'integer'], ['from_month', 'smallint'], ['from_day', 'smallint'], ['from_span', 'text'],
  ['from_circa', 'boolean'], ['from_property', 'text'], ['from_statement', 'text'], ['ended', 'boolean'],
  ['until_year', 'integer'], ['until_month', 'smallint'], ['until_day', 'smallint'], ['until_span', 'text'],
  ['until_circa', 'boolean'], ['until_property', 'text'], ['until_statement', 'text'],
  ['from_first', 'integer'], ['until_last', 'integer'], ['source_id', 'integer'], ['decided_by', 'integer'],
] as const;

/** A stay as the row its table holds, numbered. A period's outer days come from `outerDaysOf`, the one statement of that rule. */
function rowOf(period: StoredStay, ordinal: number): Record<string, unknown> {
  requireDecider(period);
  const { fromFirst, untilLast } = outerDaysOf(period);
  return {
    ordinal, ...dateColumns('from', period.from), ended: period.ended, ...dateColumns('until', period.until),
    from_first: fromFirst, until_last: untilLast, source_id: period.sourceId, decided_by: period.decidedBy, decided_at: period.decidedAt ?? null,
  };
}

/**
 * Write a record's stays, replacing every one it held: the rows past the
 * list's length go first, the rest are written in order, and a row written as
 * it stands is not rewritten. A curator's row is stamped with when they
 * decided it, a decision it held before with its own day.
 */
async function writeStays(client: PoolClient, recordId: number, stays: readonly StoredStay[]): Promise<void> {
  const columns = PERIOD_COLUMNS.map(([name]) => name);
  await client.query('DELETE FROM record_danger_periods WHERE record_id = $1 AND ordinal > $2', [recordId, stays.length]);
  if (stays.length === 0) return;
  await client.query(
    `INSERT INTO record_danger_periods (record_id, ordinal, ${columns.join(', ')}, decided_at)
     SELECT $1, p.ordinal, ${columns.map((name) => `p.${name}`).join(', ')},
            COALESCE(p.decided_at, CASE WHEN p.decided_by IS NOT NULL THEN now() END)
       FROM jsonb_to_recordset($2::jsonb)
            AS p(ordinal smallint, ${PERIOD_COLUMNS.map(([name, type]) => `${name} ${type}`).join(', ')}, decided_at timestamptz)
      ORDER BY p.ordinal
     ON CONFLICT (record_id, ordinal) DO UPDATE SET
       ${columns.map((name) => name + ' = EXCLUDED.' + name).join(', ')},
       decided_at = EXCLUDED.decided_at
     WHERE (${columns.map((name) => 'record_danger_periods.' + name).join(', ')}, record_danger_periods.decided_at IS NULL)
           IS DISTINCT FROM (${columns.map((name) => 'EXCLUDED.' + name).join(', ')}, EXCLUDED.decided_at IS NULL)`,
    [recordId, JSON.stringify(stays.map((stay, index) => rowOf(stay, index + 1)))],
  );
}

const storedOf = (row: Record<string, unknown>): StoredStay => ({
  from: dateOf(row, 'from'), ended: row.ended as boolean, until: dateOf(row, 'until'),
  ...statedByOf(row as unknown as DecidedRow),
});

/** What a record holds, read on the caller's connection: under the place's lock where the caller writes after it. */
export async function heritageOf(client: Pick<PoolClient, 'query'>, recordId: number): Promise<HeldHeritage> {
  const [inscription, stays, listings] = await Promise.all([
    client.query('SELECT criteria, area_ha::float8 AS area_ha FROM record_heritage_inscriptions WHERE record_id = $1', [recordId]),
    client.query(`SELECT *, ${DECIDED_TEXT} FROM record_danger_periods WHERE record_id = $1 ORDER BY ordinal`, [recordId]),
    listingsOf(client, recordId),
  ]);
  const row = inscription.rows[0];
  return {
    inscription: row ? { criteria: row.criteria ?? null, areaHa: row.area_ha ?? null } : null,
    stays: stays.rows.map(storedOf),
    listings,
  };
}

/** Write a record's inscription: its criteria and area, each null where none is given. */
export async function writeInscription(
  client: PoolClient, _lock: LockedExperience, recordId: number, inscription: Inscription,
): Promise<void> {
  await client.query(
    `INSERT INTO record_heritage_inscriptions (record_id, criteria, area_ha) VALUES ($1, $2, $3)
     ON CONFLICT (record_id) DO UPDATE SET criteria = EXCLUDED.criteria, area_ha = EXCLUDED.area_ha
     WHERE (record_heritage_inscriptions.criteria, record_heritage_inscriptions.area_ha)
           IS DISTINCT FROM (EXCLUDED.criteria, EXCLUDED.area_ha)`,
    [recordId, inscription.criteria, inscription.areaHa],
  );
}

/**
 * Write the areas of one component of a site, on its record in the site
 * (`recordId`), under the site's lock: a component with no area holds no row.
 * What the run may write is its caller's to ask (`componentAreas.ts`).
 */
export async function writeComponentAreas(
  client: PoolClient, _lock: LockedExperience, recordId: number, areas: ComponentAreas,
): Promise<void> {
  if (areas.areaHa === null && areas.bufferHa === null) {
    await client.query('DELETE FROM record_heritage_inscriptions WHERE record_id = $1', [recordId]);
    return;
  }
  await client.query(
    `INSERT INTO record_heritage_inscriptions (record_id, area_ha, buffer_ha, areas_item) VALUES ($1, $2, $3, $4)
     ON CONFLICT (record_id) DO UPDATE
       SET area_ha = EXCLUDED.area_ha, buffer_ha = EXCLUDED.buffer_ha, areas_item = EXCLUDED.areas_item`,
    [recordId, areas.areaHa, areas.bufferHa, areas.item],
  );
}

/** Write a record's stays on the Danger List, whole and in time order. */
export async function writeDangerStays(
  client: PoolClient, _lock: LockedExperience, recordId: number, stays: readonly StoredStay[],
): Promise<void> {
  await writeStays(client, recordId, stays);
}
