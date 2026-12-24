/**
 * The writes to a place's seasons (#2649, ADR-0217 decision 9): the months of
 * every year in which it, or a named part of it (#3378, ADR-0321), can be
 * visited: the palace on Peacock Island opens from April to October. The
 * table's writers are a closed list the backend lint names
 * (`SEASON_WRITE_RULES`, ADR-0069): this module, and the seed.
 *
 * A season is written only on a curator's word (decision 13): their yes to a
 * proposal, whose provenance it keeps (`proposal_id`), and their entry,
 * correction or removal in the curate dialog. Every write is made under the
 * place's lock and requires its `LockedExperience`, and stamps who decided it
 * and when.
 */

import type { PoolClient } from 'pg';
import { isSeason } from '@tyr/shared/lifetime';
import type { LockedExperience } from './experienceWriter.js';

/** A season as a curator confirms or corrects it: Verla opens from May to September. */
export interface Season {
  /** The part of the place it holds for, in a curator's words, or null for the whole place. */
  part: string | null;
  fromMonth: number;
  untilMonth: number;
  /** The months move from year to year, and the mark reads "usually". */
  shifts: boolean;
}

function checked(season: Season): Season {
  if (!isSeason(season.fromMonth, season.untilMonth)) {
    throw new RangeError(`seasonWriter: not a season: ${JSON.stringify(season)}`);
  }
  return season;
}

/** Write a season a curator confirmed from a proposal, or entered by hand (`proposalId` null). Returns its id. */
export async function writeSeason(
  client: Pick<PoolClient, 'query'>, lock: LockedExperience, season: Season, proposalId: number | null, decidedBy: number,
): Promise<number> {
  const { part, fromMonth, untilMonth, shifts } = checked(season);
  const { rows: [row] } = await client.query<{ id: number }>(
    `INSERT INTO place_seasons (experience_id, from_month, until_month, shifts, proposal_id, decided_by, decided_at, part)
     VALUES ($1, $2, $3, $4, $5, $6, clock_timestamp(), $7) RETURNING id`,
    [lock.id, fromMonth, untilMonth, shifts, proposalId, decidedBy, part],
  );
  return row.id;
}

/** A curator's correction of one of the locked place's seasons. False where the place holds no such season. */
export async function correctSeason(
  client: Pick<PoolClient, 'query'>, lock: LockedExperience, seasonId: number, season: Season, decidedBy: number,
): Promise<boolean> {
  const { part, fromMonth, untilMonth, shifts } = checked(season);
  const result = await client.query(
    `UPDATE place_seasons
        SET from_month = $3, until_month = $4, shifts = $5, decided_by = $6, decided_at = clock_timestamp(),
            updated_at = clock_timestamp(), part = $7
      WHERE id = $1 AND experience_id = $2`,
    [seasonId, lock.id, fromMonth, untilMonth, shifts, decidedBy, part],
  );
  return (result.rowCount ?? 0) > 0;
}

/** A curator's removal of one of the locked place's seasons. False where the place holds no such season. */
export async function removeSeason(
  client: Pick<PoolClient, 'query'>, lock: LockedExperience, seasonId: number,
): Promise<boolean> {
  const result = await client.query('DELETE FROM place_seasons WHERE id = $1 AND experience_id = $2', [seasonId, lock.id]);
  return (result.rowCount ?? 0) > 0;
}
