/**
 * Publishing the unread parts and works under an object — the named ones, or
 * all of them.
 *
 * Its own module rather than functions inside `publishController.ts`, because
 * the question stands on its own and has no dependency on the transaction
 * shell that calls it: no lock, no refusal, no audit row, no scope check.
 * `publishContents` takes only the client already inside somebody else's
 * transaction and the id.
 */

import type { PoolClient } from 'pg';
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
