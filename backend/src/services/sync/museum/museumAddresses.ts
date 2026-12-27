/**
 * The address a run of Art Museums writes on a museum's record (#1193,
 * ADR-0312): what the local copy of Wikidata says of its item, an address,
 * none, or nothing where the copy does not hold the item. No curator is asked,
 * and a curator's own address comes before it.
 */

import { pool } from '../../../db/index.js';
import { ART_MUSEUMS_SOURCE_ID } from '../passes.js';
import {
  addressTally, fromWikidata, heldAddresses, noneAtSites, placesHeld, renewWikidataAddresses, type RecordToRenew, type Said,
} from '../recordAddresses.js';
import type { PlacedItem } from '../subset/addresses.js';
import type { AddressTally } from '../types.js';

/** What Wikidata says of the addresses of the run's `museums`, and what that changes on their records. */
export async function addressesOfMuseums(museums: readonly PlacedItem[], readAt: string): Promise<{ said: Said; tally: AddressTally }> {
  const held = await heldAddresses(ART_MUSEUMS_SOURCE_ID);
  const said = noneAtSites(await fromWikidata(museums, readAt), await placesHeld(ART_MUSEUMS_SOURCE_ID, museums.map(({ item }) => item)));
  return { said, tally: addressTally(said, item => held.get(item)?.wikidata) };
}

/**
 * Writes what Wikidata says now on every record of Art Museums that holds an
 * address of its and is no museum of this run: a museum that left the kind.
 * The houses' run leaves these to this one (`renewOtherAddresses`,
 * `lifeHomes/houseAddresses.ts`).
 */
export async function renewLeftMuseums(ofThisRun: readonly string[], readAt: string): Promise<void> {
  const { rows } = await pool.query<RecordToRenew>(
    `SELECT r.source_id AS "sourceId", r.external_id AS item, ST_X(r.reported_location) AS lon, ST_Y(r.reported_location) AS lat
       FROM record_addresses a JOIN source_records r ON r.id = a.record_id
      WHERE a.origin = 'wikidata' AND r.source_id = $1 AND r.kind_id IS NOT NULL AND r.reported_location IS NOT NULL
        AND r.external_id <> ALL ($2)
      ORDER BY r.id`,
    [ART_MUSEUMS_SOURCE_ID, ofThisRun],
  );
  await renewWikidataAddresses(ART_MUSEUMS_SOURCE_ID, rows, readAt);
}
