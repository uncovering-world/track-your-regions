/**
 * The curator's writes for a candidate Wikidata item of a World Heritage
 * component answered (#1272), on the component's record of World Heritage
 * components (a part's in its site, or a site's of its own list line,
 * ADR-0200), under the lock of the place the record answers under
 * (`recordAnswererSql`, ADR-0077 decision 4).
 *
 * `experience_component_item_proposals` is written by a closed list the
 * backend lint names (`COMPONENT_ITEM_PROPOSAL_WRITE_RULES`): the finder,
 * which proposes (`services/sync/componentItemFinder.ts`), and this module. An
 * answer is kept, never deleted: a refusal is what keeps a candidate from
 * coming back, and an acceptance is the record of who chose the component's
 * item. What an acceptance makes moot — the component's other candidates, and
 * the item's candidacy for the place's other components — is cleared, since a
 * component is one item and an item one component. Every write names the
 * place, so a token for one site cannot be spent on another's candidates.
 *
 * The item itself, and what it gives a part — its picture with its credit,
 * its subtitle and its article — are written through `db/partFieldsWriter.ts`
 * (`writeRecordItems`, `writePartPlaceFields`), by `claimRecordItem` and
 * `releaseRecordItem` below.
 */

import type { PoolClient } from 'pg';
import type { LockedExperience } from '../../db/experienceWriter.js';
import type { CheckValue } from '../../db/schema.generated.js';
import { MEMBERSHIPS, componentRecordSql, placeHoldsKindSql, recordAnswererSql } from '../../db/membership.js';
import { writePartPlaceFields, writeRecordItems, type PartPlaceWrite } from '../../db/partFieldsWriter.js';
import type { ImageCredit } from '../../services/sync/imageCredit.js';
import { isCommonsPictureUrl, isStorableHttpUrl } from '../../types/urlSafety.js';

/** The two answers a candidate takes, in the table's own words. */
export type ProposalAnswer = CheckValue<'experience_component_item_proposals', 'answer'>;

/** A candidate, named as the card and an answer name it: the component's record and the item. */
export interface CandidateKey {
  recordId: number;
  item: string;
}

/** The candidates as two parallel arrays, for `unnest`. */
const keyArrays = (keys: readonly CandidateKey[]) => [keys.map(key => key.recordId), keys.map(key => key.item)];

/** The records of `p` the locked place `$1` answers for: the scope of every write here. */
const answeredUnderLock = (p: string) => `EXISTS (SELECT 1 FROM ${MEMBERSHIPS} lock_rec
                   WHERE lock_rec.id = ${p}.record_id AND ${recordAnswererSql('lock_rec')} = $1)`;

/**
 * Record one answer on the named open candidates of the components the locked
 * place answers for, and say which were answered: a candidate already
 * answered, or another place's, is left out rather than rewritten.
 */
export async function answerProposals(
  client: PoolClient,
  lock: LockedExperience,
  userId: number | null,
  keys: readonly CandidateKey[],
  answer: ProposalAnswer,
): Promise<CandidateKey[]> {
  if (keys.length === 0) return [];
  const [records, items] = keyArrays(keys);
  const result = await client.query<{ record_id: number; wikidata_item: string }>(
    `UPDATE experience_component_item_proposals p
        SET answer = $4, answered_by = $5, answered_at = NOW(), answered_by_catalogue = $5::int IS NULL
       FROM unnest($2::int[], $3::text[]) AS k(record_id, item)
      WHERE p.record_id = k.record_id AND p.wikidata_item = k.item AND p.answer IS NULL
        AND ${answeredUnderLock('p')}
      RETURNING p.record_id, p.wikidata_item`,
    [lock.id, records, items, answer, userId],
  );
  return result.rows.map(row => ({ recordId: row.record_id, item: row.wikidata_item }));
}

/**
 * Clear the open candidates an acceptance made moot, among the components the
 * locked place answers for: every other candidate of the records that now
 * have their item, and every candidacy of the items now taken for its other
 * components. Answers how many.
 */
export async function clearMootProposals(
  client: PoolClient,
  lock: LockedExperience,
  recordIds: readonly number[],
  items: readonly string[],
): Promise<number> {
  if (recordIds.length === 0) return 0;
  const result = await client.query(
    `DELETE FROM experience_component_item_proposals p
      WHERE p.answer IS NULL AND ${answeredUnderLock('p')}
        AND (p.record_id = ANY($2::int[]) OR p.wikidata_item = ANY($3::text[]))`,
    [lock.id, recordIds, items],
  );
  return result.rowCount ?? 0;
}

/**
 * A confirmed candidate taken back (#1317, #1336): its row is open again, so
 * the component is asked about on the card with that candidate at once — the
 * take-back undoes the confirmation, and the curator's next answer there, a
 * no or a second yes, is the one on record. A batch confirms more than a
 * curator has read, so a take-back is as often "not yet" as "not it"; the
 * "not it" costs one more click on the card. Marked taken back, so neither
 * batch confirmation takes it again: only a click on the candidate can.
 * Answers whether a row was found.
 */
export async function reopenConfirmed(
  client: PoolClient,
  lock: LockedExperience,
  key: CandidateKey,
): Promise<boolean> {
  const result = await client.query(
    `UPDATE experience_component_item_proposals p
        SET answer = NULL, answered_by = NULL, answered_at = NULL, answered_by_catalogue = false, taken_back_at = NOW()
      WHERE p.record_id = $2 AND p.wikidata_item = $3 AND ${answeredUnderLock('p')}`,
    [lock.id, key.recordId, key.item],
  );
  return (result.rowCount ?? 0) > 0;
}

/** What a confirmed item gives a part: the item's picture with the credit read for it, and its description. */
export interface ClaimedItemContent {
  imageUrl: string | null;
  credit: ImageCredit | null;
  description: string | null;
  /** The item's English Wikipedia article (#1963). */
  articleUrl: string | null;
}

/** A component's record as a confirmation or a take-back finds it: its part, and what the part holds and claims. */
interface RecordHeld {
  part_id: number;
  /** A part's record in its site; false for a site's record of its own line, whose place holds its own content. */
  of_part: boolean;
  kinded: boolean;
  part_claims: string[] | null;
  part_image: string | null;
  part_subtitle: string | null;
  part_article: string | null;
}

/** The record `recordId` the locked place answers for, with its part as it stands; none where it answers for no such record. */
async function recordHeld(client: PoolClient, lock: LockedExperience, recordId: number): Promise<RecordHeld | null> {
  const found = await client.query<RecordHeld>(
    `SELECT part.id AS part_id, rec.whole_id <> rec.experience_id AS of_part,
            ${placeHoldsKindSql('rec.experience_id')} AS kinded,
            part.curated_fields AS part_claims, NULLIF(part.image_url, '') AS part_image,
            NULLIF(part.subtitle, '') AS part_subtitle, NULLIF(part.metadata ->> 'wikipediaUrl', '') AS part_article
       FROM ${MEMBERSHIPS} rec JOIN experiences part ON part.id = rec.experience_id
      WHERE rec.id = $1 AND ${componentRecordSql('rec')} AND ${recordAnswererSql('rec')} = $2`,
    [recordId, lock.id],
  );
  return found.rows[0] ?? null;
}

/**
 * The fields a confirmed item writes on its part (ADR-0156 decision 3): each
 * where the part holds no claim on it, and, on a part that holds a kind of its
 * own, only where the kind brought nothing, as the run fills it.
 */
function partFieldsOfItem(row: RecordHeld, content: ClaimedItemContent): PartPlaceWrite['fields'] {
  const picture = content.imageUrl !== null && content.credit !== null && isCommonsPictureUrl(content.imageUrl);
  const article = content.articleUrl !== null && isStorableHttpUrl(content.articleUrl) ? content.articleUrl : null;
  const claims = new Set(row.part_claims ?? []);
  const open = (claim: string, held: string | null) => !claims.has(claim) && !(row.kinded && held !== null);
  const fields: PartPlaceWrite['fields'] = {};
  if (picture && open('image_url', row.part_image)) {
    fields.image_url = content.imageUrl;
    fields['metadata.imageCredit'] = content.credit;
  }
  if (content.description !== null && open('subtitle', row.part_subtitle)) fields.subtitle = content.description;
  if (article !== null && open('metadata.wikipediaUrl', row.part_article)) fields['metadata.wikipediaUrl'] = article;
  return fields;
}

/**
 * Record the Wikidata item a curator confirmed a component is (#1272), as the
 * curator's choice, on the component's record: the item, a claim on it —
 * which a run respects and the finder reads as answered — and, on a part's
 * record, what the item gives the part, written where the part holds no claim
 * on the field. The picture only with its credit, as a curator's own picture
 * edit writes one (ADR-0043): an item whose photograph nobody could credit
 * gives the part its identity and no picture — and only a Commons file, as
 * every writer of a picture refuses anything else. The item's English article
 * goes with it (#1963), only a web address, since the run's content writer
 * leaves a part whose item a curator chose alone. A site's record of its own
 * line takes the item alone (ADR-0200): the site holds its own picture and
 * text (#2117). Answers whether the item was recorded and whether the picture
 * was written; a record the locked place does not answer for is not written,
 * and the caller refuses the answer rather than report an item it did not keep.
 */
export async function claimRecordItem(
  client: PoolClient,
  lock: LockedExperience,
  recordId: number,
  item: string,
  content: ClaimedItemContent,
): Promise<{ recorded: boolean; pictured: boolean }> {
  const row = await recordHeld(client, lock, recordId);
  if (!row) return { recorded: false, pictured: false };
  const recorded = await writeRecordItems(client, lock, [{ recordId, item, claim: 'add' }]);
  if (recorded.length === 0) return { recorded: false, pictured: false };
  if (!row.of_part) return { recorded: true, pictured: false };
  const fields = partFieldsOfItem(row, content);
  await writePartPlaceFields(client, lock, [{ partId: row.part_id, fields }]);
  return { recorded: true, pictured: fields.image_url !== undefined };
}

/**
 * A field a take-back clears beside the item: what the confirmation wrote with
 * it, named as the history names it — a part's subtitle is `description`
 * there.
 */
export type ReleasedField = 'image_url' | 'description' | 'metadata.wikipediaUrl';

/**
 * Take the confirmed item off a component's record (#1317): the item and the
 * claim on it go, and on a part with no kind of its own the picture with its
 * credit, the subtitle and the article (#1963) go where no curator has claimed
 * the field — a part with no item has no run-written picture, subtitle or
 * article, so an unclaimed one is what the confirmation wrote (ADR-0156
 * decision 3). A part that holds a kind of its own keeps them, since its kind
 * writes them too, and a site's own line held nothing beside the item
 * (#2117). Answers which of them came off.
 */
export async function releaseRecordItem(
  client: PoolClient,
  lock: LockedExperience,
  recordId: number,
): Promise<ReleasedField[]> {
  const row = await recordHeld(client, lock, recordId);
  if (!row) return [];
  await writeRecordItems(client, lock, [{ recordId, item: null, claim: 'drop' }]);
  if (!row.of_part || row.kinded) return [];
  const claims = new Set(row.part_claims ?? []);
  const fields: PartPlaceWrite['fields'] = {};
  const cleared: ReleasedField[] = [];
  if (row.part_image && !claims.has('image_url')) {
    fields.image_url = null;
    cleared.push('image_url');
  }
  if (row.part_subtitle && !claims.has('subtitle')) {
    fields.subtitle = null;
    cleared.push('description');
  }
  if (row.part_article && !claims.has('metadata.wikipediaUrl')) {
    fields['metadata.wikipediaUrl'] = null;
    cleared.push('metadata.wikipediaUrl');
  }
  await writePartPlaceFields(client, lock, [{ partId: row.part_id, fields }]);
  return cleared;
}
