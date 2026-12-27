/**
 * A part's Wikidata item, corrected on the part's own card (#1944).
 *
 * A serial site's part shows what its item gives it: the picture, the subtitle,
 * the article and the website (ADR-0156 decision 3). The run resolves the part's
 * reference to an item, and that item can be wider than the part: the
 * Praetorium of Cologne (1631-076) resolved to the Roman colony itself and
 * showed a church's photograph. The maintainer's decision on #1944 is that a
 * curator corrects it on the part's card, never only through a candidate the
 * finder offered. So the curator names any item, or none, and it is written on
 * the part's record as the curator's choice: no run writes the resolved item
 * back, and the picture, subtitle, article and website follow the item named
 * (`setPartRecordItem`). Handing the item back to the run is the third act.
 *
 * GET  /api/experiences/:id/part-items                          the part's records in its sites, with their items
 * GET  /api/experiences/:id/part-items/:recordId/preview?item=  what an item would give the part
 * POST /api/experiences/:id/part-items/:recordId                { item: Q… | null, shown: Q… | null }
 * POST /api/experiences/:id/part-items/:recordId/release        { shown: Q… | null }
 *
 * `:id` is the part, and a record is one of the part's records in a site it
 * is a part of. Every route is in the scope the take-back uses
 * (`componentRecordScope`), on the place the record answers under
 * (`recordAnswererSql`); the writes are under that place's lock, which re-reads
 * the record. The item is read whole before a save, and a read Wikidata or
 * Commons did not answer refuses the save rather than writing the part
 * empty, since the run leaves a curator's choice alone from then on. The word
 * is logged on the part as an identifier's (`identifier_settled`), with its
 * record.
 */

import type { PoolClient } from 'pg';
import type { z } from 'zod/v4';
import type { PartItemPreview, PartItemSet, PartItems } from '../../api/responses/curation.js';
import { pool, rollbackQuietly } from '../../db/index.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { logCurationAct } from '../../db/curationLogWriter.js';
import { claimedSql } from '../../db/claims.js';
import { lockPartRows, type PartField } from '../../db/partFieldsWriter.js';
import {
  MEMBERSHIPS, componentRecordSql, partChoiceSql, partRecordSql, placeHoldsKindSql, recordAnswererSql,
} from '../../db/membership.js';
import { partItemSettledSql, partsAnItemHoldsSql } from '../../db/placeWholes.js';
import { notFound, Refusal } from '../../middleware/errorHandler.js';
import { readOutlinesAfterCommit } from '../../services/sync/osm/outlinesAfterCommit.js';
import type { componentRecordParamsSchema, idParamSchema } from '../../types/index.js';
import type { partItemBodySchema, partItemPreviewQuerySchema, partItemReleaseBodySchema } from '../../types/partSchemas.js';
import { releaseRecordItem, reopenConfirmed, setPartRecordItem, type ClaimedItemContent } from './componentItemAnswers.js';
import { componentRecordPermission, componentRecordScope } from './pointItemTakeBackController.js';
import { takeBackIdentifierVerdict } from './placeIdentifierVerdictWriter.js';
import { readItemContent, readNamedItem, readRemainingChoice, refuseChangedChoice } from './partItemContent.js';
import { placeInSentence } from '@tyr/shared/commemorates';

type Params = z.output<typeof componentRecordParamsSchema>;
type Queryable = Pick<PoolClient, 'query'>;

/** A part's field a write names: the credit goes with its picture and is not named apart. */
type ShownField = Exclude<PartField, 'metadata.imageCredit'>;

interface PartRecordRow {
  record_id: number;
  site_id: number;
  site_name: string;
  ref: string;
  item: string | null;
  chosen: boolean;
  other_choice: { siteName: string; item: string | null } | null;
  answerer: number;
  /** The other parts of the site the record's item holds (`partsAnItemHoldsSql`). */
  holds: Array<{ ref: string; name: string }>;
}

/**
 * The part's records in the sites it is a part of, `$1` the part: each with
 * its item, whether a curator chose it, and the place it answers under. A
 * record of a site the part was taken out of is not one: its part takes
 * nothing from it.
 */
const PART_RECORDS_SQL = `
  SELECT rec.id AS record_id, rec.whole_id AS site_id, site.name AS site_name, rec.external_id AS ref,
         rec.wikidata_items[1] AS item, ${claimedSql('rec', 'wikidata_items')} AS chosen,
         (SELECT json_build_object('siteName', other_site.name, 'item', other.wikidata_items[1])
            FROM ${MEMBERSHIPS} other JOIN experiences other_site ON other_site.id = other.whole_id
           WHERE other.experience_id = rec.experience_id AND other.id <> rec.id AND ${partChoiceSql('other')}
             -- A part with a kind of its own keeps its fields on a release, so no choice elsewhere fills them.
             AND NOT ${placeHoldsKindSql('rec.experience_id')}
           ORDER BY other.id LIMIT 1) AS other_choice,
         ${recordAnswererSql('rec')} AS answerer,
         -- A wider item a curator already answered for is not warned about again.
         CASE WHEN rec.wikidata_items[1] IS NULL OR ${partItemSettledSql('rec')} THEN '[]'::jsonb
              ELSE ${partsAnItemHoldsSql('rec.wikidata_items[1]', 'rec.whole_id', 'rec.experience_id')} END AS holds
    FROM ${MEMBERSHIPS} rec JOIN experiences site ON site.id = rec.whole_id
   WHERE rec.experience_id = $1 AND ${componentRecordSql('rec')} AND ${partRecordSql('rec')}
     AND EXISTS (SELECT 1 FROM experience_parts poc
                  WHERE poc.part_id = rec.experience_id AND poc.whole_id = rec.whole_id)`;

async function partRecord(db: Queryable, partId: number, recordId: number): Promise<PartRecordRow> {
  const found = await db.query<PartRecordRow>(`${PART_RECORDS_SQL} AND rec.id = $2`, [partId, recordId]);
  const row = found.rows[0];
  if (!row) throw notFound('This place is not a part with that record');
  return row;
}

/** Refuse, answering the status and the sentence the card shows. */
function refuse(status: number, error: string): never {
  throw new Refusal(status, { error });
}

/** GET /api/experiences/:id/part-items — the records the caller may correct, as the writes scope them. */
export async function getPartItems(
  { params: { id }, caller }: { params: z.output<typeof idParamSchema>; caller: Express.User },
): Promise<PartItems> {
  const rows = (await pool.query<PartRecordRow>(`${PART_RECORDS_SQL} ORDER BY rec.id`, [id])).rows;
  const records: PartRecordRow[] = [];
  for (const row of rows) {
    if ((await componentRecordPermission(caller, row.record_id, row.answerer)).permitted) records.push(row);
  }
  // What a new item does not change, as setPartRecordItem decides it: a field
  // a curator claimed, and on a part with a kind of its own a field it holds.
  const held = (await pool.query<{ claims: string[] | null; kinded: boolean; image: boolean; subtitle: boolean; article: boolean; website: boolean }>(
    `SELECT part.curated_fields AS claims, ${placeHoldsKindSql('part.id')} AS kinded,
            NULLIF(part.image_url, '') IS NOT NULL AS image, NULLIF(part.subtitle, '') IS NOT NULL AS subtitle,
            NULLIF(part.metadata ->> 'wikipediaUrl', '') IS NOT NULL AS article,
            NULLIF(part.metadata ->> 'website', '') IS NOT NULL AS website
       FROM experiences part WHERE part.id = $1`,
    [id],
  )).rows[0];
  const claims = new Set(held?.claims ?? []);
  const holds = { image_url: held?.image, subtitle: held?.subtitle, 'metadata.wikipediaUrl': held?.article, 'metadata.website': held?.website };
  const keeps: PartItems['keeps'] = [];
  for (const field of ['image_url', 'subtitle', 'metadata.wikipediaUrl', 'metadata.website'] as const) {
    if (claims.has(field)) keeps.push({ field, because: 'curator' });
    else if (held?.kinded === true && holds[field] === true) keeps.push({ field, because: 'kind' });
  }
  return {
    experienceId: id,
    keeps,
    records: records.map(row => ({
      recordId: row.record_id, siteId: row.site_id, siteName: row.site_name, ref: row.ref, item: row.item, chosen: row.chosen,
      holds: row.holds, otherChoice: row.other_choice,
    })),
  };
}

/** The place another part's record or another place already holds the item as, or null where none does. */
async function heldElsewhere(
  db: Queryable, recordId: number, partId: number, item: string,
): Promise<{ id: number; name: string } | null> {
  const found = await db.query<{ id: number; name: string }>(
    `SELECT e.id, e.name FROM ${MEMBERSHIPS} rec JOIN experiences e ON e.id = rec.experience_id
      WHERE ${componentRecordSql('rec')} AND rec.wikidata_items @> ARRAY[$1::text] AND rec.id <> $2 AND rec.experience_id <> $3
     UNION ALL
     SELECT e.id, e.name FROM place_identifiers pi JOIN experiences e ON e.id = pi.experience_id
      WHERE pi.scheme = 'wikidata' AND pi.value = $1 AND pi.identifies AND pi.experience_id <> $3
     LIMIT 1`,
    [item, recordId, partId],
  );
  return found.rows[0] ?? null;
}


/** GET /api/experiences/:id/part-items/:recordId/preview?item= */
export async function previewPartItem(
  { params: { id, recordId }, query: { item }, caller }: {
    params: Params; query: z.output<typeof partItemPreviewQuerySchema>; caller: Express.User;
  },
): Promise<PartItemPreview> {
  const record = await partRecord(pool, id, recordId);
  await componentRecordScope(caller, recordId, record.answerer);
  const { read, credit } = await readNamedItem(item);
  const metres = read.point
    ? (await pool.query<{ metres: number | null }>(
      `SELECT round(ST_Distance(rec.reported_location::geography,
                                ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography))::int AS metres
         FROM source_records rec WHERE rec.id = $1`,
      [recordId, read.point.lon, read.point.lat],
    )).rows[0]?.metres ?? null
    : null;
  return {
    item, label: read.label, description: read.description, imageUrl: read.image, imageCredit: credit,
    articleUrl: read.article, websiteUrl: read.website, metres, heldBy: await heldElsewhere(pool, recordId, id, item),
  };
}

/** The record's item now and whether a curator chose it, read in the write's transaction. */
async function itemNow(client: PoolClient, recordId: number): Promise<{ item: string | null; chosen: boolean }> {
  return (await client.query<{ item: string | null; chosen: boolean }>(
    `SELECT rec.wikidata_items[1] AS item, ${claimedSql('rec', 'wikidata_items')} AS chosen
       FROM ${MEMBERSHIPS} rec WHERE rec.id = $1`,
    [recordId],
  )).rows[0];
}

/**
 * Lock `answerer`, the place the caller's scope was checked on, then read the
 * record again under that lock: a record moved to another part, a part taken
 * out of its site, or one that answers under another place since (a kind
 * added to the part) is refused rather than written, since the scope that
 * allowed the write was another place's.
 */
async function lockPartRecord(client: PoolClient, partId: number, recordId: number, answerer: number) {
  const locked = await lockExperience(client, answerer);
  if (!locked) refuse(404, 'Experience not found');
  const record = await partRecord(client, partId, recordId);
  if (record.answerer !== answerer) refuse(409, 'This part changed meanwhile — reload to see where it stands');
  return { record, lock: locked.lock };
}

/**
 * Write the part's item, or none, as the curator's choice under the lock of
 * the place its record answers under, with what the item gives the part, and
 * log the word on the part. Naming an item takes back a curator's earlier word
 * on that item here (that it only refers to the part, or is taken off), which
 * the registry would otherwise read over the record. Refuses, changing
 * nothing, an item the record already holds, a record whose item changed
 * since the card showed it, and an item another part or place already is.
 */
export async function setPartItemUnderLock(
  { partId, recordId, answerer }: { partId: number; recordId: number; answerer: number },
  userId: number, logRegionId: number | null,
  { item, shown }: { item: string | null; shown: string | null }, content: ClaimedItemContent,
): Promise<PartItemSet> {
  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN');
    const { record, lock } = await lockPartRecord(client, partId, recordId, answerer);
    if (item !== null) await client.query(`SELECT lock_place_identifiers('wikidata', ARRAY[$1::text])`, [item]);
    const now = await itemNow(client, recordId);
    if (now.item !== shown) refuse(409, 'This part now holds a different item than the one shown — reload to see it');
    if (item === now.item && now.chosen) refuse(409, item === null ? 'This part already has no item' : `This part already is ${item}`);
    if (item !== null) {
      const holder = await heldElsewhere(client, recordId, partId, item);
      if (holder) refuse(409, `${item} is already ${placeInSentence(holder.name)} (#${holder.id}) — merge the two if they are one place, or take it off there first`);
      await takeBackIdentifierVerdict(client, { experienceId: partId, scheme: 'wikidata', value: item });
    }
    const written = await setPartRecordItem(client, lock, recordId, item, content);
    if (!written.recorded) refuse(409, 'This part changed meanwhile — reload to see where it stands');
    const fields = (Object.keys(written.fields) as PartField[])
      .filter((field): field is ShownField => field !== 'metadata.imageCredit');
    await logCurationAct(client, {
      experienceId: partId, curatorId: userId, action: 'identifier_settled', regionId: logRegionId,
      details: {
        scheme: 'wikidata', value: item ?? shown, verdict: item === null ? 'removed' : 'identifies',
        part: { recordId, site: record.site_name, ref: record.ref, replaced: item !== null ? shown : null, fields },
      },
    });
    await client.query('COMMIT');
    return { recordId, item, was: shown, fields };
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}

/** POST /api/experiences/:id/part-items/:recordId */
export async function setPartItem(
  { params: { id, recordId }, body, caller }: { params: Params; body: z.output<typeof partItemBodySchema>; caller: Express.User },
): Promise<PartItemSet> {
  const record = await partRecord(pool, id, recordId);
  const { logRegionId } = await componentRecordScope(caller, recordId, record.answerer);
  // Read before the lock, as a confirmation reads its item: a save does not
  // wait on Wikidata under a site's lock.
  const content = await readItemContent(body.item);
  const set = await setPartItemUnderLock({ partId: id, recordId, answerer: record.answerer }, caller.id, logRegionId, body, content);
  // The part's item may be the tag of the area it stands in (ADR-0242): read after the response (#3293).
  readOutlinesAfterCommit([id]);
  return set;
}

/**
 * POST /api/experiences/:id/part-items/:recordId/release — hand the part's
 * item back to the run: the curator's choice and what it gave the part come
 * off, a confirmed candidate is open again, and the next run resolves the
 * reference as it would have.
 */
export async function releasePartItem(
  { params: { id, recordId }, body: { shown }, caller }: {
    params: Params; body: z.output<typeof partItemReleaseBodySchema>; caller: Express.User;
  },
): Promise<PartItemSet> {
  const first = await partRecord(pool, id, recordId);
  const { logRegionId } = await componentRecordScope(caller, recordId, first.answerer);
  // The item another site's record of the part holds, which the part takes on, read before the lock as a save reads its own.
  const remaining = await readRemainingChoice(recordId, pool);
  const client = await pool.connect();
  let unusable: Error | undefined;
  let released: PartItemSet;
  try {
    await client.query('BEGIN');
    const { record, lock } = await lockPartRecord(client, id, recordId, first.answerer);
    // The part's row after its site's, as a save takes them: a choice saved on another site's record
    // commits before what follows reads it, or waits for this release.
    await lockPartRows(client, [id]);
    const now = await itemNow(client, recordId);
    if (now.item !== shown) refuse(409, 'This part now holds a different item than the one shown — reload to see it');
    if (!now.chosen) refuse(409, 'This part’s item is already the run’s to decide');
    await refuseChangedChoice(client, recordId, remaining?.choice);
    // The take-back names a subtitle as the history does, `description`; the card names the part's field.
    const cleared = (await releaseRecordItem(client, lock, recordId, remaining?.content))
      .map((field): ShownField => (field === 'description' ? 'subtitle' : field));
    // A record the lock no longer answers for (a kind added to the part since
    // the re-read) is left as it was: refused, so a retry locks the right place.
    if ((await itemNow(client, recordId)).chosen) refuse(409, 'This part changed meanwhile — reload to see where it stands');
    if (shown !== null) await reopenConfirmed(client, lock, { recordId, item: shown });
    await logCurationAct(client, {
      experienceId: id, curatorId: caller.id, action: 'identifier_settled', regionId: logRegionId,
      details: {
        scheme: 'wikidata', value: shown, verdict: 'derived',
        part: { recordId, site: record.site_name, ref: record.ref, replaced: null, fields: cleared },
      },
    });
    await client.query('COMMIT');
    released = { recordId, item: null, was: shown, fields: cleared };
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
  // An outline read off the item handed back goes with it, after the response (#3293).
  readOutlinesAfterCommit([id]);
  return released;
}
