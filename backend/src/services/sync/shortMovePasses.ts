import type { PoolClient } from 'pg';
import { distanceMeters, LOCATION_UNCHANGED_METERS, SHORT_MOVE_METERS } from '@tyr/shared/moves';
import { shortMovePassesSql } from '../../db/shortMove.js';
import type { ExperienceUpsertParams } from './experienceUpsert.js';

/**
 * Whether the run's coordinate is a short move of the held place's
 * (`shortMovePassesSql`, ADR-0140), asked only where the answer can matter: a
 * held place whose own coordinate moved by at least ten metres and less than
 * `SHORT_MOVE_METERS`. An anchor is written past the gate anyway (ADR-0095). A
 * place that holds no coordinate has none to move (#2766), and its missing one
 * is not measured as 0°, 0°.
 */
export async function shortMovePasses(
  query: Pick<PoolClient, 'query'>,
  placeId: number,
  stored: { lon: unknown; lat: unknown },
  written: Pick<ExperienceUpsertParams, 'lon' | 'lat' | 'locationIsAnchor'>,
  held: boolean,
): Promise<boolean> {
  if (!held || written.locationIsAnchor || stored.lon == null || stored.lat == null
    || written.lon === null || written.lat === null) return false;
  const moved = distanceMeters(Number(stored.lon), Number(stored.lat), written.lon, written.lat);
  if (moved < LOCATION_UNCHANGED_METERS || moved >= SHORT_MOVE_METERS) return false;
  const point = (lon: string, lat: string) => `ST_SetSRID(ST_MakePoint(${lon}::float8, ${lat}::float8), 4326)`;
  const result = await query.query<{ passes: boolean }>(
    `SELECT ${shortMovePassesSql('$1::int', point('$2', '$3'), point('$4', '$5'))} AS passes`,
    [placeId, Number(stored.lon), Number(stored.lat), written.lon, written.lat],
  );
  return Boolean(result.rows[0]?.passes);
}
