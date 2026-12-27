/**
 * What a part of a World Heritage site holds by a number that is not believed,
 * or by one on an item refused for it, taken back (#1944, ADR-0298, ADR-0301).
 * Trewavas held the item of the Wendron Mining District, because Wikidata gives
 * that item Trewavas' number, and showed its picture and subtitle.
 *
 * Only what the number gave goes: the item, where the part's record holds
 * exactly the one that states the number, then the picture with its credit,
 * the subtitle and the article that item gave the part, and the record's
 * reported and accepted readings of it (ADR-0287). All in one transaction,
 * since a part whose item went and whose picture stayed would hold a picture
 * no later run knows the origin of.
 *
 * What stays:
 * - a record whose item is claimed, by a curator's choice or by an answer of
 *   the catalogue recorded as one, with everything the part shows;
 * - a field a curator claimed on the part;
 * - what a kind brought to a part that holds one, which the part goes on showing
 *   by the order of its sources, and the kind's record itself: Archaeology's
 *   record of Su Crucifissu Mannu, which joined Roccia dell'Elefante by the
 *   wrong item, is given a place of its own by the step that follows the run
 *   (`heldItemStep.ts`, ADR-0301);
 * - everything the part shows, where another of its records in another site
 *   still holds an item or a curator's choice, whose content it is.
 *
 * Behind the gate as every rewrite of a part is (ADR-0037, ADR-0089): under a
 * source that holds its changes, a part a reader sees keeps the item and what
 * it shows until a curator publishes the change, and the run after that takes
 * the item off. A second run finds nothing to take back and writes nothing.
 */

import type { PoolClient } from 'pg';
import { pool, rollbackQuietly } from '../../db/index.js';
import { claimedSql } from '../../db/claims.js';
import { lockExperience } from '../../db/experienceWriter.js';
import {
  COMPONENT_SOURCE_ID, MEMBERSHIPS, componentRecordSql, membershipVisibleSql, partRecordSql, placeHoldsKindSql,
} from '../../db/membership.js';
import {
  lockPartRows, writeItemReadings, writePartPlaceFields, type ItemReading, type PartField, type PartPlaceWrite,
} from '../../db/partFieldsWriter.js';
import { clearLineItems, lineOfRecordSql, type ComponentItem } from './componentLineWriter.js';
import { filedAs, openVerdict, writes } from './gate.js';
import { proposeHeldParts } from './heldProposalPointer.js';
import type { ContentItemChange } from './types.js';

/** What the release changed or held on the site's parts, and the parts whose item it took off. */
export interface ItemsReleased {
  changed: ContentItemChange[];
  parts: number[];
}

/** A part's record that holds the item its number gave it, with what the part shows of that item. */
interface HeldByNumber {
  record_id: number;
  part_id: number;
  name: string | null;
  external_ref: string;
  gated_visible: boolean;
  /** What the part shows of the item and no claim, kind or other record stands behind; null where it shows none. */
  image: string | null;
  credit: unknown;
  subtitle: string | null;
  article: string | null;
  website: string | null;
}

/** The reading of a record that holds no item. */
const NO_READING: ItemReading = {
  image_url: null, 'metadata.imageCredit': null, subtitle: null, 'metadata.wikipediaUrl': null, 'metadata.website': null,
};

/**
 * The value `shown` of the part, where the item is what gave it: no claim on
 * `claim`, and no other record of the part with an item or a choice of its own.
 * Null on a part in a kind: it shows what the database derives from its
 * records' accepted readings (`shown_reading()`, ADR-0287), so it lets go of
 * the item's values as soon as the record's readings of the item are gone.
 */
function givenByItemSql(shown: string, claim: string): string {
  return `CASE WHEN NOT ${claimedSql('part', claim)}
                AND NOT EXISTS (SELECT 1 FROM ${MEMBERSHIPS} other
                                 WHERE other.experience_id = part.id AND other.id <> rec.id AND ${componentRecordSql('other')}
                                   AND (other.wikidata_items[1] IS NOT NULL OR ${claimedSql('other', 'wikidata_items')}))
                AND NOT ${placeHoldsKindSql('part.id')}
               THEN ${shown} END`;
}

const HELD_BY_NUMBER = `
  SELECT held.*, CASE WHEN held.image IS NOT NULL THEN held.shown_credit END AS credit
    FROM (SELECT rec.id AS record_id, part.id AS part_id, rec.reported_name AS name, rec.external_id AS external_ref,
                 ((SELECT requires_curation FROM experience_sources WHERE id = $5) AND ${membershipVisibleSql('rec')}) AS gated_visible,
                 ${givenByItemSql("NULLIF(part.image_url, '')", 'image_url')} AS image,
                 CASE WHEN jsonb_typeof(part.metadata -> 'imageCredit') = 'object' THEN part.metadata -> 'imageCredit' END AS shown_credit,
                 ${givenByItemSql("NULLIF(part.subtitle, '')", 'subtitle')} AS subtitle,
                 ${givenByItemSql("NULLIF(part.metadata ->> 'wikipediaUrl', '')", 'metadata.wikipediaUrl')} AS article,
                 ${givenByItemSql("NULLIF(part.metadata ->> 'website', '')", 'metadata.website')} AS website
            FROM unnest($2::text[], $3::int[], $4::text[]) AS n(ref, ordinal, item)
            JOIN ${MEMBERSHIPS} rec ON ${lineOfRecordSql('rec', 'n')}
            JOIN experiences part ON part.id = rec.experience_id
           WHERE rec.whole_id = $1 AND rec.source_id = ${COMPONENT_SOURCE_ID} AND ${partRecordSql('rec')}
             AND rec.missing_since IS NULL AND NOT ${claimedSql('rec', 'wikidata_items')}
             AND rec.wikidata_items = ARRAY[n.item]) held
   ORDER BY held.record_id`;

async function heldByNumber(
  client: Pick<PoolClient, 'query'>, siteId: number, numbers: readonly ComponentItem[], sourceId: number,
): Promise<HeldByNumber[]> {
  const { rows } = await client.query<HeldByNumber>(HELD_BY_NUMBER, [
    siteId, numbers.map(one => one.ref), numbers.map(one => one.ordinal ?? null), numbers.map(one => one.item), sourceId,
  ]);
  return rows;
}

/** What the part shows of the item, by its fields: the picture with its credit, the subtitle, the article, the website. */
function shownOf(row: HeldByNumber): Array<[PartField, unknown]> {
  const shown: Array<[PartField, unknown]> = [
    ['image_url', row.image], ['metadata.imageCredit', row.credit], ['subtitle', row.subtitle], ['metadata.wikipediaUrl', row.article],
    ['metadata.website', row.website],
  ];
  return shown.filter(([, value]) => value !== null);
}

/**
 * Take back what the numbers `numbers` gave the parts of the site `siteId`:
 * the module note says what goes and what stays. `item` is the one that states
 * the line's number, and a record that holds another is left alone.
 */
export async function releaseNumberItems(
  siteId: number, numbers: readonly ComponentItem[], run: { sourceId: number; syncLogId: number | null },
): Promise<ItemsReleased> {
  // Most runs find nothing: the numbers stay wrong on Wikidata long after their items were taken back.
  if (numbers.length === 0 || (await heldByNumber(pool, siteId, numbers, run.sourceId)).length === 0) return { changed: [], parts: [] };
  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN');
    const site = await lockExperience(client, siteId);
    if (!site) {
      await client.query('ROLLBACK');
      return { changed: [], parts: [] };
    }
    // A choice of a part's item is made under the part's own lock too: locked first, then read as committed.
    await lockPartRows(client, (await heldByNumber(client, siteId, numbers, run.sourceId)).map(row => row.part_id));
    const decided = (await heldByNumber(client, siteId, numbers, run.sourceId)).map(row => {
      const shown = shownOf(row);
      const verdict = openVerdict({ held: row.gated_visible && shown.length > 0 });
      return {
        row, taken: writes(verdict), fields: Object.fromEntries(shown.map(([field]) => [field, null])) as PartPlaceWrite['fields'],
        changes: shown.map(([field, old]) => filedAs(verdict, { field, old, new: null, significance: 'minor' })),
      };
    });
    const released = decided.filter(one => one.taken);
    const recordIds = await clearLineItems(client, site.lock, released.map(({ row }) => row.record_id));
    await writePartPlaceFields(client, site.lock, released.map(({ row, fields }) => ({ partId: row.part_id, fields })));
    // After the item is off the record: a reading is written on every record of the part that holds the same item.
    await writeItemReadings(client, site.lock, recordIds.map(recordId => ({ recordId, reported: NO_READING, accepted: NO_READING })));
    const changed = await proposeHeldParts(client, siteId, run, decided
      .filter(({ changes }) => changes.length > 0)
      .map(({ row, changes }) => ({ item: { name: row.name, ref: row.external_ref }, fields: changes })));
    await client.query('COMMIT');
    return { changed, parts: released.map(({ row }) => row.part_id) };
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}
