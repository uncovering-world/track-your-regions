/**
 * The writes to `experience_time_proposals` (#2649, ADR-0217 decisions 9 and
 * 13): what OpenStreetMap's `opening_hours` proposes of a place's closures
 * and seasons, and a curator's answer to it. The table's writers are a closed
 * list the backend lint names (`TIME_PROPOSAL_WRITE_RULES`, ADR-0069): this
 * module, and the seed.
 *
 * A run's proposal pass (`services/sync/timeProposals.ts`) writes what it
 * read, and takes back what it no longer reads and nobody has answered. A
 * proposal already there is never written again, answered or not: a refused
 * fingerprint is never proposed again, and another value of the tag is
 * another fingerprint. A curator's answer is written under the place's lock,
 * with the write it decides (`placePeriodsWriter.ts`, `seasonWriter.ts`).
 */

import type { PoolClient } from 'pg';
import type { LockedExperience } from './experienceWriter.js';

/** A day as the source states it: a year, and a month and a day where it gives them. */
interface StatedDay {
  year: number;
  month: number | null;
  day: number | null;
}

/** One proposal as a run's pass read it, with its provenance (ADR-0059). */
export interface ReadProposal {
  experienceId: number;
  what: 'closure' | 'season';
  from: StatedDay | null;
  until: StatedDay | null;
  seasonFromMonth: number | null;
  seasonUntilMonth: number | null;
  /** `way/313659704`. */
  osmRef: string;
  openingHours: string;
  osmName: string | null;
  osmDescription: string | null;
  /** The instant the layer it was read from is current to. */
  layerAsOf: string;
  fingerprint: string;
}

/** Write the proposals a run read that are not there yet. Returns how many it wrote. */
export async function writeTimeProposals(
  client: Pick<PoolClient, 'query'>, proposals: readonly ReadProposal[], syncLogId: number | null,
): Promise<number> {
  if (proposals.length === 0) return 0;
  const result = await client.query(
    `INSERT INTO experience_time_proposals (
         experience_id, what, from_year, from_month, from_day, until_year, until_month, until_day,
         season_from_month, season_until_month, osm_ref, opening_hours, osm_name, osm_description,
         layer_as_of, fingerprint, sync_log_id)
     SELECT p.experience_id, p.what, p.from_year, p.from_month, p.from_day, p.until_year, p.until_month, p.until_day,
            p.season_from_month, p.season_until_month, p.osm_ref, p.opening_hours, p.osm_name, p.osm_description,
            p.layer_as_of, p.fingerprint, $2
       FROM jsonb_to_recordset($1::jsonb) AS p(
         experience_id int, what text, from_year int, from_month smallint, from_day smallint,
         until_year int, until_month smallint, until_day smallint, season_from_month smallint, season_until_month smallint,
         osm_ref text, opening_hours text, osm_name text, osm_description text, layer_as_of timestamptz, fingerprint text)
     ON CONFLICT (experience_id, what, fingerprint) DO NOTHING`,
    [JSON.stringify(proposals.map((p) => ({
      experience_id: p.experienceId, what: p.what,
      from_year: p.from?.year ?? null, from_month: p.from?.month ?? null, from_day: p.from?.day ?? null,
      until_year: p.until?.year ?? null, until_month: p.until?.month ?? null, until_day: p.until?.day ?? null,
      season_from_month: p.seasonFromMonth, season_until_month: p.seasonUntilMonth,
      osm_ref: p.osmRef, opening_hours: p.openingHours, osm_name: p.osmName, osm_description: p.osmDescription,
      layer_as_of: p.layerAsOf, fingerprint: p.fingerprint,
    }))), syncLogId],
  );
  return result.rowCount ?? 0;
}

/**
 * Take back the unanswered proposals of these places that the pass no longer
 * reads: the object's value changed, or it carries none. An answered one
 * stays, as the record of the answer. Returns how many it took back.
 */
export async function withdrawTimeProposals(
  client: Pick<PoolClient, 'query'>, placeIds: readonly number[], read: readonly Pick<ReadProposal, 'experienceId' | 'what' | 'fingerprint'>[],
): Promise<number> {
  if (placeIds.length === 0) return 0;
  const result = await client.query(
    `DELETE FROM experience_time_proposals p
      WHERE p.experience_id = ANY($1::int[]) AND p.decided_at IS NULL AND p.refused_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM jsonb_to_recordset($2::jsonb) AS r(experience_id int, what text, fingerprint text)
                         WHERE r.experience_id = p.experience_id AND r.what = p.what AND r.fingerprint = p.fingerprint)
        AND NOT EXISTS (SELECT 1 FROM place_periods c WHERE c.proposal_id = p.id)
        AND NOT EXISTS (SELECT 1 FROM place_seasons s WHERE s.proposal_id = p.id)`,
    [placeIds, JSON.stringify(read.map((r) => ({ experience_id: r.experienceId, what: r.what, fingerprint: r.fingerprint })))],
  );
  return result.rowCount ?? 0;
}

/**
 * A curator's answer to an open proposal of the locked place: decided (its
 * closure or season written by the caller in the same transaction) or
 * refused, so its fingerprint is never proposed again. False where the
 * proposal is not the place's or is no longer open.
 */
export async function answerTimeProposal(
  client: Pick<PoolClient, 'query'>, lock: LockedExperience, proposalId: number, answer: 'decided' | 'refused', curatorId: number,
): Promise<boolean> {
  const result = await client.query(
    `UPDATE experience_time_proposals
        SET decided_at = CASE WHEN $3 = 'decided' THEN clock_timestamp() END,
            decided_by = CASE WHEN $3 = 'decided' THEN $4::int END,
            refused_at = CASE WHEN $3 = 'refused' THEN clock_timestamp() END,
            refused_by = CASE WHEN $3 = 'refused' THEN $4::int END
      WHERE id = $1 AND experience_id = $2 AND decided_at IS NULL AND refused_at IS NULL`,
    [proposalId, lock.id, answer, curatorId],
  );
  return (result.rowCount ?? 0) > 0;
}
