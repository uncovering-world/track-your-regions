/**
 * The writes to `unplaced_works` (#1751, ADR-0345): the famous works a run
 * collected and could place nowhere, each a question to a curator. The table's
 * writers are a closed list the backend lint names
 * (`UNPLACED_WORK_WRITE_RULES`, ADR-0069): this module alone.
 */

import type { PoolClient } from 'pg';
import type { ImageCredit } from '../services/sync/imageCredit.js';

/** One work a run placed nowhere, as the run read it. */
export interface UnplacedWork {
  item: string;
  name: string;
  type: string;
  makers: string[];
  imageUrl: string | null;
  /** Whose picture it is; null where there is no picture. */
  imageCredit: ImageCredit | null;
  sitelinks: number;
  /** The names its item gives for where it is; empty where the item says nothing. */
  statedAt: string[];
}

/** The answers a curator gives (`unplaced_works.answer`); "Not sure" writes nothing. */
export type UnplacedWorkAnswer = 'shown_at' | 'not_one_object' | 'nowhere';

/** The widths `unplaced_works` stores a type and a name at. */
const TYPE_WIDTH = 50;
const NAME_WIDTH = 500;

/**
 * Write the works a run of `sourceId` places nowhere: a new one is asked from
 * now, one asked before is read again and keeps its date. Takes back the
 * unanswered rows of this source the run no longer reads, but, `onSubset`, for
 * the items our copy of Wikidata does not hold: the run could not read those.
 * The least known is written first: the queue lists the works of one run by
 * their ids, the last first. Answers how many it asked anew and
 * how many it took back.
 */
export async function writeUnplacedWorks(
  client: Pick<PoolClient, 'query'>, sourceId: number, syncLogId: number | null, works: readonly UnplacedWork[], onSubset = false,
): Promise<{ asked: number; withdrawn: number }> {
  const written = await client.query<{ asked: boolean }>(
    `INSERT INTO unplaced_works AS u (item, source_id, name, work_type, makers, image_url, image_credit, sitelinks_count, stated_at, sync_log_id)
     SELECT r.item, $2, r.name, r.type, r.makers, r.image_url, r.image_credit, r.sitelinks, r.stated_at, $3
       FROM jsonb_to_recordset($1::jsonb) AS r(
         item text, name text, type text, makers text[], image_url text, image_credit jsonb, sitelinks int, stated_at text[])
      ORDER BY r.sitelinks
     ON CONFLICT (item) DO UPDATE
        SET name = EXCLUDED.name, work_type = EXCLUDED.work_type, makers = EXCLUDED.makers, image_url = EXCLUDED.image_url,
            image_credit = EXCLUDED.image_credit, sitelinks_count = EXCLUDED.sitelinks_count, stated_at = EXCLUDED.stated_at, read_at = NOW()
      WHERE u.source_id = EXCLUDED.source_id
     RETURNING (xmax = 0) AS asked`,
    [JSON.stringify(works.map(work => ({
      item: work.item, name: work.name.slice(0, NAME_WIDTH), type: work.type.slice(0, TYPE_WIDTH),
      makers: work.makers.map(maker => maker.slice(0, NAME_WIDTH)), image_url: work.imageUrl, image_credit: work.imageCredit, sitelinks: work.sitelinks,
      stated_at: work.statedAt.map(name => name.slice(0, NAME_WIDTH)),
    }))), sourceId, syncLogId],
  );
  const withdrawn = await client.query(
    `DELETE FROM unplaced_works WHERE source_id = $1 AND answer IS NULL AND NOT item = ANY($2::text[])
        AND (NOT $3::boolean OR EXISTS (SELECT 1 FROM wikidata_entities w WHERE w.id = unplaced_works.item))`,
    [sourceId, works.map(work => work.item), onSubset],
  );
  return { asked: written.rows.filter(row => row.asked).length, withdrawn: withdrawn.rowCount ?? 0 };
}

/** Keep a curator's answer to the question, which the caller has locked and found open. */
export async function answerUnplacedWork(
  client: PoolClient, id: number, answer: UnplacedWorkAnswer, curatorId: number,
): Promise<void> {
  await client.query(
    'UPDATE unplaced_works SET answer = $2, answered_by = $3, answered_at = NOW() WHERE id = $1', [id, answer, curatorId]);
}

/** Ask again where the work `item` is shown, once the place a curator named for it is taken back (#3741). */
export async function askUnplacedWorkAgain(client: PoolClient, item: string): Promise<void> {
  await client.query(
    `UPDATE unplaced_works SET answer = NULL, answered_by = NULL, answered_at = NULL WHERE item = $1 AND answer = 'shown_at'`, [item]);
}
