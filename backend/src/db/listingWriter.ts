/**
 * The writes of a record's listing periods (`record_listings`, ADR-0217
 * decision 4): when a membership was listed in its kind, and a part's record
 * in its whole. `source_records.source_membership` is not written here, nor
 * anywhere: the schema derives it from these periods
 * (`listing_derives_membership`, `db/init/05-time.sql`) and refuses any other
 * value.
 *
 * This module alone writes the table, which the backend lint holds
 * (`LISTING_WRITE_RULES`, ADR-0069). Every write is made under the place's
 * lock and requires its `LockedExperience`, so a run and a curator never
 * interleave on one record. Whether to write is the caller's: the UNESCO
 * run's listings through the gate (`services/sync/heritageWrites.ts`), a
 * run that lists a record again (`experienceUpsert.ts`, `partFieldsWriter.ts`),
 * and a curator's former and present (`membershipWriter.ts`).
 *
 * Two endings tell how a listing ended. *delisted*: the list kept outside the
 * catalogue struck the place off (Liverpool, 21 July 2021), which only that
 * list's own dates answer. *dropped*: the record's source stopped listing it
 * (a component a site's list no longer gives, an art museum its run no longer
 * finds), which the source listing it again answers.
 */

import type { PoolClient } from 'pg';
import type { LockedExperience } from './experienceWriter.js';
import { CURATOR_SOURCE_ID } from './membership.js';
import type { CheckValue } from './schema.generated.js';
import { dateColumns, dateOf } from './periodRows.js';
import type { SourcedDate } from './placePeriodsWriter.js';
import { DECIDED_TEXT, requireDecider, statedByOf, type DecidedRow, type StatedBy } from './statedBy.js';
import type { ListingEnding } from '@tyr/shared/lifetime';


/**
 * What a run knew the start of a part's listing by, where UNESCO's list does
 * not say it (ADR-0322): the part was new in a list already held (`arrival`),
 * its number carries the decision (`number`), or Jev read it in the site's
 * Wikipedia articles (`article`).
 */
export type ListingBasis = CheckValue<'record_listings', 'from_basis'>;

/** One period on a list, as a source or a curator states it. */
export interface ListingPeriod {
  /** When it began; null where that is not known. */
  from: SourcedDate | null;
  /** What a run knew the start by; none where the source or a curator states it. */
  basis?: ListingBasis | null;
  ended: boolean;
  /** When it ended; null on an open period, and on one that ended at a date not known. */
  until: SourcedDate | null;
  ending: ListingEnding | null;
}

/** A listing as stored: who stated it, the record's source or a curator. */
export type StoredListing = ListingPeriod & StatedBy;

const COLUMNS = [
  ['from_year', 'integer'], ['from_month', 'smallint'], ['from_day', 'smallint'], ['from_span', 'text'],
  ['from_circa', 'boolean'], ['from_property', 'text'], ['from_statement', 'text'], ['from_basis', 'text'], ['ended', 'boolean'],
  ['until_year', 'integer'], ['until_month', 'smallint'], ['until_day', 'smallint'], ['until_span', 'text'],
  ['until_circa', 'boolean'], ['until_property', 'text'], ['until_statement', 'text'], ['ending', 'text'],
  ['source_id', 'integer'], ['decided_by', 'integer'],
] as const;
const NAMES = COLUMNS.map(([name]) => name);
const TYPED = COLUMNS.map(([name, type]) => name + ' ' + type).join(', ');
const PICKED = NAMES.map((name) => 'p.' + name).join(', ');
const TAKEN = NAMES.map((name) => name + ' = EXCLUDED.' + name).join(', ');
const STORED = NAMES.map((name) => 'record_listings.' + name).join(', ');
const INCOMING = NAMES.map((name) => 'EXCLUDED.' + name).join(', ');

/** A listing as the row the table holds, numbered. The outer days are the table's own, generated from the ends. */
function rowOf(listing: StoredListing, ordinal: number): Record<string, unknown> {
  requireDecider(listing);
  return {
    ordinal, ...dateColumns('from', listing.from), from_basis: listing.from && listing.basis, ended: listing.ended, ...dateColumns('until', listing.until),
    ending: listing.ending, source_id: listing.sourceId, decided_by: listing.decidedBy, decided_at: listing.decidedAt ?? null,
  };
}

/** A listing off its row. */
const listingOf = (row: Record<string, unknown>): StoredListing => ({
  from: dateOf(row, 'from'), basis: (row.from_basis ?? null) as ListingBasis | null, ended: row.ended as boolean, until: dateOf(row, 'until'),
  ending: (row.ending ?? null) as ListingEnding | null,
  ...statedByOf(row as unknown as DecidedRow),
});

/** A record's listings, in time order, read on the caller's connection: under the place's lock where the caller writes after it. */
export async function listingsOf(client: Pick<PoolClient, 'query'>, recordId: number): Promise<StoredListing[]> {
  const { rows } = await client.query(`SELECT *, ${DECIDED_TEXT} FROM record_listings WHERE record_id = $1 ORDER BY ordinal`, [recordId]);
  return rows.map(listingOf);
}

/** The listings of many records, each in time order, by record; one that holds none is absent. */
export async function listingsOfRecords(
  client: Pick<PoolClient, 'query'>, recordIds: readonly number[],
): Promise<Map<number, StoredListing[]>> {
  const { rows } = await client.query(
    `SELECT *, ${DECIDED_TEXT} FROM record_listings WHERE record_id = ANY($1::int[]) ORDER BY record_id, ordinal`, [recordIds],
  );
  const byRecord = new Map<number, StoredListing[]>();
  for (const row of rows) byRecord.set(row.record_id, [...(byRecord.get(row.record_id) ?? []), listingOf(row)]);
  return byRecord;
}

/**
 * Write a record's listings, whole and in time order, replacing every one it
 * held: the rows past the list's length go first, the rest are written in
 * order, and a row written as it stands is not rewritten. A curator's row is
 * stamped with when they decided it, a decision it held before with its own day.
 */
export async function writeListings(
  client: PoolClient, _lock: LockedExperience, recordId: number, listings: readonly StoredListing[],
): Promise<void> {
  await client.query('DELETE FROM record_listings WHERE record_id = $1 AND ordinal > $2', [recordId, listings.length]);
  if (listings.length === 0) return;
  await client.query(
    `INSERT INTO record_listings (record_id, ordinal, ${NAMES.join(', ')}, decided_at)
     SELECT $1, p.ordinal, ${PICKED},
            COALESCE(p.decided_at, CASE WHEN p.decided_by IS NOT NULL THEN now() END)
       FROM jsonb_to_recordset($2::jsonb)
            AS p(ordinal smallint, ${TYPED}, decided_at timestamptz)
      ORDER BY p.ordinal
     ON CONFLICT (record_id, ordinal) DO UPDATE SET
       ${TAKEN},
       decided_at = EXCLUDED.decided_at, updated_at = now()
     WHERE (${STORED}, record_listings.decided_at IS NULL)
           IS DISTINCT FROM (${INCOMING}, EXCLUDED.decided_at IS NULL)`,
    [recordId, JSON.stringify(listings.map((listing, index) => rowOf(listing, index + 1)))],
  );
}

/**
 * A curator's former (ADR-0217 decision 4): the record's open listing ends on
 * `until`, or at a date not known, with who decided it; a record with no
 * listing gets one that ended, its start not known, as the curator's. Ended
 * *delisted* on a kind whose list is kept outside the catalogue, *dropped*
 * on any other record. Answers whether anything was written.
 */
export async function closeListing(
  client: PoolClient, lock: LockedExperience, recordId: number, until: SourcedDate | null, curatorId: number,
): Promise<boolean> {
  const listings = await listingsOf(client, recordId);
  const last = listings.at(-1);
  if (last?.ended) return false;
  const kept = await client.query<{ kept: boolean }>(
    `SELECT COALESCE(k.list_kept_outside, false) AS kept
       FROM source_records r LEFT JOIN experience_kinds k ON k.id = r.kind_id WHERE r.id = $1`,
    [recordId],
  );
  const ending: ListingEnding = kept.rows[0]?.kept ? 'delisted' : 'dropped';
  const closed: StoredListing = last
    ? { ...last, ended: true, until, ending, decidedBy: curatorId, decidedAt: null }
    : { from: null, ended: true, until, ending, sourceId: CURATOR_SOURCE_ID, decidedBy: curatorId };
  await writeListings(client, lock, recordId, [...listings.slice(0, -1), closed]);
  return true;
}

/**
 * The record is listed again: its last listing opens, a curator's false alarm
 * on a record judged former, or a run's word that the list names it (ADR-0020:
 * only ever toward more visibility). `curatorId` is null for a run's. Answers
 * whether anything was written.
 */
export async function reopenListing(
  client: PoolClient, lock: LockedExperience, recordId: number, curatorId: number | null,
): Promise<boolean> {
  const listings = await listingsOf(client, recordId);
  const last = listings.at(-1);
  if (!last?.ended) return false;
  const opened: StoredListing = {
    ...last, ended: false, until: null, ending: null,
    // A run opens a curator's own listing as theirs, and any other as its source's.
    ...(curatorId === null && last.sourceId === CURATOR_SOURCE_ID ? {} : { decidedBy: curatorId, decidedAt: null }),
  };
  await writeListings(client, lock, recordId, [...listings.slice(0, -1), opened]);
  return true;
}

/** The listing `l` is its record's last, and ended because the source stopped giving the place: the one a run opens again. */
export function droppedLastSql(l: string): string {
  return `${l}.ending = 'dropped' AND ${l}.ordinal = (SELECT max(o.ordinal) FROM record_listings o WHERE o.record_id = ${l}.record_id)`;
}

/**
 * The records' sources list them again (a run's upsert of a membership, a
 * site's list giving a component's line again): each whose last listing was
 * *dropped* opens it, in one statement. A *delisted* listing stays as it is:
 * only its list's own dates answer it (`heritageWrites.ts`). Answers the ids
 * of the records opened, of the place the lock holds only.
 */
export async function reopenDropped(
  client: PoolClient, lock: LockedExperience, recordIds: readonly number[],
): Promise<number[]> {
  if (recordIds.length === 0) return [];
  const { rows } = await client.query<{ record_id: number }>(
    `UPDATE record_listings l
        SET ended = false, until_year = NULL, until_month = NULL, until_day = NULL, until_span = NULL,
            until_circa = false, until_property = NULL, until_statement = NULL, ending = NULL,
            decided_by = CASE WHEN l.source_id = ${CURATOR_SOURCE_ID} THEN l.decided_by END,
            decided_at = CASE WHEN l.source_id = ${CURATOR_SOURCE_ID} THEN l.decided_at END,
            updated_at = now()
       FROM source_records r
      WHERE r.id = l.record_id AND r.id = ANY($1::int[])
        AND (r.experience_id = $2 OR r.whole_id = $2)
        AND ${droppedLastSql('l')}
      RETURNING l.record_id`,
    [recordIds, lock.id],
  );
  return rows.map((row) => row.record_id);
}
