/**
 * Publishing the unread parts and works under an object — the named ones, or
 * all of them — and placing the object again afterward, since a part shown
 * now places its whole.
 *
 * Its own module rather than functions inside `publishController.ts`, because
 * both questions stand on their own and have no dependency on the transaction
 * shell that calls them: no lock, no refusal, no audit row, no scope check.
 * `publishContents` takes only the client already inside somebody else's
 * transaction and the id; `placeAfterRelease` takes only the id, since it runs
 * after that transaction has committed and opens transactions of its own.
 */

import type { PoolClient } from 'pg';
import { pool } from '../../db/index.js';
import {
  assignRegionsForExperiences, worldViewsWithGeometry,
} from '../../services/sync/regionAssignmentService.js';
import { lockWorksToPublish, publishUnreadLinks, publishUnreadWorks } from './workWriter.js';
import type { LockedExperience } from '../../db/experienceWriter.js';
import { placedLinkSql } from '../../db/readerPredicates.js';
import { linkAnsweredBySql, partRecordsReachedSql, unreadLinkSql } from './waitingCounts.js';
import { answerPartRecords } from './membershipWriter.js';

/**
 * The unread parts and works one membership's answer reaches, by id (#1290):
 * exactly the rows its section drew — the rows asked through it; for an
 * arrival, the rows its run placed that no offered membership is asked
 * through; and, for an arrival that is the place's only membership, the rows
 * nothing placed and no kind yet answers for (`partRecordsReachedSql`,
 * `linkAnsweredBySql`) — the named ones among them. A part is named by its
 * record in its whole. Read under the lock **before** the caller makes an
 * arriving membership offered: read after, a row another kind's section drew
 * would be asked through the arrival's kind where that kind sorts first, and
 * go out with an arrival no section of that kind showed it under. A kind
 * named alone leaves the other kind's rows untouched, as `publishContents`'
 * own naming rule has it. Read by the publish (`publishController.ts`) and by
 * the admission's override (`lifecycleController.ts`), which both reach
 * `publishContents`.
 */
export async function contentsReached(
  client: PoolClient,
  experienceId: number,
  { recordIds, treasureIds, membershipId }: { recordIds?: number[]; treasureIds?: number[]; membershipId: number },
): Promise<{ recordIds?: number[]; treasureIds?: number[] }> {
  const reached = await client.query<{ parts: number[]; works: number[] }>(
    `SELECT COALESCE((SELECT array_agg(id) FROM (${partRecordsReachedSql('$1::int', '$2::int', 'unread')}) parts
                       WHERE $3::int[] IS NULL OR id = ANY($3::int[])), '{}') AS parts,
            COALESCE((SELECT array_agg(DISTINCT et.treasure_id) FROM experience_treasures et
                       JOIN treasures t ON t.id = et.treasure_id
                       WHERE et.experience_id = $1 AND ${placedLinkSql('et')} AND ${unreadLinkSql('et', 't')}
                         AND ${linkAnsweredBySql('et', '$2::int')}
                         AND ($4::int[] IS NULL OR et.treasure_id = ANY($4::int[]))), '{}') AS works`,
    [experienceId, membershipId, recordIds ?? null, treasureIds ?? null],
  );
  const { parts, works } = reached.rows[0];
  const namesParts = recordIds !== undefined || treasureIds === undefined;
  const namesWorks = treasureIds !== undefined || recordIds === undefined;
  return { recordIds: namesParts ? parts : undefined, treasureIds: namesWorks ? works : undefined };
}

/**
 * Whether a publish naming these ids publishes the venue's pending works: when
 * it names works, or names nothing at all. Naming only parts leaves every
 * work where it is. `publishContents` decides by it, and a caller that locks
 * the works ahead of it (`publishUnderLock`) asks the same question here
 * rather than restating it.
 */
export function worksPublished(recordIds?: number[], treasureIds?: number[]): boolean {
  return treasureIds !== undefined || recordIds === undefined;
}

/**
 * Publish the unread parts and works — the named ones, or all of them.
 *
 * Which kinds run is decided from the ids alone, not from whether this is an
 * object or a contents publish — that decision (whether the experience's own
 * row is also touched) is the caller's to make, and is orthogonal to this
 * one. `anyNamed` false means neither array was sent, which covers an object
 * publish and a bare `{ contentsOnly: true }` publish identically: both mean
 * "every pending row of both kinds", differing only in whether the
 * experience's own state comes with it. `anyNamed` true means the caller
 * named at least one kind, and named exactly what was named: `{ treasureIds }`
 * alone must not touch a single part, or a curator answering the `contents`
 * card's treasure count would silently also publish parts nobody asked about.
 *
 * `curation_state = 'pending'` on every statement keeps the counts honest:
 * `rowCount` then reports what this call changed rather than how many ids the
 * caller happened to send. The named predicate is appended rather than written
 * as `($2::int[] IS NULL OR …)`, so each statement asks one question and each
 * parameter has one job.
 */
export async function publishContents(
  client: PoolClient,
  lock: LockedExperience,
  recordIds?: number[],
  treasureIds?: number[],
  membershipId?: number,
): Promise<{
  locationsPublished: number;
  treasureLinksPublished: number;
  treasuresPublished: number;
}> {
  const anyNamed = recordIds !== undefined || treasureIds !== undefined;

  let locationsPublished = 0;
  if (recordIds !== undefined || !anyNamed) {
    // Exactly the parts the `contents` card shows, the named ones among them.
    locationsPublished = (await answerPartRecords(client, lock, 'publish', {
      sql: `SELECT id FROM (${partRecordsReachedSql('$1::int', '$2::int', 'unread')}) r
             WHERE $3::int[] IS NULL OR id = ANY($3::int[])`,
      params: [membershipId ?? null, recordIds ?? null],
    })).length;
  }

  let treasureLinksPublished = 0;
  let treasuresPublished = 0;
  if (worksPublished(recordIds, treasureIds)) {
    // The works this writes, locked ascending in one statement before the
    // UPDATE takes them in scan order (#1095); where the caller already took
    // them, with the held works, the rows are this transaction's already.
    await lockWorksToPublish(client, lock, { heldRefs: [], pending: { treasureIds, membershipId } });
    // Two states from one id, because they are two facts: the link says this
    // work has been passed as being *here*, the work says it has been passed at
    // all — "checked once, globally" (ADR-0025 decision 2). A reader's treasure
    // list gates both, so publishing one and not the other would leave the
    // card's count unanswered.
    treasureLinksPublished = await publishUnreadLinks(client, lock, treasureIds, membershipId);
    treasuresPublished = await publishUnreadWorks(client, lock, treasureIds, membershipId);
  }

  return { locationsPublished, treasureLinksPublished, treasuresPublished };
}

/**
 * Place the object again, because where it stands may have moved.
 *
 * A place is placed by its ground: its coordinate, its own outline and line
 * (ADR-0232 decision 5), and its parts' ground for a whole. Every caller is a
 * curator's act that may have moved one of them: a published or accepted
 * coordinate, a place's coordinate corrected (`correctPlace`), a
 * shape chosen, a merge or a separation moving records between two places, a
 * verdict on a part's line, a part published, turned down or asked about
 * again. Placement reads geometry, so it runs after the commit;
 * which of the place's regions a reader finds it in does not wait for it: the
 * trigger on a record's gate refreshes that in the writer's transaction
 * (`refresh_place_regions()`, ADR-0197).
 *
 * Reports failure rather than throwing, the way `recordPlacementFailure`
 * downgrades a run to `partial`: by the time this runs the publication is
 * committed, so an exception here would answer 500 to a curator whose click did
 * land — and the caller's `catch` would run ROLLBACK on a transaction that no
 * longer exists. What is stale on a failure is `experience_regions` for one
 * object, and the remedy is a re-assignment, so the honest answer is to say the
 * publication happened and that this did not.
 *
 * Every world view is attempted and every failure named, rather than stopping at
 * the first: each one is its own transaction over its own regions, so one failing
 * says nothing about the next, and abandoning the rest would leave them stale
 * with nothing saying which. `placeMovedExperiences` collects them the same way
 * for the same reason. Returns one entry per world view that failed, empty when
 * they all placed — the caller turns "any" into `placementFailed` and hands the
 * entries themselves to the curator, who cannot re-assign anything and needs to
 * be able to say which object and which world views to an admin who can.
 *
 * Each failure is named twice over: `worldViewName` for the person reading the
 * notice and `worldViewId` for the admin they take it to. The name is looked up
 * once, for the failures only, and a lookup that fails itself costs nothing —
 * the id still identifies the world view, and this whole path is already the
 * error path.
 */
export async function placeAfterRelease(
  experienceId: number,
  // What sent it here, in the log's own words. The default line is true of a
  // publication that showed a part, and of an admission that published an
  // arrival's parts. Every other caller sends its own: a curator's verdict on a
  // part's line, a correction, accepting the source's coordinate, turning down
  // a part (ADR-0053), asking again about one (#859), and a merge of two places
  // or its undo (ADR-0086). Nothing is published on any of those, and a log
  // line naming the wrong cause sends whoever reads it to the wrong code.
  trigger = 'Publishing experience %d showed a part',
): Promise<Array<{ worldViewId: number | null; worldViewName: string | null }>> {
  const failed: number[] = [];
  let worldViews: number[];
  try {
    worldViews = await worldViewsWithGeometry();
  } catch (error) {
    // Its own catch, outside the loop: a transient failure listing world views
    // means nothing was placed at all, which is a different sentence from a named
    // world view refusing — and the one case with no world view to name.
    const message = error instanceof Error ? error.message : String(error);
    console.error('%s but the world views to place it in could not be listed: %s',
      trigger.replace('%d', String(experienceId)), message);
    return [{ worldViewId: null, worldViewName: null }];
  }

  for (const worldViewId of worldViews) {
    try {
      await assignRegionsForExperiences([experienceId], worldViewId);
    } catch (error) {
      // Constant format string, as everywhere this codebase logs a value: a
      // template literal lets that value forge the shape of a log line.
      const message = error instanceof Error ? error.message : String(error);
      console.error('%s but re-placing it in world view %d failed: %s',
        trigger.replace('%d', String(experienceId)), worldViewId, message);
      failed.push(worldViewId);
    }
  }
  if (failed.length === 0) return [];

  const names = new Map<number, string>();
  try {
    const named = await pool.query(
      `SELECT id, name FROM world_views WHERE id = ANY($1::int[])`, [failed]);
    for (const row of named.rows) names.set(row.id as number, row.name as string);
  } catch (error) {
    // Deliberately swallowed: the ids are already the answer, and failing the
    // whole call over a cosmetic lookup would report a publication that landed
    // as an error.
    console.error('%s but the world views that failed to place could not be named: %s',
      trigger.replace('%d', String(experienceId)), error instanceof Error ? error.message : String(error));
  }
  return failed.map(id => ({ worldViewId: id, worldViewName: names.get(id) ?? null }));
}
