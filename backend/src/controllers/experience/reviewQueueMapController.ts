/**
 * The review queue's open questions as points on a map (#2477).
 * GET /api/experiences/review/queue/map?q=&source=&kind=&region=&run=&aside=
 *
 * The list pages the open questions and draws a card for each; the map draws
 * every one at once, so a curator sees where they are before opening any. Both
 * read the same questions: the union of their keys, the curator's scope and the
 * chips are `scopedQuestionsSql` and `selectedSql` (`reviewQueueKeys.ts`), and
 * the request's chips are parsed by `queueSelection` (`reviewQueueController.ts`).
 * What this read leaves out is the list's own: the order, the page, the facets.
 *
 * **One entry per place.** Every key's id is a place — the object the question is
 * about, a museum for its works' questions, a serial site for its parts' — so the
 * questions are grouped by it and the place is one marker. A question's key is
 * `kind:placeId`, the list's own name for a row, so the map opens the same card.
 *
 * **No page.** Measured on the development catalogue (2026-11-13): 15,709 open
 * questions on about 15,300 places, read in 1.0 s. The point is the place's
 * `experiences.location`. A dispersed whole holds none (ADR-0210), so its
 * questions stand at the centre of the frame of its standing points, unread
 * ones included, the `anchorPoint` a reader's map frames it by (ADR-0205):
 * Wudang's 45 parts waiting for a curator are one marker among them.
 * `unplaced` counts a key whose place row is gone by the time the statement
 * reads it, or a whole with no point standing, and is 0 there.
 *
 * **No names** (#2501). A name on every place would roughly double what the map
 * costs on the wire (measured on the development catalogue on 2026-11-15:
 * 204,507 B gzip for 15,330 places, and about 200 kB more with names), for
 * names a curator reads only when a short list opens. The short list asks for
 * the names of the places it shows instead (`queryQueueMapNames`):
 * GET /api/experiences/review/queue/map/names?ids=
 */

import type { z } from 'zod/v4';
import type {
  QueueMapName, QueueMapPlace, ReviewQueueMap, ReviewQueueMapNames,
} from '../../api/responses/reviewQueue.js';
import { pool } from '../../db/index.js';
import { pointsShownSql } from '../../db/placePoints.js';
import { offeredLocationSql } from '../../db/readerPredicates.js';
import type { reviewQueueMapNamesQuerySchema, reviewQueueMapQuerySchema } from '../../types/index.js';
import { pairingSettled } from '../../services/sync/pairingAfterCommit.js';
import { queueSelection } from './reviewQueueController.js';
import { scopedQuestionsSql, selectedSql, type QueueSelection } from './reviewQueueKeys.js';

/**
 * Every place with an open question this curator may be asked under the
 * selection, with its point and its questions, and how many questions have no
 * point to draw.
 */
export async function queryQueueMap(
  { userId, isAdmin, selection }: { userId: number; isAdmin: boolean; selection: QueueSelection },
): Promise<ReviewQueueMap> {
  const params: unknown[] = [userId];
  const bind = (value: unknown): string => {
    params.push(value);
    return `$${params.length}`;
  };
  const scoped = scopedQuestionsSql(isAdmin, selection, bind);

  // Rounded in the statement, since the answer is about fifteen thousand points
  // and the sixth decimal is a tenth of a metre no marker can show.
  const sql = `${scoped.sql}
, selected AS (
    SELECT k.kind, k.rank, k.id, k.subs FROM scoped k
    WHERE ${selectedSql(scoped.selected)}
  )
, grouped AS (
    SELECT s.id, json_agg(json_build_object('kind', s.kind, 'subs', s.subs) ORDER BY s.rank) AS questions
    FROM selected s
    GROUP BY s.id
  )
, placed AS (
    SELECT g.id, round(ST_X(pt.at)::numeric, 5) AS lon, round(ST_Y(pt.at)::numeric, 5) AS lat, g.questions
    FROM grouped g
    JOIN experiences e ON e.id = g.id
    CROSS JOIN LATERAL (
      SELECT COALESCE(e.location, (
        SELECT ST_SetSRID(ST_MakePoint(wf.center_lng, wf.center_lat), 4326)
          FROM geometry_focus((SELECT ST_Collect(wp.location) FROM ${pointsShownSql('e.id', 'wp')}
                                WHERE ${offeredLocationSql('wp')})) wf)) AS at
    ) pt
    WHERE pt.at IS NOT NULL
  )
SELECT COALESCE((SELECT json_agg(json_build_object('placeId', p.id, 'lon', p.lon, 'lat', p.lat,
                                                   'questions', p.questions) ORDER BY p.id)
                   FROM placed p), '[]'::json) AS places,
       (SELECT count(*)::int FROM selected s
         WHERE NOT EXISTS (SELECT 1 FROM placed p WHERE p.id = s.id)) AS unplaced`;

  const { rows } = await pool.query<{ places: QueueMapPlace[] | null; unplaced: number | null }>(sql, params);
  const row = rows[0];
  return { places: row?.places ?? [], unplaced: Number(row?.unplaced ?? 0) };
}

export async function getReviewQueueMap(
  { query, caller }: { query: z.output<typeof reviewQueueMapQuerySchema>; caller: Express.User },
): Promise<ReviewQueueMap> {
  // The map draws the near pairs the list asks about, so it waits for the drain
  // an answer started, as the list's read does (#2719).
  await pairingSettled();
  return queryQueueMap({ userId: caller.id, isAdmin: caller.role === 'admin', selection: queueSelection(query) });
}

/**
 * The names of the asked places this curator has an open question about, under
 * their scope and nothing else (#2501).
 *
 * The map's own opening (`scopedQuestionsSql`), so every key carries the caller's
 * scope, with no chip: a short list names what the map drew under whatever chips,
 * and those draw a subset of the scope. The batches the caller set aside are in
 * it, since the map draws them when asked to (`aside=show`). An id outside the
 * scope, with no open question or naming no place is left out of the answer
 * rather than refused, so the answer says nothing of a place this caller may not
 * be asked about, not even that it exists.
 *
 * Every key's name is its place's `experiences.name`, the name its card carries.
 */
export async function queryQueueMapNames(
  { userId, isAdmin, ids }: { userId: number; isAdmin: boolean; ids: number[] },
): Promise<ReviewQueueMapNames> {
  const params: unknown[] = [userId];
  const bind = (value: unknown): string => {
    params.push(value);
    return `$${params.length}`;
  };
  const scoped = scopedQuestionsSql(isAdmin, { showAside: true }, bind);

  const sql = `${scoped.sql}
SELECT DISTINCT ON (k.id) k.id AS "placeId", k.name
FROM scoped k
WHERE k.id = ANY(${bind(ids)}::int[])
ORDER BY k.id`;

  const { rows } = await pool.query<QueueMapName>(sql, params);
  return { names: rows };
}

export async function getReviewQueueMapNames(
  { query, caller }: { query: z.output<typeof reviewQueueMapNamesQuerySchema>; caller: Express.User },
): Promise<ReviewQueueMapNames> {
  return queryQueueMapNames({ userId: caller.id, isAdmin: caller.role === 'admin', ids: query.ids });
}
