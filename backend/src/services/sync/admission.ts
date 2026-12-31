/**
 * Admission — whether a kind accepts a place, independent of whether the
 * source still lists it (ADR-0024). Written on the place's membership in the
 * kind since #822 (ADR-0045 decision 4), and on the membership the run's own
 * source brought: a run refuses and restores what it brought, and
 * nothing another source did.
 *
 * The two axes ADR-0020 defined are statements about the world: `former` says
 * the source stopped listing the object, and a place whose standing periods
 * have all ended (ADR-0217 decision 5) no longer exists.
 * Neither is true of the British Museum, which stands open and which Wikidata
 * goes on listing — what changed is that *Art Museums* holds art museums
 * and that one is an archaeological collection. One column cannot say both, so
 * this is a third axis rather than a third value.
 *
 * Unlike the other two, the machine writes this one. ADR-0020 reserved them for
 * curators because a machine observation is ambiguous — absence may mean the
 * run did not look everywhere. A refusal is not an observation: it is our own
 * rule, applied to data we hold, naming the object before it says no, and
 * re-running it gives the same answer. A curator who disagrees pins
 * `admission` in the membership's `curated_fields`, and every write to
 * `admission` here skips the row.
 *
 * Three operations, and the order they run in matters:
 *
 *   1. `markRefused` — the run named it and a rule said no. Unconditional: no
 *      coverage floor or error count makes a named refusal less true.
 *   2. `restoreAdmission` — this run admits it after all, so the refusal is lifted.
 *   3. `markNotAdmitted` — the sweep, for a source that recomputes its whole
 *      membership each run. Guarded, because "not in the admitted set" is the
 *      ambiguous kind of statement again: a broken SPARQL day must not blank a
 *      catalogue. It also writes a reason on every refused row the run did not
 *      name (`FetchResult.whyOut`), so each refusal the source holds carries
 *      this run's.
 * Steps 2 and 3 are order-independent: restore matches `admission = 'refused'
 * AND external_id = ANY(seen)` and the sweep matches rows whose `external_id
 * <> ALL(seen)`, so the two can never see the same row whichever runs first.
 *
 * One order *is* load-bearing: `markRefused` before `restoreAdmission`. Those
 * two can collide — a venue can be named in a run's filtered list and also be
 * one the run admits, which is what an unbroken fold cycle produces — and when
 * they do, the run's own admission has to be the answer that stands. Reversed,
 * the row would end the run refused and hidden until the next one.
 *
 * The sweep is what reaches a row whose *identity* moved. `Roman Forum and the
 * Palatine` (Q55685908) was placed by one run and refused by the next under a
 * different Wikidata item for the same ground; the refusal names the new id,
 * and matching by external id can never reach the stale row.
 *
 * Every statement joins the membership to its place: the run names rows by
 * the source's own id, which is the membership's `external_id` — never the
 * place's, which on a place another source wrote first is that source's
 * (ADR-0084) — and what it returns is the place: the id the changeset keys
 * on and the name a curator reads.
 */

import { ADMITTED_CODES, type AdmissionWhy } from '@tyr/shared/admission';
import type { QueryResult } from 'pg';
import { inTransaction, pool } from '../../db/index.js';
import { logCurationActs } from '../../db/curationLogWriter.js';
import { lockPlacesOfRecords } from '../../db/experienceWriter.js';
import { MEMBERSHIPS, admissionPinnedSql, kindRecordSql, sourcePlacesSql } from '../../db/membership.js';
import { claimedSql } from '../../db/claims.js';
import type { UnnamedRow } from './syncContract.js';

// The pin is the membership's since #822 and is spelled in db/membership.ts,
// where every reader of it can reach it; re-exported here so the writers and
// their guards keep one import.
export { admissionPinnedSql };

/** An object the run named and a rule turned down, with the rule's code and what it read (#2650). */
export interface Refusal {
  externalId: string;
  why: AdmissionWhy;
}


/** A row one of these operations moved, enough to key a changeset entry to it. */
export interface AdmissionRow {
  id: number;
  externalId: string;
  name: string;
}

export interface AdmissionSweepInput {
  errors: number;
  cancelled: boolean;
  /** External ids this run admitted. */
  admittedCount: number;
  /** How many the source held as admitted before the run touched it. */
  previousAdmittedCount: number;
}

/**
 * How far the admitted set may shrink in one run before the sweep refuses to
 * act. ADR-0022's "no run may empty a source", applied to this axis.
 *
 * Looser than missing detection's 90 %, deliberately. That floor guards a
 * *listing*, where a 10 % drop means the source misbehaved. This one guards a
 * *rule*, and a rule is supposed to change the set — the art test alone moved
 * 110 rows to 82 in a single run, which is 75 % and entirely correct.
 */
export const ADMISSION_SWEEP_MIN_SHARE = 0.5;

/**
 * Why the sweep must not run, or null when it may.
 */
export function admissionSweepSkipReason(input: AdmissionSweepInput): string | null {
  if (input.cancelled) {
    return 'run was cancelled before it could compute the whole membership';
  }
  if (input.errors > 0) {
    return `run finished with ${input.errors} error(s), so an absent row may be a fetch failure`;
  }
  if (input.admittedCount === 0) {
    return 'run admitted nothing, which is a broken run rather than an empty source';
  }
  if (input.previousAdmittedCount === 0) {
    return null;
  }
  const share = input.admittedCount / input.previousAdmittedCount;
  if (share < ADMISSION_SWEEP_MIN_SHARE) {
    return `admitted ${(share * 100).toFixed(1)}% of the previous set, below the `
      + `${ADMISSION_SWEEP_MIN_SHARE * 100}% floor`;
  }
  return null;
}

/** The membership the run's source brought, joined to its place. */
const SOURCE_MEMBERSHIPS = sourcePlacesSql('e', 'm');

/**
 * How many rows the source currently admits. Read before the run writes, so
 * it is the denominator the sweep guard compares against.
 */
export async function countAdmitted(sourceId: number, spareTier?: 'surroundings'): Promise<number> {
  // A tier the run did not read is left out of the floor's denominator as the
  // sweep leaves it out of its refusals (`markNotAdmitted`, #2178): fourteen
  // thousand surroundings-tier rows the run never asked about must not make a world
  // tier of a thousand look like a run that lost half its rows.
  const result = await pool.query(
    `SELECT COUNT(*)::int AS count
     FROM ${SOURCE_MEMBERSHIPS}
     WHERE m.source_id = $1
       AND m.admission = 'admitted'
       AND e.is_manual = FALSE${spareTier === 'surroundings' ? "\n       AND m.tier IS DISTINCT FROM 'surroundings'" : ''}`,
    [sourceId]
  );
  return Number(result.rows[0]?.count ?? 0);
}

/**
 * Which tier admitted a row (ADR-0048, ADR-0171, #2178): the membership's
 * `tier`, world or surroundings on a kind with tiers. A membership no run has
 * judged yet — a curator's, put into the kind from the place's card — holds
 * none and counts with the world tier, as the sweep's floor counts it. A world
 * classifier asks
 * after its own rows alone, so a row the surroundings tier admitted is never
 * held to the world line's stay line — it would either be promoted to the
 * world tier, or refused by the line and readmitted by the cut on every pass.
 */
export type AdmittedTier = 'world' | 'surroundings';

/**
 * Which rows the source currently admits, by the id the source knows them
 * by. What a rule with hysteresis reads its stay line against: a row already
 * in is kept above a lower line than one entering, and only the table knows
 * who is in. A curator's own row is excluded for the reason `UNPROTECTED`
 * spells out — its key can never appear in a source's answer.
 */
export async function admittedExternalIds(sourceId: number, type?: string, tier?: AdmittedTier): Promise<Set<string>> {
  // `type` narrows the set to one type within the kind, for a source whose
  // doors each hold their own rows — the Archaeology kind's museums and its
  // sites. Each door asks after the rows it admitted and no others: a door
  // asked after the other door's rows would judge them by a rule they never
  // entered through, and the museum the museum door stopped admitting would
  // be written as a site on its fame alone.
  const result = await pool.query(
    `SELECT m.external_id
     FROM ${SOURCE_MEMBERSHIPS}
     WHERE m.source_id = $1
       AND m.admission = 'admitted'
       AND e.is_manual = FALSE
       AND ($2::text IS NULL OR m.type = $2)
       AND ($3::text IS NULL OR COALESCE(m.tier, 'world') = $3)`,
    [sourceId, type ?? null, tier ?? null]
  );
  return new Set(result.rows.map((row: { external_id: string }) => row.external_id));
}

/**
 * The type each of `externalIds` holds within the source's kind, by the id the
 * source knows it by; an id with no membership yet has no entry. What a type
 * a run cannot read this time is kept from (ADR-0175 decision 6): a
 * skyscraper's deck where the map is unread (#3075).
 */
export async function storedTypes(sourceId: number, externalIds: readonly string[]): Promise<Map<string, string | null>> {
  if (!externalIds.length) return new Map();
  const result = await pool.query<{ external_id: string; type: string | null }>(
    `SELECT m.external_id, m.type
     FROM ${SOURCE_MEMBERSHIPS}
     WHERE m.source_id = $1 AND m.external_id = ANY($2::text[])`,
    [sourceId, [...externalIds]]
  );
  return new Map(result.rows.map((row) => [row.external_id, row.type]));
}

/**
 * Which of `items` identify a place another source holds as admitted: a place
 * of another kind, found by its Wikidata item as the run's upsert finds it
 * (`place_identifiers`). What an entrance names that is already offered in
 * another kind is no arrival of its own (#2171): whether such a place belongs
 * in a second kind is a recommendation of its own (#2342).
 */
export async function heldByOtherSources(sourceId: number, items: readonly string[]): Promise<Set<string>> {
  if (!items.length) return new Set();
  const result = await pool.query<{ value: string }>(
    `SELECT DISTINCT pi.value
       FROM place_identifiers pi
       JOIN ${MEMBERSHIPS} o ON o.experience_id = pi.experience_id
      WHERE pi.scheme = 'wikidata' AND pi.identifies AND pi.value = ANY($2::text[])
        AND o.source_id <> $1 AND o.admission = 'admitted' AND ${kindRecordSql('o')}`,
    [sourceId, [...items]],
  );
  return new Set(result.rows.map((row) => row.value));
}

/**
 * Rows this mechanism may not touch, over the membership `m` and its place
 * `e` — the aliases every statement here joins under.
 *
 * Two exclusions, for unrelated reasons:
 *
 * - **A curator's pin.** The answer a confirmation or an override leaves on
 *   the membership, which every write here honours (`admissionPinnedSql`).
 * - **A curator-created row.** Its `curator-<id>-<ts>` key can never appear in
 *   a source's answer, so measuring it against one would refuse the curator's
 *   own work on every clean run.
 */
const UNPROTECTED = `e.is_manual = FALSE
      AND NOT ${admissionPinnedSql('m')}`;

const RETURNING = 'e.id, m.external_id, e.name';

function rowsFrom(result: { rows: { id: number; external_id: string; name: string }[] }): AdmissionRow[] {
  return result.rows.map((row) => ({ id: row.id, externalId: row.external_id, name: row.name }));
}

/**
 * A refused row with what the log needs of it: its membership, whether the run
 * had admitted it, and whether it stood refused already for the same reason.
 */
interface RefusedRow {
  id: number; external_id: string; name: string; membership_id: number; kind_id: number | null; changed: boolean; stood: boolean;
}

/** What a refusing `UPDATE` returns, over the membership `m` and its admission before the write, `old` (`lockedBefore`). */
const RETURNING_REFUSED = `${RETURNING}, m.id AS membership_id, m.kind_id, old.was_admitted AS changed, old.stood`;

/**
 * The rows a refusing `UPDATE` reaches, locked, with whether each was admitted
 * as it stands under the lock (#2650), and whether its refusal already stood
 * (`stood`, an expression of the caller's over `m` and its own `from`, false
 * where it has none). A self-join of the table would read the statement's
 * snapshot, so a put-back committed while the write waited for the row would
 * read as a refusal that stands and log no change; `FOR UPDATE` waits for that
 * put-back and reads the row it left. `from` and `predicate` are the
 * statement's own, over `m` and `e`.
 */
function lockedBefore(from: string, predicate: string, stood = 'false'): string {
  return `WITH old AS (SELECT m.id, m.admission = 'admitted' AS was_admitted, ${stood} AS stood
                       FROM ${from} WHERE ${predicate} FOR UPDATE OF m)`;
}

/**
 * Refuse rows in one transaction with the log of the change (ADR-0067, #2650):
 * a membership in a kind the run had admitted and now refuses is a new
 * question, which the run logs as its own act (`admission_changed`), so a
 * curator's earlier answer no longer answers it (`admissionAnsweredSql`). A
 * refusal that stands logs nothing, and stays answered. The places the
 * statement reaches, `placesSql` over the same parameters, are locked first
 * (`lockPlacesOfRecords`).
 */
async function refuseAndLog(
  syncLogId: number | null, placesSql: string, sql: string, params: unknown[],
): Promise<QueryResult<RefusedRow>> {
  return inTransaction(async (client) => {
    await lockPlacesOfRecords(client, placesSql, params);
    const result = await client.query<RefusedRow>(sql, params);
    await logCurationActs(client, result.rows
      .filter((row) => row.changed && row.kind_id !== null)
      .map((row) => ({
        action: 'admission_changed' as const, curatorId: null, syncLogId, experienceId: row.id,
        membership: { id: row.membership_id, kindId: row.kind_id as number },
      })));
    return result;
  });
}

/**
 * Refuse the rows this run named and turned down, each with the rule's code
 * and the figures it read (#2650).
 *
 * Both land on the membership rather than only in `experience_sync_changes`,
 * because a changeset entry is keyed by the external id the run named and the
 * curator reads why from the row.
 *
 * Each row says whether its refusal already stood: refused before this run
 * with the same code and the same figures (#2688). Such a refusal is no
 * change, and the run's changeset leaves it out, as it does a tier's refusal
 * that stands (`FilteredEntity.standing`). A new code or new figures are a
 * change, and are written as one.
 */
export async function markRefused(
  sourceId: number,
  refusals: Refusal[],
  dryRun: boolean,
  syncLogId: number | null,
): Promise<RuleRefusedRow[]> {
  if (refusals.length === 0) return [];

  const externalIds = refusals.map((r) => r.externalId);
  const codes = refusals.map((r) => r.why.code);
  const evidence = refusals.map((r) => JSON.stringify(r.why.evidence));
  const named = `(SELECT UNNEST($2::text[]) AS external_id, UNNEST($3::text[]) AS code, UNNEST($4::jsonb[]) AS evidence) v`;
  const predicate = `m.source_id = $1
      AND m.external_id = v.external_id
      AND ${UNPROTECTED}`;
  const sourceAndNamed = `${SOURCE_MEMBERSHIPS}, ${named}`;
  const stood = `(m.admission = 'refused'
                  AND (m.admission_code, m.admission_evidence) IS NOT DISTINCT FROM (v.code, v.evidence))`;

  const result = dryRun
    ? await pool.query<Pick<RefusedRow, 'id' | 'external_id' | 'name' | 'stood'>>(
        `SELECT ${RETURNING}, ${stood} AS stood FROM ${sourceAndNamed} WHERE ${predicate}`,
        [sourceId, externalIds, codes, evidence]
      )
    : await refuseAndLog(syncLogId,
        `SELECT e.id FROM ${sourceAndNamed} WHERE ${predicate}`,
        `${lockedBefore(sourceAndNamed, predicate, stood)}
         UPDATE ${MEMBERSHIPS} m
            SET admission = 'refused', admission_code = v.code, admission_evidence = v.evidence, updated_at = NOW()
           FROM experiences e, ${named}, old
          WHERE e.id = m.experience_id AND old.id = m.id
            AND ${predicate}
      RETURNING ${RETURNING_REFUSED}`,
        [sourceId, externalIds, codes, evidence]
      );

  return result.rows.map((row) => ({ id: row.id, externalId: row.external_id, name: row.name, stood: row.stood }));
}

/** A row the rule refused, and whether its refusal already stood (`markRefused`). */
export interface RuleRefusedRow extends AdmissionRow {
  stood: boolean;
}

/** A put-back's type the run filed: the row, and the type it held before. */
export interface PutBackType extends AdmissionRow {
  before: string | null;
  type: string;
}

/**
 * File the rows a curator put back against the rule's refusal under the type
 * the rule reads from their classes (ADR-0135, ADR-0193).
 *
 * A run writes what it admits, and a put-back is a refusal, so nothing else
 * files its type: the Victory Arch, put back into Monuments & memorials, held
 * none once migration 146 cleared the type the kinds inherited. The type
 * decides nothing about admission, so it is filed by the rule of a held row,
 * on every source: whatever the membership holds is replaced by the word of
 * its kind's vocabulary the classes read, and only a curator's claim on the
 * type stands.
 */
export async function filePutBackTypes(
  sourceId: number,
  refusals: { externalId: string; type?: string }[],
  vocabulary: readonly string[] | undefined,
  dryRun: boolean,
): Promise<PutBackType[]> {
  if (!vocabulary) return [];
  const typed = refusals.filter((r): r is { externalId: string; type: string } =>
    r.type !== undefined && vocabulary.includes(r.type));
  if (typed.length === 0) return [];

  const named = `(SELECT UNNEST($2::text[]) AS external_id, UNNEST($3::text[]) AS type) v`;
  const predicate = `m.source_id = $1
      AND m.external_id = v.external_id
      AND m.admission = 'admitted'
      AND ${admissionPinnedSql('m')}
      AND NOT ${claimedSql('m', 'type')}
      AND m.type IS DISTINCT FROM v.type`;
  const params = [sourceId, typed.map((r) => r.externalId), typed.map((r) => r.type)];

  // The type before the write is read from the row the update replaces: a
  // table joined in FROM is read as the statement found it.
  const result = await pool.query<{ id: number; external_id: string; name: string; before: string | null; type: string }>(
    dryRun
      ? `SELECT e.id, m.external_id, e.name, m.type AS before, v.type
           FROM ${MEMBERSHIPS} m JOIN experiences e ON e.id = m.experience_id, ${named}
          WHERE ${predicate}`
      : `UPDATE ${MEMBERSHIPS} m SET type = v.type, updated_at = NOW()
           FROM experiences e, ${named}, ${MEMBERSHIPS} old
          WHERE e.id = m.experience_id AND old.id = m.id
            AND ${predicate}
      RETURNING e.id, m.external_id, e.name, old.type AS before, m.type AS type`,
    params,
  );
  return result.rows.map((row) => ({
    id: row.id, externalId: row.external_id, name: row.name, before: row.before, type: row.type,
  }));
}

/**
 * Give back admission to a row this run admits.
 *
 * Without this the axis is a one-way door: a rule that widens, or a source that
 * corrects itself, would leave the row refused for ever. ADR-0021 made the same
 * point for `source_membership`.
 *
 * Runs after `markRefused` so that a row this run both named as filtered and
 * admitted ends the run admitted. It does not need to run before the sweep —
 * their predicates are disjoint — though it still does. The places are locked
 * before their memberships (`lockPlacesOfRecords`).
 */
export async function restoreAdmission(
  sourceId: number,
  admittedExternalIds: string[],
  dryRun: boolean,
): Promise<AdmissionRow[]> {
  if (admittedExternalIds.length === 0) return [];

  const predicate = `m.source_id = $1
      AND m.admission = 'refused'
      AND ${UNPROTECTED}
      AND m.external_id = ANY($2::text[])`;

  const result = dryRun
    ? await pool.query(
        `SELECT ${RETURNING} FROM ${SOURCE_MEMBERSHIPS} WHERE ${predicate}`,
        [sourceId, admittedExternalIds]
      )
    : await inTransaction(async (client) => {
      await lockPlacesOfRecords(
        client, `SELECT e.id FROM ${SOURCE_MEMBERSHIPS} WHERE ${predicate}`, [sourceId, admittedExternalIds],
      );
      return client.query(
        `UPDATE ${MEMBERSHIPS} m
            SET admission = 'admitted',
                -- Why it is in, where this run's upsert wrote it; a refusal's code goes with the refusal.
                admission_code = CASE WHEN m.admission_code = ANY($3::text[]) THEN m.admission_code END,
                admission_evidence = CASE WHEN m.admission_code = ANY($3::text[]) THEN m.admission_evidence END,
                updated_at = NOW()
           FROM experiences e
          WHERE e.id = m.experience_id
            AND ${predicate}
      RETURNING ${RETURNING}`,
        [sourceId, admittedExternalIds, [...ADMITTED_CODES]]
      );
    });

  return rowsFrom(result);
}

/**
 * The rows of the source a run neither admitted, left unread nor named
 * (`except`), a curator's pinned ones among them: what `FetchResult.whyOut` is
 * asked about.
 */
export async function unnamedRows(sourceId: number, except: readonly string[]): Promise<UnnamedRow[]> {
  const { rows } = await pool.query<{ external_id: string; type: string | null; admission: string; admission_code: AdmissionWhy['code'] | null; admission_evidence: AdmissionWhy['evidence'] | null }>(
    `SELECT m.external_id, m.type, m.admission, m.admission_code, m.admission_evidence
       FROM ${SOURCE_MEMBERSHIPS}
      WHERE m.source_id = $1 AND e.is_manual = FALSE AND m.external_id <> ALL($2::text[])
      ORDER BY m.external_id`,
    [sourceId, [...except]],
  );
  return rows.map((row) => ({
    externalId: row.external_id,
    type: row.type,
    refusedFor: row.admission === 'refused' && row.admission_code !== null
      ? { code: row.admission_code, evidence: row.admission_evidence ?? {} } : null,
  }));
}

/**
 * The sweep: refuse every row the source still admits that this run did not,
 * and write why on every refused row the run did not name (#2650).
 *
 * The sweep is what holds every refusal of the source to this run's reason:
 * a row the run named keeps the code its rule gave (`named`, written by
 * `markRefused` before), and one it neither admitted nor named gets the reason
 * the run knows for it (`reasons`, by external id), or `reason` where it knows
 * none, whatever an earlier run wrote there: an earlier reason is kept only by
 * the run saying it still holds (`unnamedPlaces.ts`).
 * A row that stays refused changes nothing else: no act is logged, and only
 * the rows the run had admitted are answered, for the changeset.
 *
 * Call only when `admissionSweepSkipReason` returns null, and only for a source
 * that recomputes its whole membership. An empty admitted set is refused here
 * as well as by the guard, because `external_id <> ALL('{}')` is true of every
 * row and would refuse the source wholesale.
 */
export async function markNotAdmitted(
  sourceId: number,
  admittedExternalIds: string[],
  reason: AdmissionWhy,
  dryRun: boolean,
  syncLogId: number | null,
  spareTier?: 'surroundings',
  named: readonly string[] = [],
  reasons: ReadonlyMap<string, AdmissionWhy> = new Map(),
): Promise<AdmissionRow[]> {
  if (admittedExternalIds.length === 0) return [];

  // A tier the run did not read (`FetchResult.spareTier`, #2178) keeps its
  // memberships as they stand: a tier not read is not a refusal of what it
  // admitted, nor a reason for what it refused. The one value is a literal of
  // this module's, never input.
  const spared = spareTier === 'surroundings' ? "\n      AND m.tier IS DISTINCT FROM 'surroundings'" : '';
  const reasonOf = '$6::jsonb -> m.external_id::text';
  const code = `COALESCE(${reasonOf} ->> 'code', $3::text)`;
  const evidence = `COALESCE(${reasonOf} -> 'evidence', $4::jsonb)`;
  const predicate = `m.source_id = $1
      AND ${UNPROTECTED}
      AND m.external_id <> ALL($2::text[])${spared}
      AND (m.admission = 'admitted'
           OR (m.admission = 'refused' AND m.external_id <> ALL($5::text[])
               AND (m.admission_code, m.admission_evidence) IS DISTINCT FROM (${code}, ${evidence})))`;
  const params = [sourceId, admittedExternalIds, reason.code, JSON.stringify(reason.evidence), [...named], JSON.stringify(Object.fromEntries(reasons))];

  if (dryRun) {
    const preview = await pool.query(
      `SELECT ${RETURNING} FROM ${SOURCE_MEMBERSHIPS} WHERE ${predicate} AND m.admission = 'admitted'`, params,
    );
    return rowsFrom(preview);
  }
  const result = await refuseAndLog(syncLogId,
    `SELECT e.id FROM ${SOURCE_MEMBERSHIPS} WHERE ${predicate}`,
    `${lockedBefore(SOURCE_MEMBERSHIPS, predicate)}
     UPDATE ${MEMBERSHIPS} m
        SET admission = 'refused', admission_code = ${code}, admission_evidence = ${evidence}, updated_at = NOW()
       FROM experiences e, old
      WHERE e.id = m.experience_id AND old.id = m.id
        AND ${predicate}
  RETURNING ${RETURNING_REFUSED}`,
    params,
  );
  return rowsFrom({ rows: result.rows.filter((row) => row.changed) });
}
