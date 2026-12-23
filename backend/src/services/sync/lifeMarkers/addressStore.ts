/**
 * The addresses of the listed people's markers
 * (`workbench.life_marker_addresses`, `db/init/15-life-markers.sql`): written
 * by every build of the OpenStreetMap layer (`services/dumps/osm/layerMarkers.ts`).
 */

import { inTransaction } from '../../../db/index.js';
import type { MarkerAddress } from './address.js';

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
