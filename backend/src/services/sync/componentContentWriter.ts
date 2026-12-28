/**
 * A serial site's part's own picture, the picture's credit, its subtitle
 * (#1270), its Wikipedia article (#1963, #1964) and its official website (#3650).
 *
 * A component of a serial site showed its object's photograph, because a point
 * had nothing else: twelve pile dwellings on one lake, one picture between
 * them. Once the run has resolved a component to its Wikidata item (#1269), the
 * item's picture, its English description, its article (English, else the one
 * in another language the chooser keeps, `componentContents`) and its official
 * website are the
 * part's own, written here on the part row (ADR-0156 decision 3) for the
 * site's parts, found by their records in it — after the line writer, so the
 * parts exist, and in a transaction of its own under the site's lock. The
 * item's English description is the one line under a name, which a place keeps
 * as its subtitle (#1795). A line that is no part — a site of one component —
 * is given nothing: the site shows its own.
 *
 * Through the gate as a field of a part (ADR-0037), narrowed by ADR-0089: on a
 * part a reader can already see, under a gated source, a value a reader sees
 * stands and the run records the change as held, for the curator's card on the
 * site to publish; a field that held nothing is filled, since a reader sees
 * nothing there to protect — the site's own picture, said to be the site's. A
 * field a curator claimed on the part (`image_url`, `subtitle`,
 * `metadata.wikipediaUrl`, `metadata.website`) is never written, and the run reports the source's
 * value beside it. A part that holds a kind of its own is not written here: it
 * shows what the database derives from its sources' accepted readings, the
 * item's among them (`shown_reading()`, ADR-0287), and the run records and
 * holds what that derivation would change (`would`). The article and the website are the
 * part's own, never the site's: the site keeps its own item's article
 * (`factsForSite`). A hosted picture carries a credit (ADR-0043): the credit
 * the run read for the picture, else one a place already holds for that same
 * file, else the file's own page (`creditOnFilePage`, ADR-0303).
 *
 * Whatever becomes of a value on the part, the component's record keeps it as
 * its reading of the item (`reported_*`, #3350), and as its accepted one
 * (`accepted_*`, ADR-0287) unless the gate or a claim holds it, or a kind's
 * record of the same item decides (`readingOf`).
 */

import type { PoolClient } from 'pg';
import { jsonEquals } from '@tyr/shared/equality';
import { pool, rollbackQuietly } from '../../db/index.js';
import { itemRefusedSql } from '../../db/componentItemRefusal.js';
import { kindReadingOfItemSql } from '../../db/acceptedReadings.js';
import { lockExperience } from '../../db/experienceWriter.js';
import {
  COMPONENT_SOURCE_ID, MEMBERSHIPS, membershipVisibleSql, partChoiceSql, partRecordSql, placeHoldsKindSql,
} from '../../db/membership.js';
import {
  lockPartRows, writeItemReadings, writePartPlaceFields, type ItemReading, type ItemReadingWrite, type PartField, type PartPlaceWrite,
} from '../../db/partFieldsWriter.js';
import { isCommonsPictureUrl, isStorableHttpUrl } from '../../types/urlSafety.js';
import type { FieldChange } from './changeSet.js';
import { lineOfRecordSql } from './componentLineWriter.js';
import { filedAs, gateVerdict, writes } from './gate.js';
import { proposeHeldParts } from './heldProposalPointer.js';
import { keptValues, type StatedValues } from './heldValues.js';
import { creditNames, creditOnFilePage, type ImageCredit } from './imageCredit.js';
import type { ContentItemChange } from './types.js';

/** What the source offers one component: a picture, the credit fetched for it, a subtitle, an article and a website. */
export interface ComponentContent {
  ref: string;
  /** The line's position in the list, where the list gives its reference to several lines (`lineOfRecordSql`). */
  ordinal?: number;
  /** The item the content is read off: one refused for the component meanwhile gives it nothing (`componentItemRefusal.ts`). */
  item?: string;
  imageUrl: string | null;
  /** The credit fetched for `imageUrl` this run, or null where none was fetched. */
  imageCredit: ImageCredit | null;
  /** The item's English description, the line under a place's name. */
  subtitle: string | null;
  /** The item's Wikipedia article (#1963, #1964), or null where it has none. */
  articleUrl: string | null;
  /**
   * The item's official website (#3650), or null where it states none; left
   * out where it was not read, and the record keeps what it last reported.
   */
  websiteUrl?: string | null;
  /** Every value the item states as equally good as the ones here, by fact (`heldValues.ts`); absent where one alone was read. */
  stated?: StatedValues;
}

/** One part the statement compared, with both sides of what it compared. */
interface ContentRow {
  part_id: number;
  record_id: number;
  /** The record's reading of its item so far, and what of it is accepted. */
  reported: ItemReading;
  accepted: ItemReading;
  /** What is accepted of the item on the part's published record in a kind; null where no kind reads it. */
  kind_accepted: ItemReading | null;
  name: string | null;
  external_ref: string | null;
  claims: string[] | null;
  /** On a part in a kind, what it would show with what the item gives accepted; null on a part in none, which shows the item's own. */
  would: ItemReading | null;
  gated_visible: boolean;
  old_image: string | null;
  old_credit: ImageCredit | null;
  old_subtitle: string | null;
  old_article: string | null;
  old_website: string | null;
  new_image: string | null;
  new_credit: ImageCredit | null;
  new_subtitle: string | null;
  new_article: string | null;
  new_website: string | null;
}

/** What `decide` weighs of a part: what it shows, what its item gives, its claims and the gate. */
export type ContentDecision = Pick<ContentRow, 'claims' | 'would' | 'gated_visible' | 'old_image' | 'old_credit' | 'old_subtitle' | 'old_article'
  | 'old_website' | 'new_image' | 'new_credit' | 'new_subtitle' | 'new_article' | 'new_website'>;

/** The claim a field answers to: the credit is the picture's, as `accept-source` releases them together. */
const CLAIM: Record<PartField, string> = {
  image_url: 'image_url',
  'metadata.imageCredit': 'image_url',
  subtitle: 'subtitle',
  'metadata.wikipediaUrl': 'metadata.wikipediaUrl',
  'metadata.website': 'metadata.website',
};

/**
 * What the run does with each field of one part: the changes it records, flagged
 * the way the location writer flags a name — claimed, or held by the gate,
 * never both — and the values it writes, none on a part that holds a kind of its
 * own. A field a reader sees is held under a gate; the credit goes with the
 * picture where the picture changes, and on its own where only the credit does,
 * where a file so far credited by its page has nobody's name to lose. A place a
 * curator added with a group is decided by it too (`addedPartContents.ts`).
 */
export function decide(row: ContentDecision): { changes: FieldChange[]; write: PartPlaceWrite['fields'] } {
  const claims = new Set(row.claims ?? []);
  const changes: FieldChange[] = [];
  const write: PartPlaceWrite['fields'] = {};
  const given = givenBy(row);
  const next = row.would ?? given;
  const imageChanges = !jsonEquals(row.old_image ?? null, next.image_url ?? null);
  const consider = (field: PartField, old: unknown, shown: boolean) => {
    if (jsonEquals(old ?? null, next[field] ?? null)) return;
    const claimed = claims.has(CLAIM[field]);
    // Beside a claim only the item's own value is this run's to report, not another source's.
    if (claimed && !jsonEquals(next[field] ?? null, given[field] ?? null)) return;
    const verdict = gateVerdict({ claimed, held: row.gated_visible && shown });
    changes.push(filedAs(verdict, { field, old: old ?? null, new: next[field] ?? null, significance: 'minor' }));
    if (writes(verdict) && row.would === null) write[field] = next[field] ?? null;
  };
  consider('image_url', row.old_image, row.old_image != null);
  if (!claims.has('image_url')) {
    consider('metadata.imageCredit', row.old_credit, imageChanges ? row.old_image != null : row.old_credit != null && creditNames(row.old_credit));
  }
  consider('subtitle', row.old_subtitle, row.old_subtitle != null);
  consider('metadata.wikipediaUrl', row.old_article, row.old_article != null);
  consider('metadata.website', row.old_website, row.old_website != null);
  return { changes, write };
}

/** What the part's item gives it. */
const givenBy = (row: ContentDecision): Record<PartField, unknown> => ({
  image_url: row.new_image, 'metadata.imageCredit': row.new_credit, subtitle: row.new_subtitle, 'metadata.wikipediaUrl': row.new_article,
  'metadata.website': row.new_website,
});

/**
 * What the run writes of the record's own reading of its item: every value the
 * item gives, and of those the accepted ones. A value is accepted where the
 * part takes it or shows it already, and where a part's own kind comes before
 * it, so it changes nothing shown. One the gate or a claim holds leaves the
 * accepted reading as it was. A picture is accepted with its credit. Where a published record of the part in a kind
 * reads the same item, none of that is decided here: that kind's gate asks
 * about the item, and what is accepted there is taken. Only what differs from
 * the record is named.
 */
function readingOf(row: ContentRow, changes: readonly FieldChange[]): ItemReadingWrite {
  const claims = new Set(row.claims ?? []);
  const next = givenBy(row);
  const shown: Record<PartField, unknown> = {
    image_url: row.old_image, 'metadata.imageCredit': row.old_credit, subtitle: row.old_subtitle, 'metadata.wikipediaUrl': row.old_article,
    'metadata.website': row.old_website,
  };
  const taken = (field: PartField): boolean => {
    if (jsonEquals(shown[field] ?? null, next[field] ?? null)) return true;
    const filed = changes.find(change => change.field === field);
    if (filed) return !filed.held && !filed.curatedConflict;
    return !claims.has(CLAIM[field]);
  };
  const pictured = taken('image_url') && taken('metadata.imageCredit');
  const accepts = (field: PartField) => (CLAIM[field] === 'image_url' ? pictured : taken(field));
  const differing = (stored: ItemReading, from: ItemReading, takes: (field: PartField) => boolean): ItemReading => Object.fromEntries(
    (Object.keys(next) as PartField[])
      .filter(field => takes(field) && !jsonEquals(stored[field] ?? null, from[field] ?? null))
      .map(field => [field, from[field] ?? null]),
  );
  return {
    recordId: row.record_id,
    reported: differing(row.reported, next, () => true),
    accepted: row.kind_accepted ? differing(row.accepted, row.kind_accepted, () => true) : differing(row.accepted, next, accepts),
  };
}

/** The parts among `partIds` whose item a curator chose, read once their rows are locked: the run leaves those records too. */
async function chosenSince(client: PoolClient, partIds: readonly number[]): Promise<Set<number>> {
  if (partIds.length === 0) return new Set();
  const { rows } = await client.query<{ part_id: number }>(
    `SELECT DISTINCT chosen.experience_id AS part_id FROM ${MEMBERSHIPS} chosen
      WHERE chosen.experience_id = ANY($1::int[]) AND ${partChoiceSql('chosen')}`,
    [partIds],
  );
  return new Set(rows.map(row => row.part_id));
}

/** The reading of its item the record `alias` holds, `reported` or `accepted`, as the statement below reads it. */
const readingSql = (reading: 'reported' | 'accepted', alias = 'rec') => `jsonb_build_object(
                'image_url', ${alias}.${reading}_image_url, 'metadata.imageCredit', ${alias}.${reading}_image_credit,
                'subtitle', ${alias}.${reading}_subtitle, 'metadata.wikipediaUrl', ${alias}.${reading}_wikipedia_url,
                'metadata.website', ${alias}.${reading}_website)`;

/** What is accepted so far of the item of one offered line, by the line's place in what is offered. */
interface AcceptedOfLine {
  line: number;
  image_url: string | null;
  image_credit: ImageCredit | null;
  website: string | null;
}

/**
 * The contents as the site's parts keep them: a picture or a website already
 * accepted of the component's item stays while the item states it as equally
 * good (ADR-0341), the picture with its credit. What is accepted is the
 * component's record's, or a kind's record's where one reads the same item, whose
 * gate answers for both (`kindReadingOfItemSql`).
 */
async function keepingAccepted(client: PoolClient, siteId: number, contents: readonly ComponentContent[]): Promise<ComponentContent[]> {
  const { rows } = await client.query<AcceptedOfLine>(
    `SELECT DISTINCT ON (i.line) i.line::int AS line, held.*
       FROM unnest($2::text[], $3::int[]) WITH ORDINALITY AS i(ref, ordinal, line)
       JOIN ${MEMBERSHIPS} rec ON ${lineOfRecordSql('rec', 'i')}
       LEFT JOIN LATERAL ${kindReadingOfItemSql('rec', 'kind')} ON true
      CROSS JOIN LATERAL (
        SELECT CASE WHEN kind.id IS NULL THEN rec.accepted_image_url ELSE kind.accepted_image_url END AS image_url,
               CASE WHEN kind.id IS NULL THEN rec.accepted_image_credit ELSE kind.accepted_image_credit END AS image_credit,
               CASE WHEN kind.id IS NULL THEN rec.accepted_website ELSE kind.accepted_website END AS website) held
      WHERE rec.whole_id = $1 AND rec.source_id = ${COMPONENT_SOURCE_ID} AND ${partRecordSql('rec')} AND rec.missing_since IS NULL
      ORDER BY i.line, rec.id`,
    [siteId, contents.map(one => one.ref), contents.map(one => one.ordinal ?? null)],
  );
  const accepted = new Map(rows.map(row => [row.line, row]));
  return contents.map((one, index) => {
    const held = accepted.get(index + 1);
    if (!held) return one;
    const kept = keptValues(
      { imageUrl: one.imageUrl, website: one.websiteUrl }, one.stated, { imageUrl: held.image_url, imageCredit: held.image_credit, website: held.website },
    );
    return {
      ...one,
      ...(kept.imageUrl ? { imageUrl: kept.imageUrl, imageCredit: held.image_credit && creditNames(held.image_credit) ? held.image_credit : null } : {}),
      ...(kept.website ? { websiteUrl: kept.website } : {}),
    };
  });
}

/** The contents a run may write, as the statement below takes them. */
const writable = (contents: readonly ComponentContent[]) => contents.map(one => ({
  // A picture the run may not write is no picture (ADR-0043), and a credit
  // beside it would name the author of a frame that holds nothing.
  ...(one.imageUrl && isCommonsPictureUrl(one.imageUrl) ? one : { ...one, imageUrl: null, imageCredit: null }),
  // An article and a website are links a reader follows, so only a web address is one.
  articleUrl: one.articleUrl && isStorableHttpUrl(one.articleUrl) ? one.articleUrl : null,
  websiteUrl: one.websiteUrl && isStorableHttpUrl(one.websiteUrl) ? one.websiteUrl : null,
  websiteRead: one.websiteUrl !== undefined,
}));

/**
 * Write each component's picture, credit, subtitle, article and website on the site's
 * parts, each found by its line's record in the site (`lineOfRecordSql`).
 * Answers what it changed or held, in the run's contents record's vocabulary,
 * for the run to report with the lines it wrote.
 */
export async function writeComponentContents(
  experienceId: number,
  contents: readonly ComponentContent[],
  run: { sourceId: number; syncLogId: number | null },
): Promise<ContentItemChange[]> {
  if (contents.length === 0) return [];
  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN');
    const locked = await lockExperience(client, experienceId);
    if (!locked) {
      await client.query('ROLLBACK');
      return [];
    }
    const offered = writable(await keepingAccepted(client, experienceId, contents));
    const compared = await client.query<ContentRow>(
      `WITH incoming AS (
         SELECT * FROM unnest($2::text[], $3::text[], $4::text[], $5::text[], $7::text[], $8::int[], $9::text[], $10::text[], $11::text[], $12::bool[])
                    AS i(ref, image_url, credit, subtitle, article, ordinal, file_page, item, website, website_read)
       ),
       -- The credit a place already holds for each offered file. A credit is
       -- the file's, not the place's, so a part whose credit the run did not read
       -- takes it from here, one that names somebody first.
       credited AS (
         SELECT DISTINCT ON (holder.image_url) holder.image_url, holder.metadata -> 'imageCredit' AS credit
           FROM experiences holder
          WHERE holder.image_url IN (SELECT image_url FROM incoming) AND holder.metadata ? 'imageCredit'
            AND jsonb_typeof(holder.metadata -> 'imageCredit') = 'object'
          ORDER BY holder.image_url, (holder.metadata -> 'imageCredit' ->> 'license' IS NULL), holder.id
       )
       SELECT DISTINCT ON (part.id) part.id AS part_id, rec.id AS record_id, rec.reported_name AS name, rec.external_id AS external_ref,
              ${readingSql('reported')} AS reported, ${readingSql('accepted')} AS accepted,
              CASE WHEN kind.id IS NOT NULL THEN ${readingSql('accepted', 'kind')} END AS kind_accepted,
              part.curated_fields AS claims,
              -- A part in a kind that no source would stand behind keeps what it shows.
              CASE WHEN ${placeHoldsKindSql('part.id')} THEN COALESCE(shown.would, jsonb_build_object(
                'image_url', part.image_url, 'metadata.imageCredit', part.metadata -> 'imageCredit',
                'subtitle', part.subtitle, 'metadata.wikipediaUrl', part.metadata -> 'wikipediaUrl',
                'metadata.website', part.metadata -> 'website')) END AS would,
              ((SELECT requires_curation FROM experience_sources WHERE id = $6)
               AND ${membershipVisibleSql('rec')}) AS gated_visible,
              NULLIF(part.image_url, '') AS old_image,
              CASE WHEN jsonb_typeof(part.metadata -> 'imageCredit') = 'object' THEN part.metadata -> 'imageCredit' END AS old_credit,
              NULLIF(part.subtitle, '') AS old_subtitle,
              NULLIF(part.metadata ->> 'wikipediaUrl', '') AS old_article,
              NULLIF(part.metadata ->> 'website', '') AS old_website,
              i.image_url AS new_image, given.credit AS new_credit,
              i.subtitle AS new_subtitle, i.article AS new_article, site.website AS new_website
         FROM ${MEMBERSHIPS} rec
         JOIN incoming i ON ${lineOfRecordSql('rec', 'i')}
         JOIN experiences part ON part.id = rec.experience_id
         LEFT JOIN LATERAL ${kindReadingOfItemSql('rec', 'kind')} ON true
         -- The credit read for this file, else one a place holds for the same
         -- file, else its page: never a credit of another photograph.
         CROSS JOIN LATERAL (
           SELECT CASE WHEN i.image_url IS NULL THEN NULL
                       ELSE COALESCE(i.credit::jsonb, (SELECT c.credit FROM credited c WHERE c.image_url = i.image_url), i.file_page::jsonb) END AS credit) given
         -- An item whose website was not read is taken at what the record last reported of it.
         CROSS JOIN LATERAL (SELECT CASE WHEN i.website_read THEN i.website ELSE rec.reported_website END AS website) site
         -- What a part in a kind would show with the item's values accepted, or, where a
         -- kind's record reads the item, with what is accepted there.
         LEFT JOIN LATERAL (
           SELECT jsonb_build_object('image_url', s.image_url, 'metadata.imageCredit', s.image_credit,
                                     'subtitle', s.subtitle, 'metadata.wikipediaUrl', s.wikipedia_url, 'metadata.website', s.website) AS would
             FROM shown_reading(part.id, jsonb_populate_record(rec, CASE WHEN kind.id IS NULL THEN jsonb_build_object(
                    'reported_image_url', i.image_url, 'reported_subtitle', i.subtitle, 'reported_wikipedia_url', i.article,
                    'accepted_image_url', i.image_url, 'accepted_image_credit', given.credit,
                    'accepted_subtitle', i.subtitle, 'accepted_wikipedia_url', i.article,
                    'reported_website', site.website, 'accepted_website', site.website) ELSE '{}'::jsonb END)) s) shown ON true
        WHERE rec.whole_id = $1 AND rec.source_id = ${COMPONENT_SOURCE_ID} AND ${partRecordSql('rec')}
          AND rec.missing_since IS NULL
          AND NOT ${itemRefusedSql('rec.experience_id', 'i.item')}
          AND EXISTS (SELECT 1 FROM experience_parts poc
                       WHERE poc.part_id = part.id AND poc.whole_id = rec.whole_id AND poc.reason = 'component')
          -- A part whose item a curator chose (#1272, #1944) shows what that
          -- item gives it, written when it was chosen: the run's contents are
          -- read off the item its index resolves the reference to, which need
          -- not be that one. The part's picture, subtitle, article and website are one
          -- set whichever of its records in its sites carries the choice, so a
          -- choice on any of them keeps every site's run off them.
          AND NOT EXISTS (SELECT 1 FROM ${MEMBERSHIPS} chosen WHERE chosen.experience_id = part.id AND ${partChoiceSql('chosen')})
        ORDER BY part.id, rec.id`,
      [
        experienceId,
        offered.map(one => one.ref),
        offered.map(one => one.imageUrl),
        offered.map(one => (one.imageCredit ? JSON.stringify(one.imageCredit) : null)),
        offered.map(one => one.subtitle),
        run.sourceId,
        offered.map(one => one.articleUrl),
        offered.map(one => one.ordinal ?? null),
        offered.map(one => (one.imageUrl ? JSON.stringify(creditOnFilePage(one.imageUrl)) : null)),
        offered.map(one => one.item ?? null),
        offered.map(one => one.websiteUrl),
        offered.map(one => one.websiteRead),
      ],
    );
    const decided = compared.rows.map(row => {
      const { changes, write } = decide(row);
      return { row, changes, write, reading: readingOf(row, changes) };
    });
    const read = decided.filter(({ reading }) => Object.keys(reading.reported).length > 0 || Object.keys(reading.accepted).length > 0);
    // Every part written below, locked once and in id order, so the choices of an item read next are the committed ones.
    await lockPartRows(client, [...new Set([...read, ...decided.filter(({ write }) => Object.keys(write).length > 0)].map(({ row }) => row.part_id))]);
    const chosen = await chosenSince(client, read.map(({ row }) => row.part_id));
    // A choice another site's curator made since the read keeps the part as they left it, and its change unrecorded.
    const written = await writePartPlaceFields(
      client, locked.lock, decided.map(({ row, write }) => ({ partId: row.part_id, fields: write })), { unlessChosen: true },
    );
    await writeItemReadings(client, locked.lock, read.filter(({ row }) => !chosen.has(row.part_id)).map(({ reading }) => reading));
    const changed = decided
      .filter(({ row, write }) => !chosen.has(row.part_id) && (Object.keys(write).length === 0 || written.includes(row.part_id)))
      .map(({ row, changes }) => ({ item: { name: row.name, ref: row.external_ref }, fields: changes }))
      .filter(entry => entry.fields.length > 0);
    // A held field is a proposal the card finds through the object's pointer
    // (ADR-0037), set in the same transaction as the hold.
    const proposed = await proposeHeldParts(client, experienceId, run, changed);
    await client.query('COMMIT');
    return proposed;
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}
