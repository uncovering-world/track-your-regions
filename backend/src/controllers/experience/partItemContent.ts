/**
 * What a part's Wikidata item gives the part, read before a write's lock
 * (#1944): the item's label, description, picture with its credit, official
 * website and Wikipedia article (English, else the one in another language the chooser
 * takes, #1964), as a curator's save, its preview and a release that hands the part
 * to another record's choice read them. Wikidata or Commons not answering
 * refuses the write rather than writing the part empty, since no run writes a
 * part a curator chose an item for.
 */

import type { PoolClient } from 'pg';
import { MEMBERSHIPS, partChoiceSql, placeHoldsKindSql } from '../../db/membership.js';
import { notFound, Refusal } from '../../middleware/errorHandler.js';
import { contentsOf, type ItemContent } from '../../services/sync/componentItemQueries.js';
import { WaitBudget } from '../../services/sync/wikidataUtils.js';
import { fetchOneCommonsCredit, type ImageCredit } from '../../services/sync/imageCredit.js';
import { userAgent } from '../../config/userAgent.js';
import type { ClaimedItemContent } from './componentItemAnswers.js';

type Queryable = Pick<PoolClient, 'query'>;

/** How long a curator's preview or save waits on Commons for a picture's credit. */
const CREDIT_TIMEOUT_MS = 5000;

const NO_CONTENT: ClaimedItemContent = { imageUrl: null, credit: null, description: null, articleUrl: null, websiteUrl: null };

function refuse(status: number, error: string): never {
  throw new Refusal(status, { error });
}

/**
 * The item's contents and its picture's credit: 503 where Wikidata or Commons
 * did not answer, 404 for an item Wikidata does not have; a picture whose file
 * Commons no longer holds reads as no picture.
 */
export async function readNamedItem(item: string): Promise<{ read: ItemContent; credit: ImageCredit | null }> {
  const budget = new WaitBudget(0);
  let read: ItemContent | undefined;
  try {
    read = (await contentsOf([item], { budget })).get(item);
  } catch {
    refuse(503, `Wikidata did not answer for ${item}. Try again in a moment.`);
  }
  if (!read) throw notFound(`Wikidata has no item ${item}`);
  if (!read.image) return { read, credit: null };
  const credit = await fetchOneCommonsCredit(read.image, { userAgent: userAgent(), budget, timeoutMs: CREDIT_TIMEOUT_MS });
  if (credit === 'missing') return { read: { ...read, image: null }, credit: null };
  if (!credit) refuse(503, `Commons did not answer for the picture of ${item}. Try again in a moment.`);
  return { read, credit };
}

/** What the item gives the part as a write takes it; none for no item. */
export async function readItemContent(item: string | null): Promise<ClaimedItemContent> {
  if (item === null) return NO_CONTENT;
  const { read, credit } = await readNamedItem(item);
  return { imageUrl: read.image, credit, description: read.description, articleUrl: read.article, websiteUrl: read.website };
}

/** A record of the part other than the one written that holds a curator's choice, and that choice (null: none). */
export interface OtherChoice {
  recordId: number;
  item: string | null;
}

/**
 * The part's other record holding a curator's choice in a site it is still a
 * part of, the lowest first; null where none does, and for a record whose
 * release writes no field: a site's own line, a part with a kind of its own.
 */
export async function otherChoice(db: Queryable, recordId: number): Promise<OtherChoice | null> {
  const found = await db.query<{ record_id: number; item: string | null }>(
    `SELECT other.id AS record_id, other.wikidata_items[1] AS item
       FROM ${MEMBERSHIPS} rec JOIN ${MEMBERSHIPS} other ON other.experience_id = rec.experience_id AND other.id <> rec.id
      WHERE rec.id = $1 AND rec.whole_id <> rec.experience_id AND NOT ${placeHoldsKindSql('rec.experience_id')}
        AND ${partChoiceSql('other')}
      ORDER BY other.id LIMIT 1`,
    [recordId],
  );
  const row = found.rows[0];
  return row ? { recordId: row.record_id, item: row.item } : null;
}

/**
 * What a release of `recordId` hands the part to, read before the lock: the
 * contents of the item another record's curator chose, where one did, since
 * no run writes the part while that choice stands; undefined where none did.
 */
export async function readRemainingChoice(recordId: number, db: Queryable): Promise<{ choice: OtherChoice; content: ClaimedItemContent } | undefined> {
  const choice = await otherChoice(db, recordId);
  return choice ? { choice, content: await readItemContent(choice.item) } : undefined;
}

/** Refuse a release whose other record's choice changed since it was read: its contents would be another item's. */
export async function refuseChangedChoice(client: PoolClient, recordId: number, read: OtherChoice | undefined): Promise<void> {
  const now = await otherChoice(client, recordId);
  if (now?.recordId !== read?.recordId || now?.item !== read?.item) {
    refuse(409, 'This part changed meanwhile — reload to see where it stands');
  }
}
