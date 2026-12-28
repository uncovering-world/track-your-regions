/**
 * The official website of a part whose Wikidata item somebody chose (#3650).
 * The World Heritage run leaves such a part's picture and texts as the choice
 * wrote them, since what it reads is the item its index gives the reference,
 * which need not be the chosen one (`writeComponentContents`). The website is
 * read here off the chosen item itself, in the local Wikidata subset, for a
 * part that shows none and whose item has reported none: one chosen before its
 * website was read, Pompeii's, or whose item states one since.
 *
 * It only fills: a website shown is never written over, one a curator claimed
 * is theirs, and a published record in a kind that reads the item decides
 * (`writeItemReadings`).
 */

import { pool, rollbackQuietly } from '../../db/index.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { MEMBERSHIPS, partChoiceSql } from '../../db/membership.js';
import { lockPartRows, writeItemReadings, writePartPlaceFields } from '../../db/partFieldsWriter.js';
import { isStorableHttpUrl } from '../../types/urlSafety.js';
import { filedAs, gateVerdict } from './gate.js';
import { subsetWebsites } from './subset/websites.js';
import type { ContentItemChange } from './types.js';

interface ChosenPart {
  record_id: number;
  part_id: number;
  external_ref: string;
  name: string;
  item: string;
}

/** The site's parts whose chosen item may give a website nobody has read. */
const ASKED = `
  SELECT rec.id AS record_id, rec.experience_id AS part_id, rec.external_id AS external_ref, part.name, rec.wikidata_items[1] AS item
    FROM ${MEMBERSHIPS} rec JOIN experiences part ON part.id = rec.experience_id
   WHERE rec.whole_id = $1 AND ${partChoiceSql('rec')} AND rec.missing_since IS NULL AND cardinality(rec.wikidata_items) = 1
     AND rec.reported_website IS NULL AND NULLIF(part.metadata ->> 'website', '') IS NULL
     AND NOT 'metadata.website' = ANY (COALESCE(part.curated_fields, '{}'))
   ORDER BY rec.id`;

/** What the subset states of `items`. A read that fails costs the run these websites alone, as `withWebsites` holds it. */
async function read(items: string[]): Promise<Map<string, string[]>> {
  try {
    return await subsetWebsites(items);
  } catch (error) {
    console.warn('[UNESCO Sync] The websites of the chosen items could not be read from the Wikidata subset; the parts keep what they hold:', (error as Error).message);
    return new Map();
  }
}

/** Give the parts of the site `experienceId` the website of the item chosen for each. Answers the parts that show one now. */
export async function fillChosenItemWebsites(experienceId: number): Promise<ContentItemChange[]> {
  const asked = (await pool.query<ChosenPart>(ASKED, [experienceId])).rows;
  if (asked.length === 0) return [];
  const websites = await read([...new Set(asked.map(({ item }) => item))]);
  const usable = (item: string): string | null => {
    const [url] = websites.get(item) ?? [];
    return url && isStorableHttpUrl(url) ? url : null;
  };
  if (!asked.some(({ item }) => usable(item))) return [];
  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN');
    const locked = await lockExperience(client, experienceId);
    if (!locked) {
      await client.query('ROLLBACK');
      return [];
    }
    await lockPartRows(client, [...new Set(asked.map(({ part_id }) => part_id))]);
    // Asked again under the locks: a curator may have chosen another item, or a website, since.
    const given = (await client.query<ChosenPart>(ASKED, [experienceId])).rows
      .flatMap(part => (usable(part.item) ? [{ ...part, website: usable(part.item)! }] : []));
    await writePartPlaceFields(client, locked.lock, given.map(({ part_id, website }) => ({ partId: part_id, fields: { 'metadata.website': website } })));
    await writeItemReadings(client, locked.lock, given.map(({ record_id, website }) => (
      { recordId: record_id, reported: { 'metadata.website': website }, accepted: { 'metadata.website': website } })));
    const shown = new Map((await client.query<{ id: number; website: string | null }>(
      `SELECT id, metadata ->> 'website' AS website FROM experiences WHERE id = ANY($1::int[])`, [given.map(({ part_id }) => part_id)],
    )).rows.map(({ id, website }) => [id, website]));
    await client.query('COMMIT');
    return given.filter(({ part_id, website }) => shown.get(part_id) === website).map(({ name, external_ref, website }) => ({
      item: { name, ref: external_ref },
      fields: [filedAs(gateVerdict({ claimed: false, held: false }), { field: 'metadata.website', old: null, new: website, significance: 'minor' })],
    }));
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}
