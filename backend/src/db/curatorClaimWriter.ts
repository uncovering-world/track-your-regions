/**
 * The writes to `curator_claims` (#2135, ADR-0251 decision 6): a curator's
 * statement of the countries a place on a border is in, and of the leaf it
 * stands in where a chosen country has several near its pin. The reference
 * model holds it as claims of a record of the Curators source; here it is a
 * table of its own until records and claims exist, and never a column of the
 * place (`db/init/13-countries.sql`). Placement reads it ahead of the sources'
 * countries. The table's writers are a closed list the backend lint names
 * (`CURATOR_CLAIM_WRITE_RULES`, ADR-0069): this module alone, under the
 * place's lock.
 */

import type { PoolClient } from 'pg';
import type { CountryReasonCode } from '@tyr/shared/curationLog';
import type { LockedExperience } from './experienceWriter.js';

/** What a curator states: the countries, the leaves chosen among a country's several, why, and the act that says so. */
export interface CountryStatement {
  countryIds: readonly number[];
  regionIds: readonly number[];
  reasonCode: CountryReasonCode;
  curatorId: number;
  curationLogId: number;
}

/** Write the curator's statement of the locked place's countries, in place of any it held. */
export async function stateCountries(client: PoolClient, place: LockedExperience, said: CountryStatement): Promise<void> {
  await withdrawCountries(client, place);
  await client.query(
    `INSERT INTO curator_claims (experience_id, field, value_country_id, value_region_id, reason_code, curator_id, curation_log_id)
     SELECT $1::int, 'country', c, NULL::int, $4::varchar, $5::int, $6::int FROM unnest($2::smallint[]) AS c
     UNION ALL
     SELECT $1::int, 'placed_in', NULL::smallint, r, $4::varchar, $5::int, $6::int FROM unnest($3::int[]) AS r`,
    [place.id, said.countryIds, said.regionIds, said.reasonCode, said.curatorId, said.curationLogId],
  );
}

/** Take the curator's statement of the locked place's countries back. Answers how many rows went. */
export async function withdrawCountries(client: PoolClient, place: LockedExperience): Promise<number> {
  const gone = await client.query('DELETE FROM curator_claims WHERE experience_id = $1', [place.id]);
  return gone.rowCount ?? 0;
}
