/**
 * The addresses of the listed people's markers
 * (`workbench.life_marker_addresses`, `db/init/15-life-markers.sql`): written
 * by every build of the OpenStreetMap layer (`services/dumps/osm/layerMarkers.ts`),
 * read by the run of Famous people's places, which gives each to its place (ADR-0312).
 */

import { inTransaction, pool } from '../../../db/index.js';
import { countriesOfPoints } from '../../../db/countriesOfPoints.js';
import type { AddressSaid } from '../../../db/recordAddressWriter.js';
import type { MarkerAddress } from './address.js';
import { addressLine } from './addressLine.js';
import type { LifeMarker } from './candidates.js';

/** Replace every address held with `addresses`, each by its marker's object, as the build `buildId` read them: all of them or none. */
export async function replaceMarkerAddresses(addresses: ReadonlyMap<string, MarkerAddress>, buildId: number): Promise<void> {
  await inTransaction(async (client) => {
    await client.query('DELETE FROM workbench.life_marker_addresses');
    await client.query(
      `INSERT INTO workbench.life_marker_addresses (marker, street, street_en, house_number, house_name, house_name_en, read_from, build_id)
       SELECT a.marker, a.street, a."streetEn", a."houseNumber", a."houseName", a."houseNameEn", a."readFrom", $2
         FROM jsonb_to_recordset($1::jsonb)
           AS a(marker text, street text, "streetEn" text, "houseNumber" text, "houseName" text, "houseNameEn" text, "readFrom" text)`,
      [JSON.stringify([...addresses].map(([marker, address]) => ({ marker, ...address }))), buildId],
    );
  });
}

/**
 * The address the map gives each of `markers`, as one line in the order of the
 * country the marker stands in; null where the map gives none, and no entry for
 * a marker no build has looked at yet.
 */
export async function addressesOf(markers: readonly Pick<LifeMarker, 'ref' | 'lon' | 'lat'>[]): Promise<Map<string, AddressSaid | null>> {
  const { rows } = await pool.query<MarkerAddress & { marker: string; readAt: string }>(
    `SELECT a.marker, a.street, a.street_en AS "streetEn", a.house_number AS "houseNumber", a.house_name AS "houseName",
            a.house_name_en AS "houseNameEn", a.read_from AS "readFrom",
            to_char(b.replicated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS "readAt"
       FROM workbench.life_marker_addresses a JOIN workbench.osm_layer_builds b ON b.build_id = a.build_id
      WHERE a.marker = ANY ($1)`,
    [markers.map(({ ref }) => ref)],
  );
  const countries = await countriesOfPoints(markers);
  const at = new Map(markers.map(({ ref }, n) => [ref, countries[n]]));
  return new Map(rows.map(({ marker, readAt, ...address }) => {
    const line = addressLine(address, at.get(marker) ?? null);
    return [marker, line === null || address.readFrom === null ? null : { ...line, readFrom: address.readFrom, readAt }];
  }));
}
