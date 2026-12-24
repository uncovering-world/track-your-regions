/**
 * The parts a curator turned down, listed back to them (#859).
 *
 * The third of the review page's answered lists, and the last one ADR-0053 owed.
 * A refused part or work link is invisible everywhere else by design — readers
 * hid it before the refusal and the queue stopped asking about it after — so
 * without this statement a mis-click on *Turn them down* can be found only in
 * the curation log, and cannot be undone at all. It sits beside *what you have
 * kept out* and *the lost places you have answered* for the same reason both of
 * those exist: an answer with nowhere to be seen is an answer with no way back.
 *
 * Shaped like `queryAnsweredWithdrawals` next door, because it answers the same
 * question about a different mark: one row per object, two laterals that number
 * their rows before aggregating so the list can be capped without cutting the
 * count, newest answer first because whoever opens this list has just noticed a
 * mis-click and wants the row they last touched.
 *
 * **Who turned it down is read off the act.** A work's link is matched by
 * timestamp: the refusal writes `refused_at = NOW()` and its
 * `contents_refused` log row inside one transaction, and `now()` is one value
 * for a whole transaction, so `log.created_at = et.refused_at` names the act. A
 * part's record carries no mark of its own (its admission says a curator
 * refused it), so its act is the one whose `refusedRecordIds` name it: the
 * refusal logs the records it turned down whether or not the caller named
 * them, the batch answer included. The name is scoped in the select list
 * rather than in the WHERE: in the WHERE it would pick the newest act *this
 * reader may see*, and compose a sentence naming one curator over another
 * curator's words.
 */

import { actorNameSql } from '../../db/actorName.js';
import { pool } from '../../db/index.js';
import { CURATOR_SCOPED_REGIONS_CTE } from '../../middleware/auth.js';
import type { QueryResult } from 'pg';
import { lifecycleSelectSql } from '../../db/readerPredicates.js';
import { objectContextSelectSql } from './reviewQueueContext.js';
import {
  contentsMembershipToAnswerSql, contentsTakeableSql, linkMembershipSql, unplacedContentsMembershipSql,
} from './waitingCounts.js';
import {
  MEMBERSHIPS, membershipAdmittedSql, membershipToAnswerSql, partRecordSql, recordAnswererSql, recordsAnsweredUnderSql,
  rowKindJoinSql,
} from '../../db/membership.js';
import { TODAY } from '../../db/readDays.js';
import { type AnsweredQueryContext, CONTENTS_ROWS_SHOWN } from './reviewQueueContents.js';
import { someoneVisitedPointSql } from '../../db/visits.js';
import { claimedSql } from '../../db/claims.js';
import { madeJsonSql } from '../../db/workColumns.js';

/**
 * The one act that marks a part refused, for the log join above.
 *
 * An array of one, and deliberately an array: `queryAnsweredWithdrawals` reads
 * its author out of four possible verdicts through `= ANY($n::text[])`, and the
 * two statements are read side by side. A second act that refuses a part would
 * join this list rather than change the shape around it.
 */
const PART_REFUSAL_ACTIONS = ['contents_refused'];

export async function queryRefusedParts(
  {
    scopeFilter, sourceFilter, nameFilter, logScopeFilter, params, pageSize, offset,
  }: AnsweredQueryContext,
): Promise<QueryResult> {
  // Who turned the work down and what they wrote, read off the log row the
  // refusal wrote in the same transaction as the mark. The scope test stays in
  // the select list.
  const decidedBy = (mark: string) => `
    (SELECT CASE WHEN ${logScopeFilter} THEN ${actorNameSql("log.actor = 'curator'")} END
       FROM experience_curation_log log
       LEFT JOIN users u ON u.id = log.curator_id
      WHERE log.experience_id = e.id
        AND log.action = ANY($${params.length + 1}::text[])
        AND log.created_at = ${mark}
      ORDER BY log.id DESC
      LIMIT 1)`;
  // Scoped exactly as the name above is: the *act* is a log row that carries
  // the region it was made in, and a curator scoped to one region would
  // otherwise be shown what a curator of another wrote. NULL where it is out of
  // reach, which the card already renders as no note at all.
  const noteOf = (mark: string) => `
    (SELECT CASE WHEN ${logScopeFilter} THEN log.details->>'note' END
       FROM experience_curation_log log
      WHERE log.experience_id = e.id
        AND log.action = ANY($${params.length + 1}::text[])
        AND log.created_at = ${mark}
      ORDER BY log.id DESC
      LIMIT 1)`;

  return pool.query(`${CURATOR_SCOPED_REGIONS_CTE},
    -- The objects that hold a turned-down part at all, named before anything else
    -- runs. Two laterals in the FROM clause are evaluated for every row that
    -- reaches them, so without this the statement aggregates nothing 2749 times on
    -- every read of the review page, whether or not a curator opens the list —
    -- measured at ~100 ms against the 19 ms of the one-lateral list beside it, on a
    -- catalogue holding no refused part at all. Restating the laterals as EXISTS in
    -- the WHERE does not help, and was measured making it worse: a CROSS JOIN
    -- LATERAL has already run by the time a WHERE term is applied. MATERIALIZED is
    -- what keeps the planner from folding this back into that shape.
    --
    -- The works' branch is an index-only probe of the partial index migration 052
    -- adds, and the parts' reads the component records a curator refused.
    refused_part_holders AS MATERIALIZED (
      SELECT ${recordAnswererSql('rr')} AS id
        FROM ${MEMBERSHIPS} rr
       WHERE ${partRecordSql('rr')} AND NOT ${membershipAdmittedSql('rr')}
       UNION
      SELECT et.experience_id
        FROM experience_treasures et
       WHERE et.refused_at IS NOT NULL
    )
    SELECT e.id, mk.external_id, e.name, mk.kind_id, kd.name AS kind_name, mk.type AS kind_type,
           ${lifecycleSelectSql()}, ${objectContextSelectSql()},
           'contents-refused' AS kind,
           -- Whether the take-back will be accepted at all, decided by the
           -- writer's own fragment rather than by a second spelling of it: a card
           -- offering a button that 409s is a dead end with nothing on it to act
           -- on. The two columns beside it choose the sentence, never the verdict.
           (${contentsTakeableSql('e')}) AS takeable,
           answerable_m.admission AS object_admission,
           answerable_m.curation_state AS object_curation_state,
           points.total AS refused_points_total,
           points.items AS refused_points,
           works.total AS refused_works_total,
           works.items AS refused_works,
           NULL::jsonb AS proposed
    FROM refused_part_holders h
    JOIN experiences e ON e.id = h.id
    ${rowKindJoinSql('e', 'mk', 'kd', TODAY)}
    -- The membership the take-back answers through, joined the way the writer
    -- reads it so the two ask about the same row (#1264): the one the contents
    -- belong to, else the waiting one.
    LEFT JOIN ${MEMBERSHIPS} answerable_m
      ON answerable_m.id = COALESCE(${contentsMembershipToAnswerSql('e.id', 'NULL::int', 'refused')},
                                    ${membershipToAnswerSql('e.id', 'waiting')})
    CROSS JOIN LATERAL (
      SELECT COUNT(*)::int AS total, MAX(refused_at) AS newest,
             COALESCE(jsonb_agg(jsonb_build_object(
               'id', id,
               'placeId', place_id,
               'name', name,
               'externalRef', external_ref,
               'latitude', lat,
               'longitude', lon,
               'curatedFields', curated_fields,
               'refusedAt', refused_at,
               'refusedBy', refused_by,
               'note', note,
               -- Whether the list still gives it. A part can be turned down
               -- and withdrawn afterwards, and taking it back then restores the
               -- question without restoring the offer -- the card says so rather
               -- than letting the row read as one the next run will propose.
               'missingSince', missing_since,
               -- Whether anyone had been there. A visit survives a refusal
               -- (ADR-0022) and it is the weight of the decision being taken back.
               'visited', visited,
               -- The membership the row is asked through (#1290), which its
               -- take-back answers through.
               'membershipId', membership_id
             ) ORDER BY refused_at DESC NULLS LAST, id)
               FILTER (WHERE rn <= ${CONTENTS_ROWS_SHOWN}), '[]'::jsonb) AS items
      FROM (
        SELECT rec.id, part.id AS place_id, part.name, rec.external_id AS external_ref, part.curated_fields,
               log.created_at AS refused_at, rec.missing_since,
               ${unplacedContentsMembershipSql('e.id')} AS membership_id,
               ST_Y(part.pin) AS lat, ST_X(part.pin) AS lon,
               CASE WHEN ${logScopeFilter} THEN log.name END AS refused_by,
               CASE WHEN ${logScopeFilter} THEN log.details->>'note' END AS note,
               ${someoneVisitedPointSql('rec')} AS visited,
               row_number() OVER (ORDER BY log.created_at DESC NULLS LAST, rec.id) AS rn
        -- A turned-down part whether or not the list still gives it: the
        -- withdrawn card asks only of a part a reader was shown, so a refused
        -- part the list then drops raises no card of its own, and a listed
        -- term here would leave it on no screen at all. Its row says the list
        -- dropped it instead.
        FROM ${recordsAnsweredUnderSql('e.id', 'rec')}
        JOIN experiences part ON part.id = rec.experience_id
        -- The act that refused the record, which names it.
        LEFT JOIN LATERAL (
          SELECT act.created_at, act.details, act.region_id, ${actorNameSql("act.actor = 'curator'")} AS name
            FROM experience_curation_log act
            LEFT JOIN users u ON u.id = act.curator_id
           WHERE act.experience_id = e.id
             AND act.action = ANY($${params.length + 1}::text[])
             AND act.details->'refusedRecordIds' @> to_jsonb(rec.id)
           ORDER BY act.created_at DESC, act.id DESC
           LIMIT 1) log ON TRUE
        WHERE ${partRecordSql('rec')} AND NOT ${membershipAdmittedSql('rec')}
      ) el
    ) points
    CROSS JOIN LATERAL (
      SELECT COUNT(*)::int AS total, MAX(refused_at) AS newest,
             COALESCE(jsonb_agg(jsonb_build_object(
               -- The treasure's id, not the link's: it is what a curator sees a
               -- work named by everywhere else, and what the take-back takes.
               'id', id,
               'name', name,
               'artists', artists,
               'attributedArtists', attributed_artists,
               'artistsCurated', artists_curated,
               'made', made,
               'curatedFields', curated_fields,
               'externalId', external_id,
               -- The article the run chose, in its own edition (#2717); none is no link.
               'wikipediaUrl', wikipedia_url,
               'refusedAt', refused_at,
               'refusedBy', refused_by,
               'note', note,
               -- The link's own withdrawal, for the reason the parts carry it.
               'missingSince', missing_since,
               'membershipId', membership_id
             ) ORDER BY refused_at DESC NULLS LAST, sitelinks_count DESC NULLS LAST, id)
               FILTER (WHERE rn <= ${CONTENTS_ROWS_SHOWN}), '[]'::jsonb) AS items
      FROM (
        -- What the card renders and nothing more. The contents card selects the
        -- picture, its credit, the type and the venue count because its rows open
        -- the work-correction dialog; this list offers one answer -- ask again --
        -- and a correction belongs on the contents card the work returns to. The
        -- venue count in particular is a correlated COUNT(*) per link, paid for
        -- every row including the ones the cap then discards.
        SELECT t.id, t.name, t.artists, t.attributed_artists, ${claimedSql('t', 'artists')} AS artists_curated,
               ${madeJsonSql('t')} AS made, t.sitelinks_count, t.external_id, t.wikipedia_url, t.curated_fields,
               et.refused_at, et.missing_since, ${linkMembershipSql('et')} AS membership_id,
               ${decidedBy('et.refused_at')} AS refused_by,
               ${noteOf('et.refused_at')} AS note,
               row_number() OVER (
                 ORDER BY et.refused_at DESC NULLS LAST, t.sitelinks_count DESC NULLS LAST, t.id) AS rn
        FROM experience_treasures et
        JOIN treasures t ON t.id = et.treasure_id
        WHERE et.experience_id = e.id
          AND et.refused_at IS NOT NULL
      ) t
    ) works
    WHERE (points.total > 0 OR works.total > 0)
      AND ${scopeFilter} ${sourceFilter} ${nameFilter}
    -- Newest of either kind, so an object whose works were turned down last week
    -- and whose part was turned down a minute ago is where the eye goes first.
    ORDER BY GREATEST(
      COALESCE(points.newest, works.newest), COALESCE(works.newest, points.newest)
    ) DESC NULLS LAST, e.id
    LIMIT $${params.length + 2} OFFSET $${params.length + 3}
  `, [...params, PART_REFUSAL_ACTIONS, pageSize, offset]);
}
