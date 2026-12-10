/**
 * The questions placement leaves to a curator about a place's country
 * (#2135, the reference model's `placement_asks`): a source names countries
 * the place's own ground is not in (Tel Dan, in GADM's Lebanon, named Israel;
 * the Maiden Tower, in GADM's Caspian Sea, named Azerbaijan). Which places
 * are asked is the database's set-based read (`place_country_asks()`,
 * `db/init/13-countries.sql`); this module keeps the table in step with it
 * after each placement, and closes a place's questions when a curator answers.
 * The table's writers are a closed list the backend lint names
 * (`PLACEMENT_ASK_WRITE_RULES`, ADR-0069): this module alone.
 */

import type { PoolClient } from 'pg';
import type { LockedExperience } from '../../db/experienceWriter.js';

/**
 * Raise, change and clear the country questions of `places` (an SQL
 * expression of an `int[]`, or `NULL` for every place) in one world view ($1),
 * from where the placement just written put them. A question whose reason and
 * countries hold keeps when it was raised, so the queue's order does not move
 * on every rebuild. Answers how many rows it wrote or removed.
 */
export async function askPlaceCountries(
  client: PoolClient, places: string, params: readonly unknown[],
): Promise<number> {
  const written = await client.query<{ written: number }>(
    `WITH found AS MATERIALIZED (
       SELECT a.experience_id, a.reason, a.countries FROM place_country_asks(${places}, $1) a),
     gone AS (
       DELETE FROM placement_asks q
        WHERE q.world_view_id = $1 AND q.ask = 'country'
          AND (${places} IS NULL OR q.experience_id = ANY(${places}))
          AND NOT EXISTS (SELECT 1 FROM found f WHERE f.experience_id = q.experience_id)
        RETURNING 1),
     raised AS (
       INSERT INTO placement_asks AS q (experience_id, world_view_id, ask, reason, countries)
       SELECT f.experience_id, $1, 'country', f.reason, f.countries FROM found f
       ON CONFLICT (experience_id, world_view_id, ask) DO UPDATE
          SET reason = EXCLUDED.reason, countries = EXCLUDED.countries,
              raised_at = CASE WHEN q.reason = EXCLUDED.reason AND q.countries = EXCLUDED.countries THEN q.raised_at ELSE now() END
        WHERE (q.reason, q.countries) IS DISTINCT FROM (EXCLUDED.reason, EXCLUDED.countries)
       RETURNING 1)
     SELECT (SELECT count(*) FROM gone)::int + (SELECT count(*) FROM raised)::int AS written`,
    [...params],
  );
  return written.rows[0]?.written ?? 0;
}

/** Close the locked place's country questions in every world view, as a curator's answer does. */
export async function closePlaceCountryAsks(client: PoolClient, place: LockedExperience): Promise<void> {
  await client.query(`DELETE FROM placement_asks WHERE experience_id = $1 AND ask = 'country'`, [place.id]);
}
