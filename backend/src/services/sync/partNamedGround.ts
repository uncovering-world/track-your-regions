/**
 * A part of a serial site holding a kind of its own stands on the object its
 * own outline was read from (ADR-0242 decision 3, ADR-0244, #2652).
 *
 * The OpenStreetMap layer gives a part an outline of its own by an order of
 * trust (`partOutlines.ts`). Where the part's point lies off it, the object is
 * the part, wherever one source puts it, as `part_stands_at()` decides for
 * every writer of the part's coordinate: on an object carrying both the
 * part's component reference and its own Wikidata item, at any distance; on
 * one named by one id, within 500 m of a point a source gives it. A run
 * writing the part's place writes its coordinate there: the coordinate it
 * would write where that lies on the object; else the run's own view where
 * that does, a church Places of worship places on its walls; else a point on
 * the object. Panagia Chalkeon in Thessaloniki stood at the list's point
 * 1.5 km off while its Places of worship record and way 50445383 agreed on
 * the church; Suyab's item states a point 5 km from the ruins its
 * object outlines. An object one id names lying farther off leaves the
 * coordinate as the run writes it, for a person to look at
 * (`part-outline-held`).
 *
 * The run's record keeps the run's own view (`reported_location`); only the
 * place's field is written this way, and it passes the gate as `named-object`
 * (`changeSet.ts`), since a curator asked about a move onto the part's own
 * object could only confirm it. A curator's claim on the coordinate still
 * keeps it, as every write of the field does. A part with no outline of its
 * own, or a place that is no part, is written as before.
 */

import type { PoolClient } from 'pg';

/** The coordinate a run writes a place at, as `ExperienceUpsertParams` carries it. */
interface Coordinate {
  /** Both null on a record that reports no coordinate (#3068). */
  lon: number | null;
  lat: number | null;
  /** A serial site's anchor (ADR-0095), never a part's. */
  locationIsAnchor?: boolean;
}

/**
 * The run's record with its coordinate on the object its own outline was read
 * from, and whether it stands there; the record as it is where it does not.
 * `written` is the record the run would write, `seen` the run's own view
 * before another source's coordinate was kept over it (`sourceView.ts`).
 * `placeId` is the place the run's lock found; a place the run is creating is
 * no part yet.
 */
export async function onItsNamedObject<T extends Coordinate>(
  query: Pick<PoolClient, 'query'>,
  placeId: number | null,
  written: T,
  seen: Coordinate,
): Promise<{ written: T; onNamedObject: boolean }> {
  // A record that reports no coordinate has none to stand anywhere (#3068).
  if (placeId === null || written.locationIsAnchor || written.lon === null || seen.lon === null) {
    return { written, onNamedObject: false };
  }
  const result = await query.query<{ lon: number; lat: number }>(
    `SELECT ST_X(stood.point) AS lon, ST_Y(stood.point) AS lat
       FROM part_stands_at($1, ST_SetSRID(ST_MakePoint($2::float8, $3::float8), 4326),
                           ST_SetSRID(ST_MakePoint($4::float8, $5::float8), 4326)) stood
      WHERE stood.stands`,
    [placeId, written.lon, written.lat, seen.lon, seen.lat],
  );
  const at = result.rows[0];
  if (!at) return { written, onNamedObject: false };
  return { written: { ...written, lon: Number(at.lon), lat: Number(at.lat) }, onNamedObject: true };
}
