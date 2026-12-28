/**
 * The writes to when a work was at a place (#2622, ADR-0217 decision 4): a
 * link's periods in `experience_treasure_periods`, and each source's view of
 * them in `experience_treasure_period_views` (ADR-0084).
 *
 * The two tables' writers are a closed list the backend lint names
 * (`LINK_PERIOD_WRITE_RULES`, ADR-0069): this module, and the seed. Every
 * write is made under the place's lock and requires its `LockedExperience`, so
 * a works run writing its view and a curator answering a held one never
 * interleave on one museum. Whether to write, the gate, stays with the caller
 * that decided it (`services/sync/museum/linkPeriodWrites.ts`,
 * `controllers/experience/publishHeldParts.ts`).
 *
 * A link's periods are one history, written whole: the caller gives them in
 * time order, the writer numbers them, and the rule `linkPeriodsFault` states
 * is asked before anything is written, the rule the schema's
 * `periods_hold_apart()` and `link_periods_hold()` hold at the commit. *The Concert* was at the Isabella
 * Stewart Gardner Museum from 1892 until 18 March 1990, one period that ended
 * with the work lost; a link with no period is here at every date. Whether a
 * work is here today (`experience_treasures.here_today`) is not written here or
 * anywhere: a trigger derives it from the periods this module writes.
 */

import type { PoolClient } from 'pg';
import {
  DATE_SPANS, latestDayOnEarth, LINK_ENDINGS, periodOf, periodsFault, PLACE_STOOD, type CalendarDay, type LinkEnding,
} from '@tyr/shared/lifetime';
import type { LockedExperience } from './experienceWriter.js';
import { statedByCurator } from './statedBy.js';
import type { PeriodsBy, SourcedDate } from './placePeriodsWriter.js';

/** One period of a work at a place, as a source or a curator states it. */
export interface LinkPeriod {
  /** When the work came; null where that is not known. Its property is the statement's (`P276`, `P195`). */
  from: SourcedDate | null;
  ended: boolean;
  /** When it left; null on an open period. */
  until: SourcedDate | null;
  /** How it left (`LINK_ENDINGS`); only on a period that ended, and null where the source does not say. */
  ending: LinkEnding | null;
}

/** The periods a link holds, with whose view they were taken from. */
export interface HeldLinkPeriods {
  periods: readonly LinkPeriod[];
  sourceId: number;
  /**
   * A curator decided them: `decided_at` is set, which outlives the curator's
   * account (`decided_by` is nulled when it is deleted), so the list stays theirs.
   */
  decided: boolean;
}

/**
 * Whether a link with these periods is here today, as the schema derives
 * `here_today` (`refresh_link_here_today()`): with none, or with one still
 * open. Undefined, a run that read none, is here.
 */
export const hereBy = (periods: readonly LinkPeriod[] | undefined): boolean =>
  !periods || periods.length === 0 || periods.some((period) => !period.ended);

/** The first day a calendar day is, in the count `periodOf` orders days by. */
const dayOfToday = (today: CalendarDay): number =>
  periodOf({ year: today.year, month: today.month, day: today.day, span: null, circa: false }).first;

/**
 * What is wrong with a link's periods, in the order given, or null where they
 * are a list the table holds. A place's standing rule (`periodsFault`), and
 * what a work's time at a place adds to it: no start begins after today and no
 * end may fall after it, so an end stated as this year waits for the year's end, and an
 * ending is told only of a period that ended. Guernica's link to MoMA may hold 1939 to 1981
 * and, had it come back, a period from 1992; never a second one from 1958.
 */
export function linkPeriodsFault(periods: readonly LinkPeriod[], today: CalendarDay): string | null {
  const fault = periodsFault(PLACE_STOOD, periods, today);
  if (fault) return fault;
  const now = dayOfToday(today);
  for (const period of periods) {
    // As the schema reads it: a start whose first day, or an end whose last day, is after today.
    if ((period.from && periodOf(period.from).first > now) || (period.until && periodOf(period.until).last > now)) {
      return 'it lies in the future';
    }
    if (period.ending !== null && !period.ended) return 'only a period that ended says how';
  }
  return null;
}

/** The columns of one period, as both tables hold them, after the key. */
const PERIOD_COLUMNS = [
  ['from_year', 'integer'], ['from_month', 'smallint'], ['from_day', 'smallint'], ['from_span', 'text'],
  ['from_circa', 'boolean'], ['from_property', 'text'], ['from_statement', 'text'],
  ['ended', 'boolean'],
  ['until_year', 'integer'], ['until_month', 'smallint'], ['until_day', 'smallint'], ['until_span', 'text'],
  ['until_circa', 'boolean'], ['until_property', 'text'], ['until_statement', 'text'],
  ['ending', 'text'],
] as const;
const COLUMN_NAMES = PERIOD_COLUMNS.map(([name]) => name);
const COLUMN_LIST = COLUMN_NAMES.join(', ');
const COLUMN_TYPES = PERIOD_COLUMNS.map(([name, type]) => `${name} ${type}`).join(', ');
const RECORDSET = `jsonb_to_recordset($2::jsonb) AS p(ordinal smallint, ${COLUMN_TYPES})`;
const columnsOf = (prefix: string): string => COLUMN_NAMES.map((name) => `${prefix}.${name}`).join(', ');
const SET_FROM_EXCLUDED = COLUMN_NAMES.map((name) => `${name} = EXCLUDED.${name}`).join(', ');
const differs = (table: string): string => `(${columnsOf(table)}) IS DISTINCT FROM (${columnsOf('EXCLUDED')})`;

/** Refuse a list the rule refuses, so a caller's bug never reaches the table as a trigger's error. */
function checked(periods: readonly LinkPeriod[]): readonly LinkPeriod[] {
  const fault = linkPeriodsFault(periods, latestDayOnEarth(new Date()));
  if (fault) throw new RangeError(`linkPeriodsWriter: not a work's time at a place: ${fault}: ${JSON.stringify(periods)}`);
  return periods;
}

/** The periods as the rows the statements read, numbered in the order given. */
function rowsOf(periods: readonly LinkPeriod[]): Record<string, unknown>[] {
  return checked(periods).map((period, index) => {
    const { from, until } = period;
    return {
      ordinal: index + 1,
      from_year: from?.year ?? null, from_month: from?.month ?? null, from_day: from?.day ?? null,
      from_span: from?.span ?? null, from_circa: from?.circa ?? false,
      from_property: from?.property ?? null, from_statement: from?.statement ?? null,
      ended: period.ended,
      until_year: until?.year ?? null, until_month: until?.month ?? null, until_day: until?.day ?? null,
      until_span: until?.span ?? null, until_circa: until?.circa ?? false,
      until_property: until?.property ?? null, until_statement: until?.statement ?? null,
      ending: period.ending,
    };
  });
}

/** Refuse a link that is not one of the locked place's. */
async function ownLink(client: Pick<PoolClient, 'query'>, lock: LockedExperience, linkId: number): Promise<void> {
  const owned = await client.query('SELECT 1 FROM experience_treasures WHERE id = $1 AND experience_id = $2', [linkId, lock.id]);
  if (owned.rowCount === 0) throw new RangeError(`linkPeriodsWriter: link ${linkId} is not a link of place ${lock.id}`);
}

/**
 * Write a link's periods whole, replacing every one it held: an empty list
 * takes them off, and the work is here at every date again. A period written as
 * it stands is not rewritten. A curator's are decided: they carry `decided_at`
 * beside `decided_by`, as the schema requires of the Curators source.
 */
export async function writeLinkPeriods(
  client: PoolClient, lock: LockedExperience, linkId: number, periods: readonly LinkPeriod[], by: PeriodsBy,
): Promise<void> {
  await ownLink(client, lock, linkId);
  const rows = rowsOf(periods);
  await client.query('DELETE FROM experience_treasure_periods WHERE link_id = $1 AND ordinal > $2', [linkId, rows.length]);
  if (rows.length === 0) return;
  await client.query(
    `INSERT INTO experience_treasure_periods (link_id, ordinal, ${COLUMN_LIST}, source_id, decided_by, decided_at)
     SELECT $1, p.ordinal, ${columnsOf('p')}, $3, $4,
            CASE WHEN $5::boolean THEN COALESCE($6::timestamptz, clock_timestamp()) END
       FROM ${RECORDSET}
      ORDER BY p.ordinal
     ON CONFLICT (link_id, ordinal) DO UPDATE
        SET ${SET_FROM_EXCLUDED}, source_id = EXCLUDED.source_id,
            decided_by = EXCLUDED.decided_by, decided_at = EXCLUDED.decided_at
      WHERE ${differs('experience_treasure_periods')}
         OR (experience_treasure_periods.source_id, experience_treasure_periods.decided_by)
            IS DISTINCT FROM (EXCLUDED.source_id, EXCLUDED.decided_by)`,
    [linkId, JSON.stringify(rows), by.sourceId, by.decidedBy, statedByCurator(by), by.decidedAt ?? null],
  );
}

/**
 * Write a source's whole view of a link's periods, as its run reads them on
 * every pass. A view written as it stands rewrites no row.
 */
export async function writeLinkView(
  client: PoolClient, lock: LockedExperience, linkId: number, sourceId: number, periods: readonly LinkPeriod[],
): Promise<void> {
  await ownLink(client, lock, linkId);
  const rows = rowsOf(periods);
  await client.query(
    'DELETE FROM experience_treasure_period_views WHERE link_id = $1 AND source_id = $2 AND ordinal > $3',
    [linkId, sourceId, rows.length],
  );
  if (rows.length === 0) return;
  await client.query(
    `INSERT INTO experience_treasure_period_views (link_id, source_id, ordinal, ${COLUMN_LIST})
     SELECT $1, $3, p.ordinal, ${columnsOf('p')}
       FROM ${RECORDSET}
     ON CONFLICT (link_id, source_id, ordinal) DO UPDATE
        SET ${SET_FROM_EXCLUDED}
      WHERE ${differs('experience_treasure_period_views')}`,
    [linkId, JSON.stringify(rows), sourceId],
  );
}

interface PeriodRow {
  link_id: number;
  from_year: number | null; from_month: number | null; from_day: number | null; from_span: SourcedDate['span']; from_circa: boolean;
  from_property: string | null; from_statement: string | null;
  ended: boolean;
  until_year: number | null; until_month: number | null; until_day: number | null; until_span: SourcedDate['span']; until_circa: boolean;
  until_property: string | null; until_statement: string | null;
  ending: LinkEnding | null;
  source_id?: number; decided?: boolean;
}

const dateOf = (
  year: number | null, month: number | null, day: number | null, span: SourcedDate['span'], circa: boolean,
  property: string | null, statement: string | null,
): SourcedDate | null => (year === null ? null : { year, month, day, span, circa, property, statement });

/** A row as the period it holds. */
const periodOfRow = (row: PeriodRow): LinkPeriod => ({
  from: dateOf(row.from_year, row.from_month, row.from_day, row.from_span, row.from_circa, row.from_property, row.from_statement),
  ended: row.ended,
  until: dateOf(row.until_year, row.until_month, row.until_day, row.until_span, row.until_circa, row.until_property, row.until_statement),
  ending: row.ending,
});

/** The periods each of the links holds, by link: what a run's gate compares its view with. A link with none is absent. */
export async function heldLinkPeriodsOf(
  client: Pick<PoolClient, 'query'>, linkIds: readonly number[],
): Promise<Map<number, HeldLinkPeriods>> {
  const held = new Map<number, HeldLinkPeriods>();
  if (linkIds.length === 0) return held;
  const { rows } = await client.query<PeriodRow>(
    `SELECT link_id, ${COLUMN_LIST}, source_id, decided_at IS NOT NULL AS decided FROM experience_treasure_periods
      WHERE link_id = ANY($1::int[]) ORDER BY link_id, ordinal`,
    [linkIds],
  );
  for (const row of rows) {
    const one = held.get(row.link_id) ?? { periods: [], sourceId: row.source_id as number, decided: false };
    held.set(row.link_id, {
      periods: [...one.periods, periodOfRow(row)],
      sourceId: one.sourceId,
      decided: one.decided || row.decided === true,
    });
  }
  return held;
}

/** A source's own view of a link's periods, as its last run wrote it (`writeLinkView`): empty where it read none. */
export async function linkViewOf(client: Pick<PoolClient, 'query'>, linkId: number, sourceId: number): Promise<LinkPeriod[]> {
  const { rows } = await client.query<PeriodRow>(
    `SELECT link_id, ${COLUMN_LIST} FROM experience_treasure_period_views WHERE link_id = $1 AND source_id = $2 ORDER BY ordinal`,
    [linkId, sourceId],
  );
  return rows.map(periodOfRow);
}

/** One end of a period as the change set filed it, or null where it holds none. */
function filedDate(value: unknown): SourcedDate | null {
  if (typeof value !== 'object' || value === null) return null;
  const date = value as Partial<Record<keyof SourcedDate, unknown>>;
  if (typeof date.year !== 'number') return null;
  const orNull = <T>(field: unknown, is: (one: unknown) => one is T): T | null => (is(field) ? field : null);
  const isNumber = (one: unknown): one is number => typeof one === 'number';
  const isString = (one: unknown): one is string => typeof one === 'string';
  return {
    year: date.year, month: orNull(date.month, isNumber), day: orNull(date.day, isNumber),
    span: DATE_SPANS.find((span) => span === date.span) ?? null,
    circa: date.circa === true, property: orNull(date.property, isString), statement: orNull(date.statement, isString),
  };
}

/**
 * The periods a held change filed, as the curator saw them on the card: what
 * a yes writes onto the link, whatever the source's view has become since. A
 * value that is no list of periods is none; the writer still checks the list.
 */
export function linkPeriodsOfValue(value: unknown): LinkPeriod[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): LinkPeriod[] => {
    const period = item as Partial<Record<keyof LinkPeriod, unknown>> | null;
    if (!period || typeof period.ended !== 'boolean') return [];
    const ending = LINK_ENDINGS.find((word) => word === period.ending) ?? null;
    return [{ from: filedDate(period.from), ended: period.ended, until: filedDate(period.until), ending }];
  });
}
