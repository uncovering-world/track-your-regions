/**
 * The fields of a serial site's part that its component's item gives it: the
 * picture and its credit, the subtitle, the article and the website (ADR-0156
 * decision 3, #1426, #3650). They are the part row's own, as every place's are, and
 * this module is their one writer: the World Heritage run's content writer, a
 * confirmed or taken-back component item and a published held proposal all
 * write through it. So are the part's name and coordinate, which follow the
 * part's record of its list line (`followTheirRecords`), and a curator's name
 * for the part (`writePartPlaceFields`). The component's Wikidata item is the
 * part's record in World Heritage components (ADR-0156 decision 2), which this
 * module writes too (`writeRecordItems`); what the site's list says of each
 * line is written on that record by the site's run (`componentLineWriter.ts`).
 *
 * A write names the part, a place inside a whole the locked place is or shows
 * (`madeOfSql`): a part is answered for under its site's lock, or under its
 * own where it holds a kind of its own (`answeringPlaceOfSql`). A part a
 * curator or a Wikidata statement made takes a curator's correction of its
 * fields, as a component does, but only a component is named and placed for
 * its line (`partFollowsSql`), which is the list's.
 */

import type { PoolClient } from 'pg';
import { kindReadingOfItemSql } from './acceptedReadings.js';
import { claimedSql, withClaimSql, withoutClaimSql } from './claims.js';
import type { LockedExperience } from './experienceWriter.js';
import {
  MEMBERSHIPS, componentRecordSql, membershipVisibleSql, partChoiceSql, partRecordSql, placeHoldsKindSql, recordAnswererSql,
} from './membership.js';
import { madeOfSql } from './placeWholes.js';
import { OBJECT_LOCK } from './locks.js';
import { shownByPartsSql, standsOnGroundSql } from './readerPredicates.js';

/** A field of a part this module writes, named as a place's claim and a held proposal name it. */
export type PartField = 'image_url' | 'metadata.imageCredit' | 'subtitle' | 'metadata.wikipediaUrl' | 'metadata.website';

export const PART_FIELDS: ReadonlySet<string> = new Set<PartField>(
  ['image_url', 'metadata.imageCredit', 'subtitle', 'metadata.wikipediaUrl', 'metadata.website'],
);

export function isPartField(field: string): field is PartField {
  return PART_FIELDS.has(field);
}

/**
 * One part's write: the fields to set (null clears), a curator's name for the
 * part, and the claims to add or take off.
 */
interface PartFieldsWrite {
  fields: Partial<Record<PartField, unknown>>;
  name?: string;
  addClaims?: readonly string[];
  dropClaims?: readonly string[];
}

/** A part's write named by the part. */
export interface PartPlaceWrite extends PartFieldsWrite {
  partId: number;
}

/** What one part's write sets, `w` the row of the write and `e` the part: the one statement both keys share. */
const PART_FIELDS_SET = `name = COALESCE(w.fields ->> 'name', e.name),
            image_url = CASE WHEN w.fields ? 'image_url' THEN w.fields ->> 'image_url' ELSE e.image_url END,
            subtitle = CASE WHEN w.fields ? 'subtitle' THEN w.fields ->> 'subtitle' ELSE e.subtitle END,
            metadata = (CASE WHEN w.fields ? 'metadata.imageCredit' THEN
                               CASE WHEN jsonb_typeof(w.fields -> 'metadata.imageCredit') = 'object'
                                    THEN COALESCE(e.metadata, '{}'::jsonb) || jsonb_build_object('imageCredit', w.fields -> 'metadata.imageCredit')
                                    ELSE COALESCE(e.metadata, '{}'::jsonb) - 'imageCredit' END
                             WHEN w.fields ? 'image_url' THEN COALESCE(e.metadata, '{}'::jsonb) - 'imageCredit'
                             ELSE COALESCE(e.metadata, '{}'::jsonb) END)
                       - CASE WHEN w.fields ? 'metadata.wikipediaUrl' THEN 'wikipediaUrl' ELSE '' END
                       - CASE WHEN w.fields ? 'metadata.website' THEN 'website' ELSE '' END
                       || CASE WHEN jsonb_typeof(w.fields -> 'metadata.wikipediaUrl') = 'string'
                               THEN jsonb_build_object('wikipediaUrl', w.fields -> 'metadata.wikipediaUrl')
                               ELSE '{}'::jsonb END
                       || CASE WHEN jsonb_typeof(w.fields -> 'metadata.website') = 'string'
                               THEN jsonb_build_object('website', w.fields -> 'metadata.website')
                               ELSE '{}'::jsonb END,
            curated_fields = (SELECT COALESCE(array_agg(DISTINCT claim), '{}')
                                FROM (SELECT unnest(e.curated_fields) AS claim
                                      UNION SELECT unnest(w.add_claims)) claims
                               WHERE claim <> ALL(w.drop_claims)),
            -- Stamped as every writer of the table stamps it (ADR-0069).
            updated_at = NOW()`;

/** The writes that change something, as the json rows the statements read, each id under `column`. */
function partRows<W extends PartFieldsWrite>(writes: readonly W[], idOf: (write: W) => number, column: 'part_id') {
  return writes
    .filter(write => Object.keys(write.fields).length > 0 || write.name !== undefined
      || write.addClaims?.length || write.dropClaims?.length)
    .map(write => ({
      [column]: idOf(write),
      fields: {
        ...Object.fromEntries(Object.entries(write.fields).map(([field, value]) => [field, value ?? null])),
        ...(write.name === undefined ? {} : { name: write.name }),
      },
      add_claims: write.addClaims ?? [],
      drop_claims: write.dropClaims ?? [],
    }));
}

/**
 * Lock the rows of the parts `partIds`, in id order and in a statement of its
 * own, so the statement after it reads what a holder of one committed
 * (`db/locks.ts` § the snapshot): a curator's choice of a part's item, made
 * under another site's lock, and the run's write of the part's fields
 * serialise on the part's row.
 */
export async function lockPartRows(client: PoolClient, partIds: readonly number[]): Promise<void> {
  if (partIds.length === 0) return;
  await client.query(`SELECT id FROM experiences WHERE id = ANY($1::int[]) ORDER BY id ${OBJECT_LOCK}`, [partIds]);
}

/**
 * Write the fields of the parts named, each a place inside a whole the locked
 * place is or shows (`madeOfSql`), under that place's lock. A field left out
 * of `fields` is left as it is; a credit belongs to one photograph, so a
 * picture written without one drops the old one's. A part named for its
 * article is named anew once the article changes (`followTheirRecords`).
 * Of a part in a kind only the claims are written: it shows what the database
 * derives from what is accepted of its sources (`shown_reading()`, ADR-0287),
 * so its caller accepts the values on the part's record (`writeItemReadings`)
 * and the part follows.
 * With `unlessChosen`, the run's write, a part one of whose records holds a
 * curator's choice by the time the statement runs is left alone (#1944): the
 * choice was made under another site's lock, after the run read the part. The
 * parts' rows are locked first (`lockPartRows`), so a choice whose save holds
 * the row is committed before the write reads it.
 * Answers the parts written.
 */
export async function writePartPlaceFields(
  client: PoolClient,
  lock: LockedExperience,
  writes: readonly PartPlaceWrite[],
  { unlessChosen = false }: { unlessChosen?: boolean } = {},
): Promise<number[]> {
  const rows = partRows(writes, write => write.partId, 'part_id');
  if (rows.length === 0) return [];
  if (unlessChosen) await lockPartRows(client, rows.map(row => row.part_id as number));
  const result = await client.query<{ part_id: number }>(
    `WITH w AS (
       SELECT part_id, CASE WHEN ${placeHoldsKindSql('given.part_id')} THEN '{}'::jsonb ELSE fields END AS fields, add_claims, drop_claims
         FROM jsonb_to_recordset($2::jsonb)
                AS given(part_id int, fields jsonb, add_claims text[], drop_claims text[])
     )
     UPDATE experiences e
        SET ${PART_FIELDS_SET}
       FROM w
      WHERE e.id = w.part_id
        AND EXISTS (SELECT 1 FROM experience_parts of_whole WHERE of_whole.part_id = e.id)
        AND e.id = ANY(${madeOfSql('ARRAY[$1::int]')})
        ${unlessChosen ? `AND NOT EXISTS (SELECT 1 FROM ${MEMBERSHIPS} chosen WHERE chosen.experience_id = e.id AND ${partChoiceSql('chosen')})` : ''}
      RETURNING e.id AS part_id`,
    [lock.id, JSON.stringify(rows)],
  );
  const written = result.rows.map(row => row.part_id);
  if (written.length > 0) await followTheirRecords(client, lock, written);
  return written;
}

/** What a component's Wikidata item gives its part, by the part's fields; null where the item gives none. */
export type ItemReading = Partial<Record<PartField, unknown>>;

/** One component record's reading of its item: what the item gives now, and what of that is accepted (ADR-0287). A field left out stays as it is. */
export interface ItemReadingWrite {
  recordId: number;
  reported: ItemReading;
  accepted: ItemReading;
}

/** The record's column of each part field, after `reported_` and `accepted_`. */
const READING_COLUMN: Record<PartField, string> = {
  image_url: 'image_url', 'metadata.imageCredit': 'image_credit', subtitle: 'subtitle', 'metadata.wikipediaUrl': 'wikipedia_url',
  'metadata.website': 'website',
};

/**
 * What sets the reading columns of `rec` from the row `w` of the write.
 * Where a published record in a kind, `kind`, reads the item, what is accepted
 * there is what is accepted here (`kindReadingOfItemSql`).
 */
const READING_SET = (['reported', 'accepted'] as const).flatMap(reading => (Object.keys(READING_COLUMN) as PartField[]).map(field => {
  const column = `${reading}_${READING_COLUMN[field]}`;
  const value = field === 'metadata.imageCredit' ? `NULLIF(w.${reading} -> '${field}', 'null'::jsonb)` : `w.${reading} ->> '${field}'`;
  const decided = reading === 'accepted' ? `WHEN kind.id IS NOT NULL THEN kind.${column} ` : '';
  return `${column} = CASE ${decided}WHEN w.${reading} ? '${field}' THEN ${value} ELSE rec.${column} END`;
})).join(',\n            ');

/**
 * Write what the items of the component records named give their parts, on the
 * records (#3350): the part's own columns say what is shown, and these say
 * which source said it. A record of the part in another site takes the same
 * reading where it holds the same item, since the two read one thing
 * (ADR-0085). What is accepted is the kind's to say where a published record in
 * one reads the item. Under the lock of the site or of the part itself.
 */
export async function writeItemReadings(
  client: PoolClient, lock: LockedExperience, writes: readonly ItemReadingWrite[],
): Promise<void> {
  const rows = writes.filter(write => Object.keys(write.reported).length > 0 || Object.keys(write.accepted).length > 0);
  if (rows.length === 0) return;
  await client.query(
    `WITH w AS (
       SELECT * FROM jsonb_to_recordset($2::jsonb) AS w("recordId" int, reported jsonb, accepted jsonb)
     )
     UPDATE ${MEMBERSHIPS} rec
        SET ${READING_SET},
            updated_at = NOW()
       FROM w JOIN ${MEMBERSHIPS} own ON own.id = w."recordId"
            LEFT JOIN LATERAL ${kindReadingOfItemSql('own', 'kind')} ON true
      WHERE ${partRecordSql('own')} AND $1::int IN (own.whole_id, own.experience_id)
        AND ${partRecordSql('rec')} AND rec.experience_id = own.experience_id
        AND (rec.id = own.id OR rec.wikidata_items = own.wikidata_items)`,
    [lock.id, JSON.stringify(rows)],
  );
}

/**
 * The components whose record in a whole the filter `recordFilter` keeps, over
 * `rec`, as rows `(part_id, name, location)` of what each part is to hold
 * (ADR-0100, ADR-0156): the name the part is called for its line
 * (`component_part_name`: the list's name; where that names nothing, the
 * part's own article, in whatever language, then its site's name with the reference), named
 * apart from its site where the two read the same (`component_part_name_apart`:
 * "Białowieża Forest (Poland)" beside "Białowieża Forest (Belarus)", #2122),
 * unless a curator named the part (`name` in its claims); and where the line
 * puts it (`place_stands_at()`, ADR-0244: the line's coordinate, or on the
 * outline of its own the OpenStreetMap layer gives it, ADR-0242 decision 3),
 * unless a curator placed the part (`location` in its claims), or none for a
 * part shown by its own parts (ADR-0210) or standing on an outline or line of
 * its own, which its coordinate gives way to (`place_ground()`). The line is
 * its record's view (`reported_name`, `reported_location`), written by the
 * site's run behind the gate (ADR-0037), so a held rename names the part only
 * once it is published; a record the list no longer gives holds no view, and
 * its part keeps what it holds until a curator answers (ADR-0216). A part in
 * two sites follows the record a reader sees: listed before withdrawn,
 * published before unread, then the lower whole. A part that holds a kind of
 * its own names and places itself (#1250), so it has no row. The one statement
 * of what `followTheirRecords` writes and of whether the run's fast path has
 * anything to write (`partsBehindSql`).
 */
export function partFollowsSql(recordFilter: string): string {
  return `SELECT part.id AS part_id,
                 CASE WHEN ${claimedSql('part', 'name')} THEN part.name
                      ELSE COALESCE(component_part_name_apart(
                                      component_part_name(rec.reported_name, part.metadata->>'wikipediaUrl',
                                                          rec.external_id, whole.name),
                                      part.id, whole.id),
                                    part.name) END AS name,
                 CASE WHEN ${shownByPartsSql('part')} THEN NULL
                      WHEN ${claimedSql('part', 'location')} THEN part.location
                      WHEN ${standsOnGroundSql('part')} AND ground_is_own(part.shape, part.boundary, part.path, part.curated_fields, placed.point)
                        THEN NULL
                      ELSE placed.point END AS location
            FROM (SELECT DISTINCT ON (rec.experience_id) rec.experience_id, rec.whole_id, rec.external_id,
                         rec.reported_name, rec.reported_location
                    FROM ${MEMBERSHIPS} rec
                   WHERE ${partRecordSql('rec')} AND rec.reported_location IS NOT NULL AND ${recordFilter}
                     AND EXISTS (SELECT 1 FROM experience_parts wp
                                  WHERE wp.part_id = rec.experience_id AND wp.whole_id = rec.whole_id
                                    AND wp.reason = 'component')
                   ORDER BY rec.experience_id, rec.missing_since IS NULL DESC,
                            ${membershipVisibleSql('rec')} DESC, rec.whole_id) rec
            JOIN experiences part ON part.id = rec.experience_id
            JOIN experiences whole ON whole.id = rec.whole_id
            CROSS JOIN LATERAL place_stands_at(part.id, rec.reported_location, NULL) placed
           WHERE NOT ${placeHoldsKindSql('part.id')}`;
}

/** The parts of the site `$1` that are not yet what their record makes them (`partFollowsSql`): the run's fast path asks it. */
export function partsBehindSql(): string {
  return `SELECT 1 FROM (${partFollowsSql('rec.whole_id = $1')}) f
            JOIN experiences part ON part.id = f.part_id
           WHERE part.name IS DISTINCT FROM f.name OR part.location IS DISTINCT FROM f.location
           LIMIT 1`;
}

/**
 * Write each part's name and coordinate from its record (`partFollowsSql`),
 * under the lock of the place made of them: the parts `partIds`, or every part
 * the place is made of where it is null. Each writer of what a part is named
 * or placed for calls it after its write: the site's run, a published held
 * line, a new article, a curator's edit of a place, an outline the layer gives
 * a part and the undo of a merge. A site renamed another way renames a part
 * named by it at its next run, which reads the part as behind
 * (`partsBehindSql`).
 */
export async function followTheirRecords(
  client: PoolClient,
  lock: LockedExperience,
  partIds: readonly number[] | null,
): Promise<void> {
  const filter = `rec.experience_id = ANY(${madeOfSql('ARRAY[$1::int]')})
                  AND ($2::int[] IS NULL OR rec.experience_id = ANY($2::int[]))`;
  await client.query(
    `WITH f AS (${partFollowsSql(filter)})
     UPDATE experiences part
        SET name = f.name, location = f.location,
            -- Stamped as every writer of the table stamps it (ADR-0069).
            updated_at = NOW()
       FROM f
      WHERE part.id = f.part_id
        AND (part.name IS DISTINCT FROM f.name OR part.location IS DISTINCT FROM f.location)`,
    [lock.id, partIds],
  );
}

/**
 * A field a held proposal about a list line can carry, and so the only ones a
 * published held line writes: its name and coordinate, which are the line's
 * view on its record and which the part follows, and the picture, its credit,
 * the subtitle, the article and the website, which are the part's own (#1270, #1963, #3650,
 * ADR-0156 decision 3).
 */
export type HeldLineField = 'name' | 'location' | PartField;

/** The same list as a set: what the held-part plan accepts on a line (`publishHeldParts.ts`). */
export const HELD_LINE_FIELDS: ReadonlySet<string> = new Set<HeldLineField>(
  ['name', 'location', 'image_url', 'metadata.imageCredit', 'subtitle', 'metadata.wikipediaUrl', 'metadata.website'],
);

export function isHeldLineField(field: string): field is HeldLineField {
  return HELD_LINE_FIELDS.has(field);
}

/**
 * Write the held fields of one list line a gated run recorded rather than
 * wrote (ADR-0037), as `publishHeldParts.ts` planned them: the name and the
 * coordinate on the line's view, the part's record in the site the lock holds,
 * after which the part follows it (`followTheirRecords`); the rest on the part
 * itself, where it is in no kind, and on that record as its reading of the item.
 * Each is accepted there (ADR-0287), and a part in a kind follows that. A coordinate is `{ lon, lat }`, as the changeset records it. The
 * values arrive as data; anything outside the closed list is refused rather
 * than put into a statement.
 */
export async function writeHeldLineFields(
  client: PoolClient,
  lock: LockedExperience,
  recordId: number,
  fields: ReadonlyArray<{ field: HeldLineField; value: unknown }>,
): Promise<{ keptOut: HeldLineField[] }> {
  const ofPart: PartFieldsWrite['fields'] = {};
  let name: string | null = null;
  let at: { lon: number; lat: number } | null = null;
  for (const { field, value } of fields) {
    if (!isHeldLineField(field)) throw new Error(`A held line field this writer does not know: ${String(field)}`);
    if (field === 'name' && typeof value === 'string') name = value;
    else if (field === 'location' && isCoordinate(value)) at = value;
    else if (isPartField(field)) ofPart[field] = value;
  }
  const written = await client.query<{ part_id: number }>(
    `UPDATE ${MEMBERSHIPS} rec
        SET reported_name = COALESCE($3::text, rec.reported_name),
            reported_location = CASE WHEN $4::float8 IS NULL THEN rec.reported_location
                                     ELSE ST_SetSRID(ST_MakePoint($4::float8, $5::float8), 4326) END,
            accepted_name = COALESCE($3::text, rec.accepted_name),
            accepted_location = CASE WHEN $4::float8 IS NULL THEN rec.accepted_location
                                     ELSE ST_SetSRID(ST_MakePoint($4::float8, $5::float8), 4326) END,
            updated_at = NOW()
      WHERE rec.id = $1 AND rec.whole_id = $2 AND ${partRecordSql('rec')}
      RETURNING rec.experience_id AS part_id`,
    [recordId, lock.id, name, at?.lon ?? null, at?.lat ?? null],
  );
  const partId = written.rows[0]?.part_id;
  if (partId === undefined) return { keptOut: [] };
  // A held picture, subtitle, article or website is a run's write that waited: a curator's choice of the
  // part's item, made since, keeps it out as it keeps out the run's next one.
  const placed = Object.keys(ofPart).length > 0
    ? await writePartPlaceFields(client, lock, [{ partId, fields: ofPart }], { unlessChosen: true })
    : [];
  const reading = withItsCredit(ofPart);
  if (placed.includes(partId)) await writeItemReadings(client, lock, [{ recordId, reported: reading, accepted: reading }]);
  else await followTheirRecords(client, lock, [partId]);
  return { keptOut: placed.includes(partId) ? [] : Object.keys(ofPart) as HeldLineField[] };
}

/** A picture accepted without a credit is accepted with none, as the part writes it: a credit is one photograph's. */
const withItsCredit = (fields: ItemReading): ItemReading =>
  ('image_url' in fields ? { 'metadata.imageCredit': null, ...fields } : fields);

function isCoordinate(value: unknown): value is { lon: number; lat: number } {
  return typeof value === 'object' && value !== null
    && typeof (value as { lon?: unknown }).lon === 'number' && typeof (value as { lat?: unknown }).lat === 'number';
}

/** One component record's item: the item (null takes it off) and what becomes of a curator's claim on it. */
export interface RecordItemWrite {
  recordId: number;
  item: string | null;
  claim: 'add' | 'drop';
}

/**
 * Write the component's Wikidata item on its record of World Heritage
 * components (a part's in its site, or a site's of its own line, ADR-0200),
 * with a curator's claim on it, under the lock of the place the record answers
 * under (`recordAnswererSql`): a curator's confirmation of a candidate and its
 * take-back. Answers the records written; a record the locked place does not
 * answer for is not written.
 */
export async function writeRecordItems(
  client: PoolClient,
  lock: LockedExperience,
  writes: readonly RecordItemWrite[],
): Promise<number[]> {
  if (writes.length === 0) return [];
  const result = await client.query<{ id: number }>(
    `WITH w AS (
       SELECT * FROM jsonb_to_recordset($2::jsonb) AS w("recordId" int, item text, claim text)
     )
     UPDATE ${MEMBERSHIPS} rec
        SET wikidata_items = CASE WHEN w.item IS NULL THEN NULL ELSE ARRAY[w.item] END,
            curated_fields = CASE w.claim
                               WHEN 'add' THEN ${withClaimSql('rec', 'wikidata_items')}
                               ELSE ${withoutClaimSql('rec', 'wikidata_items')} END,
            updated_at = NOW()
       FROM w
      WHERE rec.id = w."recordId" AND ${componentRecordSql('rec')} AND ${recordAnswererSql('rec')} = $1
      RETURNING rec.id`,
    [lock.id, JSON.stringify(writes)],
  );
  return result.rows.map(row => row.id);
}
