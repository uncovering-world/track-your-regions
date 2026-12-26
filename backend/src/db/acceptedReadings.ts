/**
 * What of a source's view of a place is accepted (ADR-0287): the `accepted_*`
 * columns of a record in a kind, beside the `reported_*` ones its source's run
 * writes. A reading is accepted when the run that brings it is not held at the
 * gate, or when a curator accepts it; a held one leaves the accepted reading as
 * it was.
 *
 * Records of one place under one Wikidata item read one thing (ADR-0085), so
 * a reading accepted on one is written on all of them: Shanti Stupa in
 * Pokhara, a place of worship and a tower by the item Q13186128, has one
 * accepted picture. Every writer of a record in a kind goes through here: the
 * run's upsert (`acceptedOnRun.ts` says which fields), the curator's
 * publication, acceptance and choice of a source, and the picture repairs. A
 * record in a whole accepts by its own hold, in the statement that writes its
 * view (`componentLineWriter.ts`, `partFieldsWriter.ts`, `castWriter.ts`).
 *
 * What a part's item gives it is the exception (`ITEM_COLUMNS`): where a
 * published record in a kind reads the same item, that record's gate is the one
 * a curator answers, and the component's record holds what is accepted there.
 * Karnak is a part of Ancient Thebes and a place in Archaeology by one item: an
 * article Archaeology holds is not accepted by the World Heritage run. An
 * acceptance here is written on the component's record in the same statement.
 *
 * What a place in a kind shows is derived from these columns by trigger
 * (`shown_reading()`, `db/init/17-shown-values.sql`), so an acceptance is what
 * changes the shown value.
 */

import type { PoolClient } from 'pg';
import type { LockedExperience } from './experienceWriter.js';
import { MEMBERSHIPS, kindRecordSql, membershipAdmittedSql, membershipVisibleSql, partRecordSql } from './membership.js';
import { SHOWN_FIELDS, type ShownField } from './sourceViews.js';

/** A field with an accepted reading: one the sources' order shows, or the credit of its picture alone, read again for the same file. */
export type AcceptedField = ShownField | 'imageCredit';

/** The metadata key a shown field is kept under, whose change is filed as `metadata.<key>`. */
const IN_METADATA: readonly ShownField[] = ['wikipediaUrl', 'website'];

/** The accepted reading behind each field of a change set that a record holds one of. */
const CHANGED_AS: ReadonlyMap<string, AcceptedField> = new Map<string, AcceptedField>([
  ...SHOWN_FIELDS.map((field): [string, AcceptedField] => [IN_METADATA.includes(field) ? `metadata.${field}` : field, field]),
  ['metadata.imageCredit', 'imageCredit'],
]);

/** The accepted readings a change set's fields are about; a field no record holds is about none. */
export function acceptedFieldsOf(changeFields: readonly string[]): AcceptedField[] {
  return changeFields.flatMap(field => CHANGED_AS.get(field) ?? []);
}

const ACCEPTED_COLUMNS = [
  'accepted_name', 'accepted_subtitle', 'accepted_image_url', 'accepted_image_credit', 'accepted_location', 'accepted_wikipedia_url',
  'accepted_website', 'accepted_makers',
] as const;

/** The accepted columns a part's Wikidata item gives, which a component's record holds beside the list's name and coordinate. */
const ITEM_COLUMNS = ['accepted_subtitle', 'accepted_image_url', 'accepted_image_credit', 'accepted_wikipedia_url', 'accepted_website'] as const;

const itemColumnsOf = (alias: string): string => ITEM_COLUMNS.map(column => `${alias}.${column}`).join(', ');

/** The record `alias` in a kind is published, admitted, and holds a run's reading. */
const readAndPublished = (alias: string): string =>
  `${kindRecordSql(alias)} AND ${membershipVisibleSql(alias)} AND ${membershipAdmittedSql(alias)} AND ${alias}.reported_name IS NOT NULL`;

/**
 * The published record in a kind that reads the item of the component's record
 * `component`, as a lateral join's row under `alias`: its id and what is
 * accepted there of what the item gives. No row where the part has none, and
 * the component's record accepts by its own site's hold.
 */
export function kindReadingOfItemSql(component: string, alias: string): string {
  return `(SELECT same.id, ${itemColumnsOf('same')} FROM ${MEMBERSHIPS} same
            WHERE same.experience_id = ${component}.experience_id AND ${readAndPublished('same')}
              AND same.external_id = ANY(${component}.wikidata_items)
            ORDER BY same.id LIMIT 1) ${alias}`;
}

/** The accepted readings of `alias`, in the order `ACCEPTED_COLUMNS` names them, a column of `instead` as it spells it. */
const acceptedOf = (alias: string, instead: Partial<Record<(typeof ACCEPTED_COLUMNS)[number], string>> = {}): string =>
  ACCEPTED_COLUMNS.map(column => instead[column] ?? `${alias}.${column}`).join(', ');

/** `rec` is `own`, or another record in a kind that reads the same item of the place. */
const sameReading = (rec: string, own: string): string =>
  `${rec}.experience_id = ${own}.experience_id AND ${kindRecordSql(rec)} AND ${rec}.external_id = ${own}.external_id`;

/**
 * Accept what the record `recordId` of the locked place reports of `fields`,
 * on it and on every record reading the same item. A picture is accepted with
 * its credit, and a credit alone only beside the picture already accepted.
 * `fallback` is the credit the caller read from Commons for the picture its
 * `url` names, taken where the view recorded none. A part's component records
 * of the same item follow. A source that reads no makers accepts none, and the same
 * makers stay in the order accepted before (`makers_in_kept_order()`). Nothing is written where nothing differs, the common
 * pass of a run.
 */
export async function acceptReadings(
  client: Pick<PoolClient, 'query'>,
  lock: LockedExperience,
  recordId: number,
  fields: readonly AcceptedField[],
  fallback: { url: string; credit: unknown } | null = null,
): Promise<void> {
  if (fields.length === 0) return;
  const takes = (field: AcceptedField) => `'${field}' = ANY($3::text[])`;
  await client.query(
    `WITH reading AS (
       SELECT rec.id, rec.external_id, ${readAndPublished('rec')} AS published,
              CASE WHEN ${takes('name')} THEN own.reported_name ELSE rec.accepted_name END AS accepted_name,
              CASE WHEN ${takes('subtitle')} THEN own.reported_subtitle ELSE rec.accepted_subtitle END AS accepted_subtitle,
              CASE WHEN ${takes('imageUrl')} THEN own.reported_image_url ELSE rec.accepted_image_url END AS accepted_image_url,
              CASE WHEN ${takes('imageUrl')}
                     OR (${takes('imageCredit')} AND rec.accepted_image_url = own.reported_image_url)
                   THEN COALESCE(own.reported_image_credit, CASE WHEN own.reported_image_url = $5::text THEN $4::jsonb END)
                   ELSE rec.accepted_image_credit END AS accepted_image_credit,
              CASE WHEN ${takes('location')} THEN own.reported_location ELSE rec.accepted_location END AS accepted_location,
              CASE WHEN ${takes('wikipediaUrl')} THEN own.reported_wikipedia_url ELSE rec.accepted_wikipedia_url END
                AS accepted_wikipedia_url,
              CASE WHEN ${takes('website')} THEN own.reported_website ELSE rec.accepted_website END AS accepted_website,
              CASE WHEN ${takes('makers')} AND own.reported_makers IS NOT NULL
                   THEN makers_in_kept_order(own.reported_makers, rec.accepted_makers) ELSE rec.accepted_makers END AS accepted_makers
         FROM ${MEMBERSHIPS} own
         JOIN ${MEMBERSHIPS} rec ON ${sameReading('rec', 'own')}
        WHERE own.id = $2 AND own.experience_id = $1 AND ${kindRecordSql('own')}
     ), component AS (
       UPDATE ${MEMBERSHIPS} part
          SET (${ITEM_COLUMNS.join(', ')}) = (${itemColumnsOf('answered')}), updated_at = NOW()
         FROM (SELECT * FROM reading WHERE published ORDER BY id LIMIT 1) answered
        WHERE part.experience_id = $1 AND ${partRecordSql('part')} AND answered.external_id = ANY(part.wikidata_items)
          AND (${itemColumnsOf('part')}) IS DISTINCT FROM (${itemColumnsOf('answered')})
     )
     UPDATE ${MEMBERSHIPS} rec
        SET (${ACCEPTED_COLUMNS.join(', ')}) = (${acceptedOf('reading')}), updated_at = NOW()
       FROM reading
      WHERE rec.id = reading.id AND (${acceptedOf('rec')}) IS DISTINCT FROM (${acceptedOf('reading')})`,
    [lock.id, recordId, fields, fallback?.credit ? JSON.stringify(fallback.credit) : null, fallback?.url ?? null],
  );
}

/**
 * Accept the name a curator's correction makes of a place (`followLives`), on
 * the record of the source that would make the same: a corrected life renames
 * "Franz Kafka: lived here" to what he did there, and the correction is the
 * acceptance. What the source reports stays its next run's to write.
 */
export async function acceptMadeName(
  client: Pick<PoolClient, 'query'>, lock: LockedExperience, sourceId: number, name: string,
): Promise<void> {
  await client.query(
    `UPDATE ${MEMBERSHIPS} rec SET accepted_name = $3, updated_at = NOW()
      WHERE rec.experience_id = $1 AND rec.source_id = $2 AND ${kindRecordSql('rec')} AND rec.accepted_name IS DISTINCT FROM $3`,
    [lock.id, sourceId, name],
  );
}

/**
 * Take what is accepted already of the record's item, where another published
 * record of the place reads it, but for the makers where that record's source
 * read none: the record's own then stand. Answers whether one does.
 */
export async function takeAcceptedOfItem(
  client: Pick<PoolClient, 'query'>, lock: LockedExperience, recordId: number,
): Promise<boolean> {
  const taken = await client.query(
    `WITH read_before AS (
       SELECT own.id, ${acceptedOf('twin', { accepted_makers: 'CASE WHEN twin.reported_makers IS NULL THEN COALESCE(twin.accepted_makers, own.reported_makers, own.accepted_makers) ELSE twin.accepted_makers END AS accepted_makers' })}
         FROM ${MEMBERSHIPS} own
         JOIN ${MEMBERSHIPS} twin ON ${sameReading('twin', 'own')} AND twin.id <> own.id
                                 AND ${readAndPublished('twin')}
        WHERE own.id = $2 AND own.experience_id = $1 AND ${kindRecordSql('own')}
        ORDER BY twin.id
        LIMIT 1
     )
     UPDATE ${MEMBERSHIPS} rec
        SET (${ACCEPTED_COLUMNS.join(', ')}) = (${acceptedOf('read_before')}), updated_at = NOW()
       FROM read_before
      WHERE rec.id = read_before.id
      RETURNING rec.id`,
    [lock.id, recordId],
  );
  return (taken.rowCount ?? 0) > 0;
}

/**
 * Accept a record a curator publishes: everything its source reports, or, where
 * another published record of the place reads the same item, what is accepted of
 * that item already (`takeAcceptedOfItem`). A question open about the item is not
 * answered by publishing it in a second kind.
 */
export async function acceptPublishedRecord(
  client: Pick<PoolClient, 'query'>, lock: LockedExperience, recordId: number,
): Promise<void> {
  if (!await takeAcceptedOfItem(client, lock, recordId)) await acceptReadings(client, lock, recordId, SHOWN_FIELDS);
}
