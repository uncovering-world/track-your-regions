/**
 * The curator's writes to `experience_locations` — an object's points — under
 * the object's lock (ADR-0069, #791).
 *
 * The table's writers are a closed list the backend lint names
 * (`EXPERIENCE_LOCATION_WRITE_RULES`): this module, the run's location writer
 * (`services/sync/locationWriter.ts`, which takes the same lock before it pairs
 * and writes a source's points), and the seed. Every write here takes the
 * `LockedExperience` that `lockExperience` hands out, so **the object first,
 * then its points** — `db/locks.ts`'s order — is a property of the types: a
 * point write issued before the object's lock does not compile. A write that
 * names one point also names the object that shows it (`shownBySql`, its own
 * points and its parts', ADR-0100), so a token
 * for one object cannot be spent on another's point.
 *
 * The statements and the reasoning that belongs to them live here; whether to
 * issue them — the verdict, the publication, the correction — stays with the
 * handler that decided it. Beside the handlers rather than in `db/`, because
 * only they write points this way and the unread gate it composes
 * (`unreadPointSql`) is theirs.
 */

import type { PoolClient } from 'pg';
import type { LockedExperience } from '../../db/experienceWriter.js';
import { offeredLocationSql, publishedContentSql } from '../../db/readerPredicates.js';
import { pointAnsweredBySql, unreadPointSql } from './waitingCounts.js';
import { partRecordAnswerSql, type PartRecordAnswer } from './membershipWriter.js';
import { shownBySql } from '../../db/placePoints.js';
import {
  followTheirPoints, isPartField, writePartFields, type PartField, type PartWrite,
} from '../../db/partFieldsWriter.js';

/** `AND id = ANY($2)` where the caller named points, nothing where it meant all of them. */
/**
 * The rows a statement over a place's points reaches: the named ids, and the
 * points one membership's answer reaches (`pointAnsweredBySql`, #1290) where
 * the caller answers for one. `$1` is the place's id.
 */
function namedPoints(
  locationIds: readonly number[] | undefined, membershipId?: number,
): { sql: string; params: unknown[] } {
  const params: unknown[] = [];
  let sql = '';
  if (locationIds !== undefined) {
    params.push(locationIds);
    sql += ` AND id = ANY($${params.length + 1}::int[])`;
  }
  if (membershipId !== undefined) {
    params.push(membershipId);
    const bound = `$${params.length + 1}::int`;
    sql += ` AND ${pointAnsweredBySql('experience_locations', bound)}`;
  }
  return { sql, params };
}

/**
 * A curator's answer on the object's points that `term` holds of, the named
 * ones or all of them, and how many points it wrote and which. One statement: a
 * serial site's part is answered on its record in its site
 * (`partRecordAnswerSql`, ADR-0213), and the points the answer reaches are
 * written with the line points of every record it answered, which follow their
 * record until the points go (#2124): a duplicate of a part's line the curator
 * did not name goes with its part. Every other point is written for itself: a
 * museum's own point, a cast's point, another kind's point on a part, a
 * second point of a part already read. One statement, so the triggers that
 * follow a point (its part's leaves and regions, its record's derivation) run
 * once, and the record is written before they read it.
 */
async function answerPoints(
  client: PoolClient,
  lock: LockedExperience,
  answer: PartRecordAnswer,
  term: string,
  set: string,
  locationIds?: readonly number[],
  membershipId?: number,
): Promise<{ count: number; ids: number[] }> {
  const named = namedPoints(locationIds, membershipId);
  const params: unknown[] = [lock.id, ...named.params];
  const result = await client.query<{ id: number }>(
    `WITH reached AS (
       SELECT id FROM experience_locations
        WHERE ${shownBySql('experience_locations', 'ARRAY[$1::int]')} AND ${term}
        ${named.sql}
     ),
     answered AS (${partRecordAnswerSql(lock, answer, 'SELECT id FROM reached')})
     UPDATE experience_locations SET ${set}
      WHERE ${shownBySql('experience_locations', 'ARRAY[$1::int]')} AND ${term}
        AND (id IN (SELECT id FROM reached)
             OR EXISTS (SELECT 1 FROM answered
                         WHERE answered.experience_id = experience_locations.experience_id
                           AND is_part_line_point(experience_locations.id, answered.whole_id)))
      RETURNING id`,
    params,
  );
  return { count: result.rowCount ?? 0, ids: result.rows.map(row => row.id) };
}

/**
 * Publish the object's unread offered points — the named ones, or all of them.
 * Answers how many.
 *
 * `offeredLocationSql` beside `unreadPointSql` because the card that asks the
 * question is built on the same pair, and the two have to move together: a row
 * the card never showed must not be something this can publish, and a row it
 * shows must be something this reaches. Since ADR-0026 the fragment also hides a
 * point a curator declared gone from the world, and publishing one would record
 * a curator as having passed a component another curator called demolished.
 *
 * Not merely cosmetic, either — "publishing it changes nothing on screen" holds
 * only while the point stays withdrawn. `locationWriter`'s "offering it again"
 * arm clears `missing_since` and deliberately leaves `curation_state` alone, so a
 * point published while withdrawn reappears on the map already `verified`: a
 * coordinate no card ever put in front of a curator, recorded as one a curator
 * passed.
 */
export async function publishUnreadPoints(
  client: PoolClient,
  lock: LockedExperience,
  locationIds?: readonly number[],
  membershipId?: number,
): Promise<number> {
  const unread = `${unreadPointSql('experience_locations')} AND ${offeredLocationSql('experience_locations')}`;
  return (await answerPoints(client, lock, 'publish', unread, "curation_state = 'verified'", locationIds, membershipId)).count;
}

/**
 * Mark the object's unread offered points refused — the named ones, or all of
 * them — and answer how many. The mark alone: a refused point stays `pending`,
 * so every reader already hides it (ADR-0053), and the mark is what takes it off
 * the contents card.
 */
export async function markUnreadPointsRefused(
  client: PoolClient,
  lock: LockedExperience,
  locationIds?: readonly number[],
  membershipId?: number,
): Promise<number> {
  const unread = `${unreadPointSql('experience_locations')} AND ${offeredLocationSql('experience_locations')}`;
  return (await answerPoints(client, lock, 'refuse', unread, 'refused_at = NOW()', locationIds, membershipId)).count;
}

/**
 * Take the refusal mark back off the object's turned-down points — the named
 * ones, or all of them — and say which.
 *
 * The mark alone, with no offered term beside it, and that is a decision rather
 * than an omission. A refused point is always `pending` — the refusal only marks
 * rows `unreadPointSql` reaches — and `withdrawnPointOpenSql` asks for a
 * published point, so a refused point the source then stops offering raises no
 * `withdrawn` card either. Filtering on offered here would leave it on no screen
 * at all, with the answer that put it there permanently unanswerable. Restoring
 * one changes nothing a reader sees: it is `pending` and withdrawn, exactly the
 * state it would have been in had nobody turned it down.
 */
export async function restoreRefusedPoints(
  client: PoolClient,
  lock: LockedExperience,
  locationIds?: readonly number[],
  membershipId?: number,
): Promise<number[]> {
  return (await answerPoints(client, lock, 'restore', 'refused_at IS NOT NULL', 'refused_at = NULL', locationIds, membershipId)).ids;
}

/**
 * Release the withdrawals a moved point held back, once its replacement is
 * published, and clear the pairings that did their work. Answers how many old
 * points were withdrawn.
 *
 * A gated source that *moves* a point writes the new one `pending` and defers
 * the old one's withdrawal onto it (`locationWriter`), so readers keep the old
 * pin until the arrival is answered and never watch it vanish while its
 * replacement is invisible. The publish ends the pairing in its own transaction,
 * since on either side of a COMMIT the place exists twice or not at all: the
 * arrival is what a reader sees now, so the old point goes. Driven off the
 * arrival's own column, which names the old row, rather than off the ids just
 * published.
 *
 * A refusal ends nothing (#1233): a curator's no to a move keeps the stored pin
 * where readers see it, and the refused arrival goes on naming it, which is what
 * keeps the location writer from withdrawing it. The question is settled for
 * that value — a different coordinate from the source is asked about again, and
 * the source offering the old point again clears the pairing (`locationWriter`).
 *
 * `old.missing_since IS NULL` so nothing is withdrawn twice: a second answer must
 * not restamp the date a predecessor stopped being offered. Both sides are scoped
 * to this object, not only the arrival: the location writer never pairs across
 * objects, and the foreign key does not say so, so the statement says it itself.
 *
 * **The released point's own pairing goes with it**, as the location writer's
 * withdraw clears the pairing of every row it marks: a withdrawn row can never be
 * answered, so a pairing left on it would hold the point *it* named visible with
 * nothing able to release it. That is the floor rather than the fix — the writer's
 * `withdrawn` CTE takes visible rows only, so a chain cannot form in the first
 * place — and both are kept: a chain arriving by a route the writer does not
 * cover would otherwise leave a duplicate pin that only hand-written SQL undoes.
 *
 * The pairings are then cleared whatever the release matched — one whose old
 * point some other path had already withdrawn is just as finished — or a run that
 * offers the old point again finds the stale pointer and holds it for ever.
 */
export async function releaseDeferredWithdrawals(
  client: PoolClient,
  lock: LockedExperience,
  decidedBy: number,
): Promise<number> {
  // The old point loses the placement of the membership whose run brought the
  // arrival, and is marked missing only once no placement is left (ADR-0084):
  // another source that still places it keeps it on the map. The statement's
  // snapshot still holds the placements its CTE deleted, so "none left"
  // excludes them by name.
  const released = await client.query(
    `WITH pairs AS (
       SELECT old.id AS old_id, arrived.id AS new_id,
              round(ST_Distance(old.location::geography, arrived.location::geography)) AS metres
         FROM experience_locations arrived
         JOIN experience_locations old ON old.id = arrived.withdrawal_deferred_for_location_id
        WHERE ${shownBySql('arrived', 'ARRAY[$1::int]')}
          AND ${shownBySql('old', 'ARRAY[$1::int]')}
          AND ${publishedContentSql('arrived')}
          AND old.missing_since IS NULL
     ), unplaced AS (
       DELETE FROM experience_location_placements pl
        USING pairs
        WHERE pl.location_id = pairs.old_id
          AND pl.membership_id IN (SELECT membership_id FROM experience_location_placements
                                    WHERE location_id = pairs.new_id)
       RETURNING pl.location_id, pl.membership_id
     )
     UPDATE experience_locations old
        SET missing_since = NOW(), ordinal = NULL,
            withdrawal_deferred_for_location_id = NULL,
            -- Answered by the publish itself: the curator accepted the move, so
            -- the source no longer lists the old spot, and its departure is no
            -- question left to ask (the Trevi Fountain, moved 24 m).
            source_membership = 'former', moved_to_location_id = pairs.new_id,
            state_decided_by = $2, state_decided_at = NOW(),
            state_note = format('Moved %s m: the source lists it at its new spot', pairs.metres)
       FROM pairs
      WHERE old.id = pairs.old_id
        AND NOT EXISTS (
          SELECT 1 FROM experience_location_placements other
           WHERE other.location_id = old.id
             AND (other.location_id, other.membership_id) NOT IN (SELECT location_id, membership_id FROM unplaced)
        )`,
    [lock.id, decidedBy],
  );
  await client.query(
    `UPDATE experience_locations
        SET withdrawal_deferred_for_location_id = NULL
      WHERE ${shownBySql('experience_locations', 'ARRAY[$1::int]')}
        AND withdrawal_deferred_for_location_id IS NOT NULL
        AND ${publishedContentSql('experience_locations')}`,
    [lock.id],
  );
  return released.rowCount ?? 0;
}

/**
 * A curator's verdict on one point (ADR-0026): whether its source still lists it
 * and whether it still stands, with who decided. `clearFlag` clears
 * `missing_since` only where the verdict answers the flag — the caller decides
 * that, since only it knows both axes as the curator sent them. `flagSince`
 * sets the flag on a point that holds none: a serial site's part's line point,
 * kept in step with its record's verdict (`partRecordStateController.ts`,
 * ADR-0216) until the points go (#2652).
 */
export async function setPointVerdict(
  client: PoolClient,
  lock: LockedExperience,
  locationId: number,
  verdict: {
    sourceMembership: string;
    existence: string;
    clearFlag: boolean;
    decidedBy: number;
    note: string | null;
    flagSince?: Date | null;
  },
): Promise<void> {
  await client.query(`
    UPDATE experience_locations
    SET source_membership = $2::varchar,
        existence = $3,
        missing_since = CASE WHEN $4 THEN NULL ELSE COALESCE(missing_since, $8::timestamptz) END,
        -- Listed again by the curator's word: no longer a point that moved away (#1448).
        moved_to_location_id = CASE WHEN $2::varchar = 'present' THEN NULL ELSE moved_to_location_id END,
        state_decided_by = $5,
        state_decided_at = NOW(),
        state_note = $6
    WHERE id = $1 AND ${shownBySql('experience_locations', 'ARRAY[$7::int]')}
  `, [
    locationId, verdict.sourceMembership, verdict.existence, verdict.clearFlag,
    verdict.decidedBy, verdict.note, lock.id, verdict.flagSince ?? null,
  ]);
}

/**
 * A field a held proposal about a point can carry, and so the only ones a
 * published held point writes: its name, which is the point's, and the
 * picture, its credit, the subtitle and the article, which are its part's own
 * (#1270, #1963, ADR-0156 decision 3).
 */
export type HeldPointField = 'name' | PartField;

/**
 * The same list as a set: what the held-part plan accepts on a point
 * (`publishHeldParts.ts`) is what this writer can write, stated once.
 */
export const HELD_POINT_FIELDS: ReadonlySet<string> = new Set<HeldPointField>(
  ['name', 'image_url', 'metadata.imageCredit', 'subtitle', 'metadata.wikipediaUrl'],
);

export function isHeldPointField(field: string): field is HeldPointField {
  return HELD_POINT_FIELDS.has(field);
}

/**
 * Write the held fields of one point a gated run recorded rather than wrote
 * (ADR-0037), as `publishHeldParts.ts` planned them: the name on the point, the
 * rest on its part (`writePartFields`). A point that is no part's any more — its
 * site's components folded back into it — holds no picture or text of its own
 * (#2117), so those fields publish nowhere, as the place shows its own. The
 * values arrive as data; anything outside the closed list is refused rather
 * than put into a statement.
 */
export async function writeHeldPointFields(
  client: PoolClient,
  lock: LockedExperience,
  locationId: number,
  fields: ReadonlyArray<{ field: HeldPointField; value: unknown }>,
): Promise<void> {
  const ofPart: PartWrite['fields'] = {};
  for (const { field, value } of fields) {
    if (!isHeldPointField(field)) throw new Error(`A held point field this writer does not know: ${String(field)}`);
    if (field === 'name') {
      await client.query(
        `UPDATE experience_locations SET name = $3 WHERE id = $1 AND ${shownBySql('experience_locations', 'ARRAY[$2::int]')}`,
        [locationId, lock.id, value],
      );
      // A part is named for the name its point now holds, as the run would have named it.
      await followTheirPoints(client, lock, [locationId]);
    } else if (isPartField(field)) {
      ofPart[field] = value;
    }
  }
  if (Object.keys(ofPart).length === 0) return;
  await writePartFields(client, lock, [{ pointId: locationId, fields: ofPart }]);
}

/**
 * Move a place's points to another place: a serial site's line points, when a
 * curator gives the line to another place (`partLineController.ts`), or when a
 * merge moves the records that place them (`placeMerge.ts`). `only` names the
 * points to move; an empty list moves none.
 */
export async function movePoints(
  client: PoolClient,
  from: LockedExperience,
  to: LockedExperience,
  only?: number[],
): Promise<number[]> {
  const result = await client.query<{ id: number }>(
    `UPDATE experience_locations SET experience_id = $2
      WHERE experience_id = $1 AND merged_into_id IS NULL AND ($3::int[] IS NULL OR id = ANY($3::int[]))
      RETURNING id`,
    [from.id, to.id, only ?? null],
  );
  return result.rows.map(row => row.id);
}
