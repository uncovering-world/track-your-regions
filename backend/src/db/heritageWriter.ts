/**
 * The writes to what UNESCO's list says of a World Heritage Site (#2648): the
 * inscription's criteria and area (`record_heritage_inscriptions`), the stays
 * on the List of World Heritage in Danger (`record_danger_periods`) and the
 * periods the site is on the List (`record_listings`), each keyed by the
 * site's World Heritage membership (`db/init/10-world-heritage.sql`).
 *
 * The three tables' writer is this module alone, which the backend lint holds
 * (`HERITAGE_WRITE_RULES`, ADR-0069). Every write is made under the place's lock
 * and requires its `LockedExperience`, so a run writing a site and a curator
 * answering it never interleave. Whether to write (the gate, a curator's claim)
 * is the caller's: `services/sync/heritageWrites.ts` for a run, the
 * publish of a held change and a curator's former and present.
 *
 * A list is written whole and in time order: the writer numbers it, takes off
 * the rows past its length and rewrites only a row that differs, so a run that
 * reads what it read writes nothing. `source_records.source_membership` is
 * not written here: on a World Heritage membership the schema derives it from
 * the listings (`listing_derives_membership`).
 */

import type { PoolClient } from 'pg';
import { outerDaysOf } from '@tyr/shared/lifetime';
import type { HeritageCriterion } from '@tyr/shared/heritage';
import type { LockedExperience } from './experienceWriter.js';
import { CURATOR_SOURCE_ID } from './membership.js';
import type { SourcedDate } from './placePeriodsWriter.js';

/** How a listing ended: the list struck the whole site off. */
export type ListingEnding = 'delisted' | 'dropped';

/** One period on a list, as a source or a curator states it. */
export interface HeritagePeriod {
  /** When it began; null where that is not known. */
  from: SourcedDate | null;
  ended: boolean;
  /** When it ended; null on an open period, and on one that ended at a date not known. */
  until: SourcedDate | null;
}

/** One period on the List, and how it ended. */
export interface ListingPeriod extends HeritagePeriod {
  ending: ListingEnding | null;
}

/** Who stated a period: UNESCO's run (`decidedBy` null), or a curator. */
export interface StatedBy {
  sourceId: number;
  decidedBy: number | null;
}

export type StoredStay = HeritagePeriod & StatedBy;
export type StoredListing = ListingPeriod & StatedBy;

/** What the inscription says: its criteria and its area, each null where none is given. */
export interface Inscription {
  criteria: HeritageCriterion[] | null;
  areaHa: number | null;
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

type PeriodTable = 'record_danger_periods' | 'record_listings';

/** The columns a table holds of a period, after its key: a listing's ending besides. */
const columnsOf = (table: PeriodTable): string[] => [
  ...PERIOD_COLUMNS.map(([name]) => name), ...(table === 'record_listings' ? ['ending'] : []),
];
const typesOf = (table: PeriodTable): string => [
  ...PERIOD_COLUMNS.map(([name, type]) => `${name} ${type}`), ...(table === 'record_listings' ? ['ending text'] : []),
].join(', ');

const dateColumns = (prefix: 'from' | 'until', date: SourcedDate | null) => ({
  [`${prefix}_year`]: date?.year ?? null, [`${prefix}_month`]: date?.month ?? null, [`${prefix}_day`]: date?.day ?? null,
  [`${prefix}_span`]: date?.span ?? null, [`${prefix}_circa`]: date?.circa ?? false,
  [`${prefix}_property`]: date?.property ?? null, [`${prefix}_statement`]: date?.statement ?? null,
});

/** A period as the row its table holds, numbered. A period's outer days come from `outerDaysOf`, the one statement of that rule. */
function rowOf(period: HeritagePeriod & StatedBy & { ending?: ListingEnding | null }, ordinal: number): Record<string, unknown> {
  if (period.sourceId === CURATOR_SOURCE_ID && period.decidedBy === null) {
    throw new RangeError('heritageWriter: a curator\'s period names the curator who decided it');
  }
  const { fromFirst, untilLast } = outerDaysOf(period);
  return {
    ordinal, ...dateColumns('from', period.from), ended: period.ended, ...dateColumns('until', period.until),
    from_first: fromFirst, until_last: untilLast, source_id: period.sourceId, decided_by: period.decidedBy,
    ending: period.ending ?? null,
  };
}

/**
 * Write a record's periods in one table, replacing every one it held: the rows
 * past the list's length go first, the rest are written in order, and a row
 * written as it stands is not rewritten. A curator's row is stamped with when
 * they decided it.
 */
async function writePeriods(
  client: PoolClient, table: PeriodTable, recordId: number, periods: readonly (StoredStay | StoredListing)[],
): Promise<void> {
  const columns = columnsOf(table);
  await client.query(`DELETE FROM ${table} WHERE record_id = $1 AND ordinal > $2`, [recordId, periods.length]);
  if (periods.length === 0) return;
  const stamp = table === 'record_listings' ? ', updated_at = now()' : '';
  await client.query(
    `INSERT INTO ${table} (record_id, ordinal, ${columns.join(', ')}, decided_at)
     SELECT $1, p.ordinal, ${columns.map((name) => `p.${name}`).join(', ')},
            CASE WHEN p.decided_by IS NOT NULL THEN now() END
       FROM jsonb_to_recordset($2::jsonb) AS p(ordinal smallint, ${typesOf(table)})
      ORDER BY p.ordinal
     ON CONFLICT (record_id, ordinal) DO UPDATE SET
       ${columns.map((name) => name + ' = EXCLUDED.' + name).join(', ')},
       decided_at = CASE WHEN EXCLUDED.decided_by IS NULL THEN NULL ELSE now() END${stamp}
     WHERE (${columns.map((name) => table + '.' + name).join(', ')})
           IS DISTINCT FROM (${columns.map((name) => 'EXCLUDED.' + name).join(', ')})`,
    [recordId, JSON.stringify(periods.map((period, index) => rowOf(period, index + 1)))],
  );
}

/** A stored date's columns as a date, or null where the end has no year. */
function dateOf(row: Record<string, unknown>, prefix: 'from' | 'until'): SourcedDate | null {
  if (row[`${prefix}_year`] === null) return null;
  return {
    year: row[`${prefix}_year`] as number, month: row[`${prefix}_month`] as number | null,
    day: row[`${prefix}_day`] as number | null, span: row[`${prefix}_span`] as SourcedDate['span'],
    circa: row[`${prefix}_circa`] as boolean, property: row[`${prefix}_property`] as string | null,
    statement: row[`${prefix}_statement`] as string | null,
  };
}

const storedOf = (row: Record<string, unknown>): StoredStay => ({
  from: dateOf(row, 'from'), ended: row.ended as boolean, until: dateOf(row, 'until'),
  sourceId: row.source_id as number, decidedBy: row.decided_by as number | null,
});

/** What a record holds, read on the caller's connection: under the place's lock where the caller writes after it. */
export async function heritageOf(client: Pick<PoolClient, 'query'>, recordId: number): Promise<HeldHeritage> {
  const [inscription, stays, listings] = await Promise.all([
    client.query('SELECT criteria, area_ha::float8 AS area_ha FROM record_heritage_inscriptions WHERE record_id = $1', [recordId]),
    client.query('SELECT * FROM record_danger_periods WHERE record_id = $1 ORDER BY ordinal', [recordId]),
    client.query('SELECT * FROM record_listings WHERE record_id = $1 ORDER BY ordinal', [recordId]),
  ]);
  const row = inscription.rows[0];
  return {
    inscription: row ? { criteria: row.criteria ?? null, areaHa: row.area_ha ?? null } : null,
    stays: stays.rows.map(storedOf),
    listings: listings.rows.map((listing) => ({ ...storedOf(listing), ending: listing.ending ?? null })),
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

/** Write a record's stays on the Danger List, whole and in time order. */
export async function writeDangerStays(
  client: PoolClient, _lock: LockedExperience, recordId: number, stays: readonly StoredStay[],
): Promise<void> {
  await writePeriods(client, 'record_danger_periods', recordId, stays);
}

/** Write a record's listings, whole and in time order; its `source_membership` follows them. */
export async function writeListings(
  client: PoolClient, _lock: LockedExperience, recordId: number, listings: readonly StoredListing[],
): Promise<void> {
  await writePeriods(client, 'record_listings', recordId, listings);
}

/**
 * A curator's word that the list struck the site off (`former`, ADR-0217
 * decision 4): its open listing ends on `until`, or at a date not known,
 * delisted, with who decided it. A record with no listing gets one that ended,
 * its start not known, as the curator's. Answers whether anything was written.
 */
export async function closeListing(
  client: PoolClient, lock: LockedExperience, recordId: number, until: SourcedDate | null, curatorId: number,
): Promise<boolean> {
  const { listings } = await heritageOf(client, recordId);
  const last = listings.at(-1);
  if (last?.ended) return false;
  const closed: StoredListing = last
    ? { ...last, ended: true, until, ending: 'delisted', decidedBy: curatorId }
    : { from: null, ended: true, until, ending: 'delisted', sourceId: CURATOR_SOURCE_ID, decidedBy: curatorId };
  await writeListings(client, lock, recordId, [...listings.slice(0, -1), closed]);
  return true;
}

/**
 * The site is on the List again: its last listing opens, a run's word that the
 * list names it (ADR-0020: only ever toward more visibility) or a curator's false
 * alarm on a site judged former. `curatorId` is null for a run's. Answers
 * whether anything was written.
 */
export async function reopenListing(
  client: PoolClient, lock: LockedExperience, recordId: number, curatorId: number | null,
): Promise<boolean> {
  const { listings } = await heritageOf(client, recordId);
  const last = listings.at(-1);
  if (!last?.ended) return false;
  const opened: StoredListing = { ...last, ended: false, until: null, ending: null, decidedBy: curatorId ?? (last.sourceId === CURATOR_SOURCE_ID ? last.decidedBy : null) };
  await writeListings(client, lock, recordId, [...listings.slice(0, -1), opened]);
  return true;
}
