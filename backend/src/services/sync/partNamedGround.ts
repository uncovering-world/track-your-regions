/**
 * A part of a serial site holding a kind of its own stands on the object that
 * names it by two ids (ADR-0242, #2652).
 *
 * Where an OpenStreetMap area carries both the part's component reference and
 * its own Wikidata item (`part_named_outline()`), the two agreeing are the
 * part, wherever any one source puts it: the list's line, or the coordinate
 * the item states. A run writing the part's place writes its coordinate there:
 * its own view where that lies on the object, a church Places of worship
 * places on its walls, and else a point on the object
 * (`part_named_point()`). Panagia Chalkeon in Thessaloniki stood at the list's
 * point 1.5 km off while its Places of worship record and way 50445383 agreed
 * on the church; Suyab's item states the list's point, 5 km from the ruins its
 * object outlines.
 *
 * The run's record keeps the run's own view (`reported_location`); only the
 * place's field is written this way, and it passes the gate as `named-object`
 * (`changeSet.ts`), since a curator asked about a move onto two ids agreeing
 * could only confirm it. A curator's claim on the coordinate still keeps it,
 * as every write of the field does. A part with no such object, or a place
 * that is no part, is written as before.
 */

import type { PoolClient } from 'pg';
import { LOCATION_UNCHANGED_METERS } from '@tyr/shared/moves';

/** The coordinate a run writes a place at, as `ExperienceUpsertParams` carries it. */
interface Coordinate {
  lon: number;
  lat: number;
  /** A serial site's anchor (ADR-0095), never a part's. */
  locationIsAnchor?: boolean;
}

/**
 * The run's record with its coordinate on the object that names the place by
 * two ids, and whether there is one; the record as it is where there is none.
 * `placeId` is the place the run's lock found; a place the run is creating is
 * no part yet.
 */
export async function onItsNamedObject<T extends Coordinate>(
  query: Pick<PoolClient, 'query'>,
  placeId: number | null,
  written: T,
): Promise<{ written: T; onNamedObject: boolean }> {
  if (placeId === null || written.locationIsAnchor) return { written, onNamedObject: false };
  const result = await query.query<{ lon: number; lat: number }>(
    `SELECT ST_X(at) AS lon, ST_Y(at) AS lat
       FROM (SELECT CASE WHEN ST_DWithin(named.outline::geography, named.incoming::geography, $4)
                         THEN named.incoming ELSE part_named_point($1) END AS at
               FROM (SELECT part_named_outline($1) AS outline,
                            ST_SetSRID(ST_MakePoint($2::float8, $3::float8), 4326) AS incoming) named
              WHERE named.outline IS NOT NULL) ground`,
    [placeId, written.lon, written.lat, LOCATION_UNCHANGED_METERS],
  );
  const at = result.rows[0];
  if (!at) return { written, onNamedObject: false };
  return { written: { ...written, lon: Number(at.lon), lat: Number(at.lat) }, onNamedObject: true };
}
