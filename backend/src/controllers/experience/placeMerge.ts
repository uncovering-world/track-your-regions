/**
 * Two rows that are one place become one place, and can become two again
 * (#1247, ADR-0046, ADR-0086).
 *
 * A merge folds one place into another in one transaction, under both places'
 * locks taken in the place order (`lockTwoExperiences`): the folded place's
 * memberships, work links, changeset rows, answers and part-of relations
 * (ADR-0100 decision 4) move to the survivor, a World Heritage list line
 * among them, so the site's next run finds its component on the survivor
 * (#2652). A link both
 * hold is folded into the survivor's, and every traveller's visit is
 * reconciled as ADR-0046 decision 5 says — the earlier date, both notes, the
 * later visit's rating. The folded place is kept, marked `merged_into_id`, at
 * its own coordinate; it keeps no membership, so no reader offers it, and the
 * survivor keeps its own coordinate, its records holding their views of it.
 * What moved is the merge's record (`experience_merges.moved`), and the undo
 * moves exactly that back: anything written to the survivor after the merge
 * stays with it.
 *
 * A serial object, a place shown only by its parts (`place_is_whole()`), is
 * never merged, a place and its own part stay two places, and so do two parts
 * of one whole (ADR-0203, ADR-0218 decision 13, `partsBarMerge`): what is one
 * place with another kind's place is one of the serial object's parts, while
 * an area or a line with parts, the Canal du Midi, merges as any place. The
 * one exception is a curator's *same group* answer (ADR-0218 decision 14,
 * #2126): Places of worship's Khajuraho
 * Group of Monuments folds into the World Heritage site that holds its item,
 * which stays whichever id is lower, under a merge whose reason says so.
 *
 * Every write to a catalogue table goes through that table's writer module;
 * this module orders them and writes the merge's own record, the visits and the
 * log.
 */

import type { PoolClient } from 'pg';
import { pool, rollbackQuietly } from '../../db/index.js';
import { joinKeptApart } from '../../db/keptApart.js';
import {
  holdPairingShared, lockPartsAndRegionKeys, lockTwoExperiences, markFolded, showAgain, shownWithoutAKind,
  type LockedExperience, type ShownFields,
} from '../../db/experienceWriter.js';
import { logCurationActs } from '../../db/curationLogWriter.js';
import { KINDS, MEMBERSHIPS } from '../../db/membership.js';
import { moveChangesOfPlace } from '../../services/sync/changeRecorder.js';
import { moveConflictDecisions } from './conflictDecisions.js';
import { moveHeldDecisions } from './heldDecisions.js';
import { moveMemberships, moveWholeRecords } from './membershipWriter.js';
import { partsBarMerge } from './partWriter.js';
import { SAME_GROUP } from '../../db/placeWholes.js';
import { separatedRecordsSql } from '../../db/separations.js';
import { followTheirRecords } from '../../db/partFieldsWriter.js';
import { reopenMergedPair } from './mergeProposalAnswers.js';
import { reopenSeriesQuestionOfMerge } from '../../db/seriesQuestionWriter.js';
import { reopenSeparationsUndoneBy } from './separationReopening.js';
import { placeAfterRelease } from './publishContents.js';
import { moveViewChoices } from './viewChoices.js';
import { foldLinks, moveLinks, unfoldLinks, type FoldedLinks } from './workWriter.js';
import { shareViewTrees } from '../../db/regionWriter.js';
import { foldVisits, unfoldVisits, type ReconciledVisits } from '../../db/visitWriter.js';

export type MergeReason = 'equal_wikidata_item' | 'curator' | typeof SAME_GROUP;

/** What a curator reads when a merge would join a serial object (ADR-0203, ADR-0218 decision 13). */
export const WHOLE_REFUSAL = 'A place shown only by its parts is never merged. Merge the part that is the same place instead.';
/** What a curator reads when one place is a part of the other (ADR-0203). */
export const OWN_PART_REFUSAL = 'One of the two places is a part of the other. A place and its own part are two places.';
/** What a curator reads when the folded place's parts would make the place that stays a serial object (ADR-0218 decision 13). */
export const SERIAL_SURVIVOR_REFUSAL = 'The parts would leave the place that stays shown only by its parts, which is never merged. Nothing was merged.';
/** What a curator reads when the parts that move would nest past the most places a chain holds (`part_chain_most_levels()`). */
export const TOO_DEEP_REFUSAL = 'The parts that move would nest more places deep than a chain of parts may. Nothing was merged.';
/** What a curator reads when both places hold one source's record of the same part, which one place holds once. */
export const SHARED_PART_REFUSAL = 'Both places have the same part from one source, which one place holds once. Nothing was merged.';
/** What a curator reads when both places are parts of one place made of parts. */
export const ONE_WHOLE_REFUSAL = 'Both places are parts of one place made of parts. Its parts are never merged.';

/** What a merge moved, which its undo moves back (ADR-0086 decision 1). */
export interface MergeRecord {
  memberships: number[];
  links: number[];
  foldedLinks: FoldedLinks;
  changes: number[];
  heldDecisions: number[];
  conflictDecisions: number[];
  rejections: number[];
  /** A curator's assignments of the folded place to a region, moved where the survivor had none there. */
  assignments?: number[];
  /**
   * Where other world views listed the folded place for its hand placements
   * (basis named, ADR-0219 decision 7), and which of those the survivor took
   * on: a placement still asked about keeps its listings, and the undo puts
   * back exactly these.
   */
  named?: number[];
  namedAdded?: number[];
  /** A curator's choices between two sources' views of the folded place (#1246). */
  viewChoices?: number[];
  /**
   * The records in a whole whose whole was the folded place (ADR-0198): a
   * merge recorded before records carried the relation named the relations
   * instead (`parts`), which moved with the folded place's own records.
   */
  wholeRecords?: number[];
  /**
   * What the survivor showed where it held no kind's record (#3350): the
   * records the merge brought it name and picture it from then on, and once
   * they are gone nothing stands behind the values they gave. Absent where a
   * kind of its own gives them, and on a merge recorded before the shown value
   * was derived.
   */
  shownBefore?: ShownFields;
  /**
   * The visits a folded visit was copied in as, and the survivor's visits it
   * reconciled, before and after: the undo takes back only what nobody has
   * written to since.
   */
  visits: ReconciledVisits;
}

interface Refusal {
  status: number;
  error: string;
}

/**
 * Fold `foldedId` into `survivorId`. `mergedBy` is the curator, or null for the
 * catalogue's own merge (ADR-0086 decision 5). Refuses a pair it cannot make
 * one place of, saying why, and changes nothing then.
 */
export async function mergePlaces(
  { survivorId, foldedId, mergedBy, reason, detail, regionId = null, within }: {
    survivorId: number; foldedId: number; mergedBy: number | null; reason: MergeReason; detail?: Record<string, unknown>;
    /** The region the curator's authority came from, named on the audit rows. */
    regionId?: number | null;
    /** Bookkeeping that rides in the merge's transaction, after its record is written (a separation's undo). */
    within?: (client: PoolClient, mergeId: number, locks: { survivor: LockedExperience; folded: LockedExperience }) => Promise<void>;
  },
): Promise<{ result?: { mergeId: number }; refusal?: Refusal }> {
  if (survivorId === foldedId) return { refusal: { status: 400, error: 'A place cannot be merged into itself' } };
  const client = await pool.connect();
  let unusable: Error | undefined;
  let mergeId: number;
  try {
    await client.query('BEGIN');
    const refuse = async (refusal: Refusal): Promise<{ refusal: Refusal }> => {
      unusable = await rollbackQuietly(client);
      return { refusal };
    };

    // Every view's tree before the places: their hand placements are listed again (db/locks.ts, #2833).
    await shareViewTrees(client);
    // Then the pairing key, shared, after the trees: a drain's batch and this write never overlap (`PAIRING_LOCK`).
    await holdPairingShared(client);
    const locked = await lockTwoExperiences(client, survivorId, foldedId);
    if (!locked) return await refuse({ status: 404, error: 'Experience not found' });
    const survivor = locked.get(survivorId)!;
    const folded = locked.get(foldedId)!;
    if (survivor.mergedInto !== null || folded.mergedInto !== null) {
      return await refuse({ status: 409, error: 'One of the two places has already been merged into another' });
    }
    if (await joinKeptApart(client, reason, survivorId, foldedId)) {
      return await refuse({ status: 409, error: 'A curator said the two are not one place' });
    }
    // ADR-0203, narrowed by ADR-0218 decision 13: a serial object is never
    // merged, a place is never merged with its own part, and two parts of one
    // whole stay two places. Asked first: a site and its own part, or a site
    // holding a kind's record, would otherwise be refused as something else.
    const barred = await partsBarMerge(client, survivor.lock, folded.lock, reason === SAME_GROUP);
    if (barred === 'whole') return await refuse({ status: 409, error: WHOLE_REFUSAL });
    if (barred === 'own-part') return await refuse({ status: 409, error: OWN_PART_REFUSAL });
    if (barred === 'one-whole') return await refuse({ status: 409, error: ONE_WHOLE_REFUSAL });
    // A part deeper than `place_ancestors()` walks is still the place's own,
    // and folded into its whole it would close a loop.
    if (await partAtAnyDepth(client, survivorId, foldedId)) return await refuse({ status: 409, error: OWN_PART_REFUSAL });
    const held = await heldByBoth(client, foldedId, survivorId);
    if (held) return await refuse({ status: 409, error: held });

    // A chain already past the limit is the catalogue check's to list
    // (parts-in-a-loop-or-too-deep): the merge refuses only one it takes there.
    const pastLimitBefore = await relationsPastLimit(client, [survivorId, foldedId], survivorId);
    const record = await moveEverything(client, folded.lock, survivor.lock);
    // ADR-0218 decision 13: an area or a line with parts may be folded, and its
    // parts' records move with it. The place that stays takes the shape what it
    // then holds gives it (ADR-0255): its own outline or line keeps it an area
    // or a line, and parts more than 1 km apart with neither make it a serial
    // object this merge would stand on, as does a curator's pinned none. Asked once they have
    // moved, as a first part's word is (`serialRefusal`), and refused but for
    // a same group answer, which is the one merge onto a serial object.
    if (reason !== SAME_GROUP) {
      const serial = await client.query<{ serial: boolean }>('SELECT place_is_whole($1) AS serial', [survivorId]);
      if (serial.rows[0].serial) return await refuse({ status: 409, error: SERIAL_SURVIVOR_REFUSAL });
    }
    // The folded place's part relations now hang under the survivor's wholes
    // and over its parts: every chain through the survivor is asked of the
    // one rule a part writer asks (`part_chain_refusal()`, #2126).
    const pastLimitAfter = await relationsPastLimit(client, [survivorId], survivorId);
    if ([...pastLimitAfter].some(relation => !pastLimitBefore.has(relation))) {
      return await refuse({ status: 409, error: TOO_DEEP_REFUSAL });
    }
    await markFolded(client, folded.lock, survivorId);
    // A folded place is placed nowhere (ADR-0232 decision 5): its rows go in
    // this transaction, under the region keys `moveEverything` took.
    await client.query('SELECT refresh_place_regions(ARRAY[$1::int])', [foldedId]);
    const inserted = await client.query<{ id: number }>(
      `INSERT INTO experience_merges (survivor_id, folded_id, merged_by, reason, moved)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [survivorId, foldedId, mergedBy, reason, JSON.stringify(record)],
    );
    mergeId = inserted.rows[0].id;
    await logOnBoth(client, 'merged', {
      survivorId, foldedId, mergeId, userId: mergedBy, reason, detail, regionId, memberships: record.memberships,
    });
    if (within) await within(client, mergeId, { survivor: survivor.lock, folded: folded.lock });
    await client.query('COMMIT');
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
  // The survivor holds the folded place's records now, and with them its
  // ground; the folded place's own ground is placed nowhere any more.
  await placeAfterRelease(survivorId, 'Merging into experience %d moved its records');
  await placeAfterRelease(foldedId, 'Merging experience %d into another folded its ground');
  return { result: { mergeId } };
}

/**
 * Why the survivor cannot take what the folded place holds, or null: a kind
 * both are in, since one place holds one membership per kind (ADR-0086
 * decision 4), or a part both hold one source's record of, since a source
 * holds one record of a place in a whole, so the folded place's would stay
 * behind with the folded place as that part's whole (`moveWholeRecords`).
 */
async function heldByBoth(client: PoolClient, foldedId: number, survivorId: number): Promise<string | null> {
  const kind = await client.query(
    `SELECT 1 FROM ${MEMBERSHIPS} f JOIN ${MEMBERSHIPS} s ON s.kind_id = f.kind_id
      WHERE f.experience_id = $1 AND s.experience_id = $2 LIMIT 1`,
    [foldedId, survivorId],
  );
  if ((kind.rowCount ?? 0) > 0) return 'Both places belong to the same kind, which one place cannot hold twice';
  const part = await client.query(
    `SELECT 1 FROM ${MEMBERSHIPS} f JOIN ${MEMBERSHIPS} s
         ON s.whole_id = $2 AND s.source_id = f.source_id AND s.experience_id = f.experience_id
      WHERE f.whole_id = $1 LIMIT 1`,
    [foldedId, survivorId],
  );
  return (part.rowCount ?? 0) > 0 ? SHARED_PART_REFUSAL : null;
}

/**
 * The relations of `places` that stand in a loop or a chain past
 * `part_chain_most_levels()`, as `whole:part`, each of `places` read as `as`:
 * a merge's moves give the folded place's relations to the survivor, so a
 * relation past the limit after them that was not past it before is one the
 * merge made.
 */
async function relationsPastLimit(client: PoolClient, places: number[], as: number): Promise<Set<string>> {
  const found = await client.query<{ relation: string }>(
    `SELECT DISTINCT (CASE WHEN p.whole_id = ANY($1::int[]) THEN $2 ELSE p.whole_id END) || ':'
                  || (CASE WHEN p.part_id = ANY($1::int[]) THEN $2 ELSE p.part_id END) AS relation
       FROM experience_parts p
      WHERE (p.whole_id = ANY($1::int[]) OR p.part_id = ANY($1::int[]))
        AND (part_chain_refusal(p.whole_id, p.part_id)).refusal IS NOT NULL`,
    [places, as],
  );
  return new Set(found.rows.map(row => row.relation));
}

/**
 * Whether one of two places is a part of the other at some level, walked to
 * the end: `place_ancestors()` stops eight levels up, and a part deeper than
 * that, folded into its whole, would close a loop. Each walk carries its path
 * and never steps onto a place already on it, so a loop already in the data
 * ends it rather than letting another through.
 */
async function partAtAnyDepth(client: PoolClient, a: number, b: number): Promise<boolean> {
  const found = await client.query<{ own: boolean }>(
    `WITH RECURSIVE below (top, id, path) AS (
       SELECT p.whole_id, p.part_id, ARRAY[p.whole_id, p.part_id] FROM experience_parts p WHERE p.whole_id IN ($1, $2)
       UNION ALL
       SELECT b.top, p.part_id, b.path || p.part_id
         FROM experience_parts p JOIN below b ON p.whole_id = b.id
        WHERE NOT p.part_id = ANY(b.path)
     )
     SELECT EXISTS (SELECT 1 FROM below WHERE id = CASE WHEN top = $1 THEN $2 ELSE $1 END) AS own`,
    [a, b],
  );
  return found.rows[0].own;
}

/** The moves, in the order `db/locks.ts` asks: the objects are locked; their contents follow. */
async function moveEverything(client: PoolClient, folded: LockedExperience, survivor: LockedExperience): Promise<MergeRecord> {
  await lockPartsAndRegionKeys(client, [folded, survivor]);
  const shownBefore = await shownWithoutAKind(client, survivor);
  const foldedLinks = await foldLinks(client, folded, survivor);
  const links = await moveLinks(client, folded, survivor);
  const memberships = await moveMemberships(client, folded, survivor);
  const changes = await moveChangesOfPlace(client, folded, survivor);
  const heldDecisions = await moveHeldDecisions(client, folded, survivor);
  const conflictDecisions = await moveConflictDecisions(client, folded, survivor);
  const rejections = await moveRejections(client, folded.id, survivor.id);
  const { assignments, named, namedAdded } = await moveManualAssignments(client, folded.id, survivor.id);
  const viewChoices = await moveViewChoices(client, folded, survivor);
  const wholeRecords = await moveWholeRecords(client, folded, survivor);
  const visits = await foldVisits(client, folded.id, survivor.id);
  return {
    memberships, links, foldedLinks, changes, heldDecisions, conflictDecisions, rejections,
    assignments, named, namedAdded, viewChoices, wholeRecords, visits,
    ...(shownBefore ? { shownBefore } : {}),
  };
}

/** A region's refusal of the folded place, where the survivor has none in that region. */
async function moveRejections(client: PoolClient, from: number, to: number, only?: number[]): Promise<number[]> {
  const result = await client.query<{ id: number }>(
    `UPDATE experience_rejections f SET experience_id = $2
      WHERE f.experience_id = $1 AND ($3::int[] IS NULL OR f.id = ANY($3::int[]))
        AND NOT EXISTS (SELECT 1 FROM experience_rejections s WHERE s.experience_id = $2 AND s.region_id = f.region_id)
      RETURNING f.id`,
    [from, to, only ?? null],
  );
  return result.rows.map(row => row.id);
}

/**
 * A curator's assignment of the folded place to a region, where the survivor
 * holds no assignment of its own there: the refresh derives the automatic rows
 * from where a place's ground lies, and a manual one is a curator's word no
 * ground repeats, so without the move the folded place's address would lead to
 * a place that region does not list. The curator's word wins over an automatic
 * row the place taking it holds in that region, so that row gives way and the
 * manual row moves with its id, which the undo (`back`, the merge's record)
 * moves back the same way. Both places are listed again in every other world
 * view (ADR-0219 decision 7), which also gives the place that gave it up the
 * automatic row its own ground gives there. A placement still asked about
 * keeps its listings until the answer, and a refresh of a place asked about
 * leaves them as they are: the merge hands the folded place's listings to the
 * survivor, and the undo takes back from the survivor only those it added and
 * gives the folded place back its own.
 */
async function moveManualAssignments(
  client: PoolClient, from: number, to: number, back?: Pick<MergeRecord, 'assignments' | 'named' | 'namedAdded'>,
): Promise<Required<Pick<MergeRecord, 'assignments' | 'named' | 'namedAdded'>>> {
  const only = back ? back.assignments ?? [] : null;
  await client.query(
    `DELETE FROM experience_regions s
      USING experience_regions f
      WHERE s.experience_id = $2 AND s.assignment_type IS DISTINCT FROM 'manual'
        AND f.experience_id = $1 AND f.assignment_type = 'manual' AND f.region_id = s.region_id
        AND ($3::int[] IS NULL OR f.id = ANY($3::int[]))`,
    [from, to, only],
  );
  const result = await client.query<{ id: number }>(
    `UPDATE experience_regions f SET experience_id = $2
      WHERE f.experience_id = $1 AND f.assignment_type = 'manual' AND ($3::int[] IS NULL OR f.id = ANY($3::int[]))
        AND NOT EXISTS (SELECT 1 FROM experience_regions s WHERE s.experience_id = $2 AND s.region_id = f.region_id)
      RETURNING f.id`,
    [from, to, only],
  );
  const assignments = result.rows.map(row => row.id);
  // Undone, the listings the merge copied go back even where a curator has
  // answered the moved question since and no row moves back.
  if (assignments.length === 0 && !back) return { assignments, named: [], namedAdded: [] };
  let named: number[] = [];
  let namedAdded: number[] = [];
  if (back) {
    // Each listing the merge added, unless the survivor's own hand placements
    // give it now.
    await client.query(`
      DELETE FROM experience_shape_regions
       WHERE experience_id = $1 AND basis = 'named' AND region_id = ANY($2::int[])
         AND region_id NOT IN (SELECT n.region_id FROM place_named_regions(ARRAY[$1::int]) n)
    `, [from, back.namedAdded ?? []]);
    await client.query(`
      INSERT INTO experience_shape_regions (experience_id, region_id, basis)
      SELECT $1, r.id, 'named' FROM regions r WHERE r.id = ANY($2::int[])
      ON CONFLICT DO NOTHING
    `, [to, back.named ?? []]);
  } else {
    named = (await client.query<{ region_id: number }>(
      "SELECT region_id FROM experience_shape_regions WHERE experience_id = $1 AND basis = 'named' ORDER BY 1", [from],
    )).rows.map(row => row.region_id);
    namedAdded = (await client.query<{ region_id: number }>(`
      INSERT INTO experience_shape_regions (experience_id, region_id, basis)
      SELECT $1, r, 'named' FROM unnest($2::int[]) AS r
      ON CONFLICT DO NOTHING
      RETURNING region_id
    `, [to, named])).rows.map(row => row.region_id).sort((a, b) => a - b);
  }
  await client.query('SELECT refresh_place_named_regions(ARRAY[$1::int, $2::int])', [from, to]);
  return { assignments, named, namedAdded };
}

/** The merge, or its undo, in each place's history. */
async function logOnBoth(
  client: PoolClient,
  action: 'merged' | 'merge_undone',
  { survivorId, foldedId, mergeId, userId, regionId = null, reason, detail, memberships }: {
    survivorId: number; foldedId: number; mergeId: number; userId: number | null; regionId?: number | null;
    reason?: MergeReason; detail?: Record<string, unknown>; memberships: number[];
  },
): Promise<void> {
  // The two places by name and the kinds that moved, as they stood at the act:
  // what a curator reads in the history is the place, not its id.
  const named = await client.query<{ survivor_name: string; folded_name: string; kinds: string[] }>(
    `SELECT (SELECT name FROM experiences WHERE id = $1) AS survivor_name,
            (SELECT name FROM experiences WHERE id = $2) AS folded_name,
            array(SELECT k.name FROM ${MEMBERSHIPS} m JOIN ${KINDS} k ON k.id = m.kind_id
                   WHERE m.id = ANY($3::int[]) ORDER BY k.display_priority, k.id) AS kinds`,
    [survivorId, foldedId, memberships],
  );
  const { survivor_name: survivorName, folded_name: foldedName, kinds } = named.rows[0];
  const details = {
    mergeId, survivorId, foldedId, survivorName, foldedName, kinds, ...(reason ? { reason } : {}), ...(detail ?? {}),
  };
  // A merge may be the catalogue's own and name no curator (ADR-0086); its undo is always a curator's.
  const places = [survivorId, foldedId];
  if (action === 'merged') {
    await logCurationActs(client, places.map(place => ({ experienceId: place, curatorId: userId, action, regionId, details })));
    return;
  }
  if (userId === null) throw new Error('A merge is undone by a curator, who is named');
  await logCurationActs(client, places.map(place => ({ experienceId: place, curatorId: userId, action, regionId, details })));
}

/**
 * Undo a merge (ADR-0046 decision 5): what the record says moved goes back, the
 * survivor's visits are as they were, and the folded place is a place again.
 * Anything written to the survivor since stays with it.
 */
export async function undoMerge(
  mergeId: number,
  userId: number,
  logRegionId: number | null = null,
): Promise<{ result?: { survivorId: number; foldedId: number }; refusal?: Refusal }> {
  const found = await pool.query<{ survivor_id: number; folded_id: number; moved: MergeRecord; undone_at: Date | null }>(
    'SELECT survivor_id, folded_id, moved, undone_at FROM experience_merges WHERE id = $1',
    [mergeId],
  );
  const merge = found.rows[0];
  if (!merge) return { refusal: { status: 404, error: 'Merge not found' } };
  if (merge.undone_at !== null) return { refusal: { status: 409, error: 'Already answered: this merge was undone' } };
  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN');
    const refuse = async (refusal: Refusal): Promise<{ refusal: Refusal }> => {
      unusable = await rollbackQuietly(client);
      return { refusal };
    };
    await shareViewTrees(client);
    // Then the pairing key, shared, after the trees: a drain's batch and this write never overlap (`PAIRING_LOCK`).
    await holdPairingShared(client);
    const locked = await lockTwoExperiences(client, merge.survivor_id, merge.folded_id);
    if (!locked) return await refuse({ status: 404, error: 'Experience not found' });
    const survivor = locked.get(merge.survivor_id)!;
    const folded = locked.get(merge.folded_id)!;
    const again = await client.query<{ undone_at: Date | null }>(
      'SELECT undone_at FROM experience_merges WHERE id = $1 FOR UPDATE', [mergeId],
    );
    if (again.rows[0].undone_at !== null || folded.mergedInto !== merge.survivor_id) {
      return await refuse({ status: 409, error: 'Already answered: this merge was undone' });
    }
    // A later merge folded the survivor into a third place, which holds what
    // this one moved now: undoing this first would move nothing and strand the
    // folded place with no membership.
    if (survivor.mergedInto !== null) {
      return await refuse({
        status: 409, error: 'The place this was merged into has since been merged into another — undo that merge first',
      });
    }
    // A later merge into the same place may have folded a point or a link into
    // one this merge moved, so undoing this first would carry that merge's
    // placements away with it: merges into one place are undone last first.
    const later = await client.query(
      'SELECT 1 FROM experience_merges WHERE survivor_id = $1 AND id > $2 AND undone_at IS NULL LIMIT 1',
      [merge.survivor_id, mergeId],
    );
    if ((later.rowCount ?? 0) > 0) {
      return await refuse({
        status: 409, error: 'A later merge into the same place is still in effect — undo that merge first',
      });
    }
    // A kind this merge brought was separated into a place of its own since
    // (ADR-0144): what the record names is not on the survivor any more, and
    // undoing would leave the folded place with no membership.
    const separated = await client.query(
      `SELECT 1 FROM experience_separations s
        WHERE s.original_id = $1 AND s.undone_at IS NULL
          AND ${separatedRecordsSql('s')} && ARRAY(SELECT jsonb_array_elements_text($2::jsonb)::int) LIMIT 1`,
      [merge.survivor_id, JSON.stringify(merge.moved.memberships)],
    );
    if ((separated.rowCount ?? 0) > 0) {
      return await refuse({
        status: 409, error: 'A kind this merge brought has since been separated into a place of its own; that place is what the merge brought now',
      });
    }
    await moveEverythingBack(client, merge.moved, folded.lock, survivor.lock);
    await markFolded(client, folded.lock, null);
    // A pair a curator answered *one place* ran this merge (#1249): apart
    // again, the two are a question again, or the record would say one place
    // of two places and the pass would never ask.
    await reopenMergedPair(client, { a: survivor.lock, b: folded.lock }, mergeId);
    // So does a series question answered *the same place as …* (#2126): the
    // place stands on its own again, and is asked again.
    await reopenSeriesQuestionOfMerge(client, mergeId);
    // A merge that undid a separation (ADR-0144 decision 5): undone, the two
    // are separate again, so the separation stands again, with its word and
    // its questions.
    await reopenSeparationsUndoneBy(client, mergeId, userId, folded.lock, survivor.lock);
    await client.query(
      'UPDATE experience_merges SET undone_at = NOW(), undone_by = $2 WHERE id = $1', [mergeId, userId],
    );
    await logOnBoth(client, 'merge_undone', {
      survivorId: merge.survivor_id, foldedId: merge.folded_id, mergeId, userId, regionId: logRegionId,
      memberships: merge.moved.memberships,
    });
    await client.query('COMMIT');
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
  await placeAfterRelease(merge.survivor_id, 'Undoing a merge moved records off experience %d');
  await placeAfterRelease(merge.folded_id, 'Undoing a merge moved records back to experience %d');
  return { result: { survivorId: merge.survivor_id, foldedId: merge.folded_id } };
}

async function moveEverythingBack(
  client: PoolClient, record: MergeRecord, folded: LockedExperience, survivor: LockedExperience,
): Promise<void> {
  await lockPartsAndRegionKeys(client, [folded, survivor]);
  await unfoldVisits(client, record.visits);
  await unfoldLinks(client, record.foldedLinks);
  await moveLinks(client, survivor, folded, record.links);
  await moveMemberships(client, survivor, folded, record.memberships);
  await moveChangesOfPlace(client, survivor, folded, record.changes);
  await moveHeldDecisions(client, survivor, folded, record.heldDecisions);
  await moveConflictDecisions(client, survivor, folded, record.conflictDecisions);
  await moveRejections(client, survivor.id, folded.id, record.rejections);
  // A merge recorded before assignments moved recorded none, and moves none back.
  await moveManualAssignments(client, survivor.id, folded.id, record);
  await moveViewChoices(client, survivor, folded, record.viewChoices ?? []);
  await moveWholeRecords(client, survivor, folded, record.wholeRecords ?? []);
  if (record.shownBefore) await showAgain(client, survivor, record.shownBefore);
  // Whichever of the two is a component part again is named and placed for its
  // line: while the merge stood, the site's run may have renamed or moved it,
  // and a place no relation named did not follow.
  await followTheirRecords(client, folded, null);
  await followTheirRecords(client, survivor, null);
}
