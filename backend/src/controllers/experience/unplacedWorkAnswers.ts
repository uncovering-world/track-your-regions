/**
 * A curator's answer to where a famous work is shown (#1751, ADR-0345). The
 * venue is named by its Wikidata item; where the catalogue holds it, the work
 * is linked there with the curator's own placement. The other answers write no
 * work: they close the question, and it is not asked again.
 */

import { LINK_PERIODS_FIELD } from '@tyr/shared/lifetime';
import type { PoolClient } from 'pg';
import type { z } from 'zod/v4';
import type { UnplacedWorkAnswered, WorkVenueCandidates } from '../../api/responses/unplacedWork.js';
import { logCurationAct } from '../../db/curationLogWriter.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { inTransaction, pool } from '../../db/index.js';
import { hereBy, linkViewOf } from '../../db/linkPeriodsWriter.js';
import { KINDS, MEMBERSHIPS, membershipOfferedSql } from '../../db/membership.js';
import { answerUnplacedWork } from '../../db/unplacedWorkWriter.js';
import { curatorUnrestrictedScopeExists } from '../../middleware/auth.js';
import { failure } from '../../middleware/errorHandler.js';
import type { unplacedWorkAnswerSchema, unplacedWorkParamsSchema, workVenueQuerySchema } from '../../types/partSchemas.js';
import { wikidataItemsNamed } from './commemorationSearch.js';
import { recordHeldAnswers } from './heldDecisions.js';
import { unplacedWorkOpenSql } from './unplacedWorkPredicates.js';
import { placeWorkByHand, type WorkToPlace } from './workWriter.js';

/** A question under its lock: the work it asks about, and the run that first asked. */
type Question = WorkToPlace & { id: number; syncLogId: number | null; sourceId: number };
interface Venue { membership_id: number; kind_id: number; place_id: number; name: string }

/**
 * The offered place the item `venue` names, and the record in a kind the work
 * is placed under: the one its source knows by that item before another of the
 * place, then the kind browsed first.
 */
async function venueOf(client: Pick<PoolClient, 'query'>, item: string): Promise<Venue | null> {
  const { rows } = await client.query<Venue>(
    `SELECT m.id AS membership_id, m.kind_id, e.id AS place_id, e.name
       FROM ${MEMBERSHIPS} m JOIN experiences e ON e.id = m.experience_id JOIN ${KINDS} k ON k.id = m.kind_id
      WHERE ${membershipOfferedSql('m')}
        AND (m.external_id = $1 OR EXISTS (
              SELECT 1 FROM place_identifiers pi
               WHERE pi.experience_id = e.id AND pi.scheme = 'wikidata' AND pi.claims_identity AND pi.value = $1))
      ORDER BY (m.external_id = $1) DESC, k.display_priority, m.id LIMIT 1`,
    [item],
  );
  return rows[0] ?? null;
}

/** The question as it stands under its lock, where the caller may answer it; null where it is closed or not theirs. */
async function lockQuestion(client: PoolClient, item: string, caller: Express.User): Promise<Question | null> {
  const mine = caller.role === 'admin' ? '$1::int IS NOT NULL' : curatorUnrestrictedScopeExists('m.source_id');
  const { rows } = await client.query<Question>(
    `SELECT m.id, m.item, m.name, m.work_type AS type, m.makers, m.image_url AS "imageUrl", m.image_credit AS "imageCredit",
            m.sitelinks_count AS sitelinks, m.sync_log_id AS "syncLogId", m.source_id AS "sourceId"
       FROM unplaced_works m
      WHERE m.item = $2 AND ${unplacedWorkOpenSql('m')} AND ${mine}
        FOR UPDATE OF m`,
    [caller.id, item],
  );
  return rows[0] ?? null;
}

/**
 * GET /api/experiences/review/unplaced-works/venues?q=
 * The places a name finds on Wikidata, and which of them the catalogue holds.
 * 502 where Wikidata does not answer.
 */
export async function searchWorkVenues({ query: { q } }: { query: z.output<typeof workVenueQuerySchema> }): Promise<WorkVenueCandidates> {
  const found = await wikidataItemsNamed(q).catch((error: unknown) => {
    console.error('Work venue search error:', error);
    throw failure('Wikidata did not answer. Try again.', 502);
  });
  const candidates = [];
  for (const { item, label, description } of found) {
    const venue = await venueOf(pool, item);
    candidates.push({ item, label, description, placeId: venue?.place_id ?? null, placeName: venue?.name ?? null });
  }
  return { candidates };
}

/** POST /api/experiences/review/unplaced-works/:item/answer */
export async function answerUnplacedWorkRoute({ params: { item }, body, caller }: {
  params: z.output<typeof unplacedWorkParamsSchema>; body: z.output<typeof unplacedWorkAnswerSchema>; caller: Express.User;
}): Promise<UnplacedWorkAnswered> {
  return inTransaction(async (client) => {
    // The place first, then its works, as every write to a place's works locks them (`db/locks.ts`).
    const venue = body.answer === 'shown_at' ? await venueOf(client, body.venue!) : null;
    if (body.answer === 'shown_at' && !venue) throw failure('The catalogue does not hold this place yet', 409);
    const held = venue && await lockExperience(client, venue.place_id);
    if (venue && !held) throw failure('This place is no longer in the catalogue', 409);
    // A merge that committed before the lock moved the record to another place: read again under it.
    if (venue) {
      const now = await venueOf(client, body.venue!);
      if (now?.place_id !== venue.place_id || now.membership_id !== venue.membership_id) {
        throw failure('This place has just changed. Choose it again.', 409);
      }
    }
    const work = await lockQuestion(client, item, caller);
    if (!work) throw failure('This work is no longer asked about', 409);

    await answerUnplacedWork(client, work.id, body.answer, caller.id);
    if (!venue || !held) return { item, answer: body.answer, placeId: null, placeName: null };
    const { workId, linkId, left, before } = await placeWorkByHand(client, held.lock, venue.membership_id, work, caller.id);
    // The source still says the work left: the curator has just answered that, so its next run does not ask it.
    // The run compares its own reading, which another source's or a curator's periods on the link may differ from.
    if (left.length > 0) {
      const read = await linkViewOf(client, linkId, work.sourceId);
      await recordHeldAnswers(client, venue.place_id, caller.id, 'refused',
        [{ row: { kind: 'treasures', ref: item, name: work.name, field: LINK_PERIODS_FIELD }, value: hereBy(read) ? left : read }], work.syncLogId);
    }
    await logCurationAct(client, {
      experienceId: venue.place_id, curatorId: caller.id, action: 'work_placed',
      membership: { id: venue.membership_id, kindId: venue.kind_id },
      details: { workId, item, name: work.name, was: before },
    });
    return { item, answer: body.answer, placeId: venue.place_id, placeName: venue.name };
  });
}
