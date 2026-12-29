/**
 * The curator's writes to `treasures` and `experience_treasures` — a venue's
 * works and their links to it — under the venue's lock (ADR-0069, #1072).
 *
 * The tables' writers are a closed list the backend lint names
 * (`WORK_WRITE_RULES`): this module, the run's treasure writer and link
 * reconciliation (`services/sync/museum/treasureWriter.ts`,
 * `services/sync/museum/linkWithdrawal.ts`), and the seed. Every write here
 * takes the venue's `LockedExperience`, so **the object first, then its works**
 * — `db/locks.ts`'s order — is a property of the types, as it is for points.
 *
 * **A write names the venue.** A link is the venue's own row, so a link write
 * says `experience_id = lock.id`. A work is not: it is one row for every venue
 * that holds it (ADR-0025 decision 2), so a write to it goes through a link of
 * `lock.id`, and a token for one venue cannot be spent on a work that venue does
 * not hold.
 *
 * **A work's own lock.** Because a work is shared, two curators correcting it
 * from two venues hold two different venue locks, and the venue lock does not
 * serialise them. The work row's own `FOR UPDATE` does, taken after the venue:
 * `lockWork` for a correction, `lockPart` (`publishHeldParts.ts`) for a held
 * field. Every such transaction takes a venue first and its works second, so a
 * transaction on one work cannot wait for another in the opposite order. A
 * publish touches several, and a work is one row for every venue that holds it,
 * so two venues sharing two works could take them in opposite orders and
 * deadlock. So a publish takes every work it will write in one statement,
 * `lockWorksToPublish`, in ascending id, before it writes or locks any of them
 * one by one (#1095): whichever publish reaches a shared work first holds it,
 * and the other waits instead of holding the next. `publishContents` takes the
 * pending works so, for every caller; `publishUnderLock` takes them together
 * with the held works first, since it locks those one by one before.
 *
 * The statements and the reasoning that belongs to them live here; whether to
 * issue them — the verdict, the publication, the correction — stays with the
 * handler that decided it.
 */

import type { PoolClient } from 'pg';
import type { LockedExperience } from '../../db/experienceWriter.js';
import { heldLinkPeriodsOf, hereBy, writeLinkPeriods, type HeldLinkPeriods, type LinkPeriod } from '../../db/linkPeriodsWriter.js';
import { CURATOR_SOURCE_ID } from '../../db/membership.js';
import { placedLinkSql } from '../../db/readerPredicates.js';
import { ICONIC_SITELINKS } from '../../services/sync/museum/tier1.js';
import { MADE_COLUMNS, madeBinds, madeJsonSql, madeParams } from '../../db/workColumns.js';
import { jsonEquals } from '@tyr/shared/equality';
import type { CurationState } from '@tyr/shared/lifecycle';
import type { MadeDate } from '@tyr/shared/lifetime';
import { linkAnsweredBySql, linkNotRefusedSql, unreadLinkSql } from './waitingCounts.js';

/** `AND <column> = ANY($2)` where the caller named works, nothing where it meant all of them. */
/**
 * The links a statement over a venue's works reaches: the named works, and
 * the links one membership's answer reaches (`linkAnsweredBySql`, #1290)
 * where the caller answers for one. `$1` is the venue's id; `link` is the
 * alias of `experience_treasures` in the statement.
 */
function namedWorks(
  column: string, treasureIds: readonly number[] | undefined, membershipId?: number, link = 'et',
): { sql: string; params: unknown[] } {
  const params: unknown[] = [];
  let sql = '';
  if (treasureIds !== undefined) {
    params.push(treasureIds);
    sql += ` AND ${column} = ANY($${params.length + 1}::int[])`;
  }
  if (membershipId !== undefined) {
    params.push(membershipId);
    const bound = `$${params.length + 1}::int`;
    sql += ` AND ${linkAnsweredBySql(link, bound)}`;
  }
  return { sql, params };
}

/** The works a publish at the venue will write, for `lockWorksToPublish`. */
export interface WorksToPublish {
  /** The `external_id`s of the works the held record changes. */
  heldRefs: readonly string[];
  /** The pending works behind the venue's offered links — the named ones, or all, through one membership where the publish answers for one (#1290) — or null where this publish leaves them. */
  pending: { treasureIds?: readonly number[]; membershipId?: number } | null;
}

/**
 * Lock every work a publish at the venue will write, in ascending id, in one
 * statement, before any of them is written (#1095).
 *
 * The set is the held works and the pending works together, since a publish
 * writes both: a held work may also be pending, and two venues' publishes must
 * meet their shared works in the same order whichever pass writes them. The
 * held works' own `FOR UPDATE` in `lockPart` and the pending ones' UPDATE then
 * find the rows already this transaction's.
 */
export async function lockWorksToPublish(
  client: PoolClient, lock: LockedExperience, works: WorksToPublish,
): Promise<void> {
  if (works.heldRefs.length === 0 && works.pending === null) return;
  const params: unknown[] = [lock.id, works.heldRefs];
  let pendingSql = 'false';
  if (works.pending !== null) {
    let named = '';
    if (works.pending.treasureIds !== undefined) {
      params.push(works.pending.treasureIds);
      named = `AND et.treasure_id = ANY($${params.length}::int[])`;
    }
    if (works.pending.membershipId !== undefined) {
      params.push(works.pending.membershipId);
      const bound = `$${params.length}::int`;
      named += ` AND ${linkAnsweredBySql('et', bound)}`;
    }
    pendingSql = `t.curation_state = 'pending' AND EXISTS (
          SELECT 1 FROM experience_treasures et
           WHERE et.treasure_id = t.id AND et.experience_id = $1
             AND ${placedLinkSql('et')} AND ${linkNotRefusedSql('et')}
             ${named}
        )`;
  }
  await client.query(
    `SELECT t.id FROM treasures t
      WHERE (t.external_id = ANY($2::text[])
             AND EXISTS (SELECT 1 FROM experience_treasures et WHERE et.treasure_id = t.id AND et.experience_id = $1))
         OR (${pendingSql})
      ORDER BY t.id
      FOR UPDATE`,
    params,
  );
}

/**
 * Publish the venue's unread offered links — the named works', or all of them.
 * Answers how many.
 *
 * Only a link the source still places here (ADR-0044): a withdrawn link is
 * shown to nobody, so publishing it looks harmless until the run that places
 * the work here again clears `missing_since` and leaves the state this wrote —
 * a work back on the wall marked as one a curator passed, having been on no
 * card.
 */
export async function publishUnreadLinks(
  client: PoolClient, lock: LockedExperience, treasureIds?: readonly number[], membershipId?: number,
): Promise<number> {
  const named = namedWorks('treasure_id', treasureIds, membershipId, 'experience_treasures');
  const links = await client.query(
    `UPDATE experience_treasures SET curation_state = 'verified'
      WHERE experience_id = $1 AND curation_state = 'pending'
        AND ${linkNotRefusedSql('experience_treasures')}
        AND ${placedLinkSql('experience_treasures')}
      ${named.sql}`,
    [lock.id, ...named.params],
  );
  return links.rowCount ?? 0;
}

/**
 * Publish the works behind the venue's offered links — the named ones, or all
 * of them. Answers how many.
 *
 * Scoped through this venue's own links, so a request cannot publish a work by
 * naming an id that has nothing to do with the venue the caller's scope was
 * checked against — and through its *offered* links, since a work whose only
 * link here is withdrawn is not on show here, and this card is not the one
 * that should pass it.
 */
export async function publishUnreadWorks(
  client: PoolClient, lock: LockedExperience, treasureIds?: readonly number[], membershipId?: number,
): Promise<number> {
  const named = namedWorks('et.treasure_id', treasureIds, membershipId);
  const works = await client.query(
    `UPDATE treasures SET curation_state = 'verified', updated_at = NOW()
      WHERE curation_state = 'pending'
        AND EXISTS (
          SELECT 1 FROM experience_treasures et
           WHERE et.treasure_id = treasures.id AND et.experience_id = $1
             AND ${placedLinkSql('et')} AND ${linkNotRefusedSql('et')}
             ${named.sql}
        )`,
    [lock.id, ...named.params],
  );
  return works.rowCount ?? 0;
}

/**
 * Mark the venue's unread offered links refused — the named works', or all of
 * them. Answers how many.
 *
 * The mark is on the link, not the work: "not this work here" is the link's
 * axis, and the work stays askable at every other venue that holds it. The join
 * is one row per link, so the UPDATE writes each link once.
 *
 * The link's own state goes to `pending` with the mark. A link is unread on
 * either axis (ADR-0025 decision 2), so one whose own state is `auto` can be
 * refused here because its *work* is pending — and the work is one row for
 * every venue, published from whichever venue passes it first. Readers hide a
 * link by `<> 'pending'` on both axes and never read the mark, so a refused
 * link left `auto` would surface the day the work is published elsewhere.
 * Pending says what is true — nobody passed this work *here* — and keeps the
 * one reader word the mark relies on.
 */
export async function markUnreadLinksRefused(
  client: PoolClient, lock: LockedExperience, treasureIds?: readonly number[], membershipId?: number,
): Promise<number[]> {
  const named = namedWorks('et.treasure_id', treasureIds, membershipId);
  const links = await client.query<{ treasure_id: number }>(
    `UPDATE experience_treasures et SET refused_at = NOW(), curation_state = 'pending'
       FROM treasures t
      WHERE t.id = et.treasure_id AND et.experience_id = $1
        AND ${unreadLinkSql('et', 't')} AND ${placedLinkSql('et')}
      ${named.sql}
      RETURNING et.treasure_id`,
    [lock.id, ...named.params],
  );
  return links.rows.map((row) => row.treasure_id);
}

/**
 * Clear the refusal on the venue's turned-down links — the named works', or all
 * of them — and say which works.
 *
 * The mark alone. A withdrawn link has no card of its own either, so an offered
 * term would strand it. `curation_state` is deliberately not written: the
 * refusal set the link `pending`, and that is what "nobody passed this work
 * here" means. The work's own axis is not this act's to decide.
 */
export async function restoreRefusedLinks(
  client: PoolClient, lock: LockedExperience, treasureIds?: readonly number[], membershipId?: number,
): Promise<number[]> {
  const named = namedWorks('et.treasure_id', treasureIds, membershipId);
  const links = await client.query<{ treasure_id: number }>(
    `UPDATE experience_treasures et SET refused_at = NULL
      WHERE et.experience_id = $1 AND et.refused_at IS NOT NULL
      ${named.sql}
      RETURNING et.treasure_id`,
    [lock.id, ...named.params],
  );
  return links.rows.map(row => row.treasure_id);
}

/** A work's correctable columns, as they stand. */
export interface StoredWork {
  name: string;
  artists: string[];
  attributed_artists: string[];
  /** When it was made, as `madeJsonSql` builds it. */
  made: MadeDate | null;
  image_url: string | null;
  curated_fields: string[];
}

/**
 * Lock a work the venue offers, and read what a correction reads: the claim set
 * it adds to and the values the trail reports as `old`. Null where the venue no
 * longer offers the work.
 *
 * The work row's own lock, after the venue's (the module docblock says why a
 * shared row needs one). The link is read in the same statement, which starts
 * after the venue lock was granted in the one before it, so a withdrawal — the
 * run's link reconciliation takes the venue first too — cannot land between
 * the read and the write.
 */
export async function lockWork(
  client: PoolClient, lock: LockedExperience, treasureId: number,
): Promise<StoredWork | null> {
  const locked = await client.query(
    `SELECT name, artists, attributed_artists, ${madeJsonSql('t')} AS made, image_url, curated_fields FROM treasures t
      WHERE t.id = $1
        AND EXISTS (
          SELECT 1 FROM experience_treasures et
           WHERE et.treasure_id = t.id AND et.experience_id = $2 AND ${placedLinkSql('et')}
        )
      FOR UPDATE`,
    [treasureId, lock.id],
  );
  return (locked.rows[0] as StoredWork | undefined) ?? null;
}

/** A work's makers as they are written: the whole list, and the names of it held by attribution (ADR-0320). */
export interface HeldMakers { artists: string[]; attributed: string[] }

/** What a museum's link says of the copy of a print it holds (#1733), read before a curator corrects its picture (#3823). */
export interface StoredCopy { copy_image_url: string | null; copy_curated: boolean }

/** The venue's copy of a work `lockWork` locked; null where the work is no print or cast that several museums hold. */
export async function lockCopy(client: PoolClient, lock: LockedExperience, treasureId: number): Promise<StoredCopy | null> {
  const { rows } = await client.query<StoredCopy>(
    `SELECT copy_image_url, copy_curated FROM experience_treasures
      WHERE experience_id = $1 AND treasure_id = $2 AND holds_copy FOR UPDATE`,
    [lock.id, treasureId],
  );
  return rows[0] ?? null;
}

/** Write the picture of this museum's own copy, null for none, with whose it is, and whether a curator holds it. */
export async function correctCopy(
  client: PoolClient, lock: LockedExperience, treasureId: number, copy: { picture: string | null; credit: unknown; curated: boolean },
): Promise<void> {
  await client.query(
    `UPDATE experience_treasures SET copy_image_url = $3, copy_image_credit = $4::jsonb, copy_curated = $5
      WHERE experience_id = $1 AND treasure_id = $2`,
    [lock.id, treasureId, copy.picture, copy.picture && copy.credit ? JSON.stringify(copy.credit) : null, copy.curated],
  );
}

/** What a curator's correction changes: each field absent where the request left it alone. */
export interface WorkCorrection {
  name?: string;
  /** The makers, and the names among them held by attribution (ADR-0320). */
  makers?: HeldMakers;
  /** When it was made, as precisely as the curator knows it; `null` for unknown. */
  made?: MadeDate | null;
  /** The new picture, `null` for removing it. */
  picture?: string | null;
  /** The photograph's credit, written with the picture; `null` for none. */
  credit: unknown;
  /** The work's whole claim set after this correction. */
  curatedFields: readonly string[];
}

/** Write a curator's correction to a work the venue offers, locked by `lockWork`. */
export async function correctWork(
  client: PoolClient, lock: LockedExperience, treasureId: number, change: WorkCorrection,
): Promise<void> {
  const binds = madeBinds(11);
  await client.query(
    `UPDATE treasures
        SET name = COALESCE($2, name),
            -- Not COALESCE: an empty list is a value a curator can mean — "the
            -- source names a maker and nobody knows who made this" — and
            -- COALESCE cannot tell it from "leave this alone". The boolean says
            -- which of the two the request was.
            artists = CASE WHEN $3::boolean THEN $4::varchar(500)[] ELSE artists END,
            attributed_artists = CASE WHEN $3::boolean THEN $21::varchar(500)[] ELSE attributed_artists END,
            -- When it was made: its first date and its last move together, as one claim.
            ${MADE_COLUMNS.map((column, i) => `${column} = CASE WHEN $5::boolean THEN ${binds[i]} ELSE ${column} END`).join(',\n            ')},
            image_url = CASE WHEN $8::boolean THEN $9::varchar(1000) ELSE image_url END,
            -- The credit moves in the same statement as the photograph it
            -- belongs to, so no moment exists in which the row holds one
            -- picture and another photographer's name. Merged rather than
            -- assigned: the metadata column is the run's too, and this edit
            -- answers for one key of it.
            metadata = CASE WHEN $8::boolean
                            THEN COALESCE(metadata, '{}'::jsonb) || $10::jsonb
                            ELSE metadata END,
            curated_fields = $7::varchar[],
            -- Stamped by hand, as every writer of this table does: there is no
            -- trigger, and a row whose value changed without its timestamp
            -- moving is one nothing downstream can tell has changed.
            updated_at = NOW()
      WHERE id = $1
        AND EXISTS (SELECT 1 FROM experience_treasures et WHERE et.treasure_id = $1 AND et.experience_id = $6)`,
    [treasureId, change.name ?? null,
      change.makers !== undefined, change.makers?.artists ?? [],
      change.made !== undefined, lock.id,
      change.curatedFields,
      change.picture !== undefined, change.picture ?? null,
      JSON.stringify({ imageCredit: change.credit }),
      ...madeParams(change.made ?? null), change.makers?.attributed ?? []],
  );
}

/** A work field a held proposal can carry, and so the only ones a published held work writes. */
export type HeldWorkField = 'name' | 'artists' | 'made' | 'image_url' | 'metadata.imageCredit';

/**
 * The same list as a set: what the held-part plan accepts on a work
 * (`publishHeldParts.ts`) is what this writer can write, stated once.
 */
export const HELD_WORK_FIELDS: ReadonlySet<string> = new Set<HeldWorkField>(
  ['name', 'artists', 'made', 'image_url', 'metadata.imageCredit'],
);

export function isHeldWorkField(field: string): field is HeldWorkField {
  return HELD_WORK_FIELDS.has(field);
}

/**
 * Write the held fields of one work a gated run recorded rather than wrote
 * (ADR-0037), as `publishHeldParts.ts` planned them. The row is locked by
 * `lockPart` already.
 *
 * The values arrive as data; the assignments are built here from the closed
 * list of fields, and anything else is refused rather than put into the
 * statement.
 */
export async function writeHeldWorkFields(
  client: PoolClient,
  lock: LockedExperience,
  treasureId: number,
  fields: ReadonlyArray<{ field: HeldWorkField; value: unknown }>,
): Promise<void> {
  if (fields.length === 0) return;
  const params: unknown[] = [treasureId, lock.id];
  const bind = (value: unknown) => `$${params.push(value)}`;
  const assignments = fields.map(({ field, value }) => {
    if (field === 'metadata.imageCredit') {
      // Absent and null are one case, as they are for the object's credit: the
      // key goes rather than being written as a jsonb null nothing reads.
      return value == null
        ? `metadata = COALESCE(metadata, '{}'::jsonb) - 'imageCredit'`
        : `metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('imageCredit', ${bind(JSON.stringify(value))}::jsonb)`;
    }
    if (!isHeldWorkField(field)) throw new Error(`A held work field this writer does not know: ${String(field)}`);
    // When it was made is written whole, its first date and its last, from what the run proposed.
    if (field === 'made') {
      const made = madeParams(value as MadeDate | null);
      return MADE_COLUMNS.map((column, i) => `${column} = ${bind(made[i])}`).join(', ');
    }
    // The makers and the marks on them are one answer (ADR-0320).
    if (field === 'artists') {
      const { artists, attributed } = value as HeldMakers;
      return `artists = ${bind(artists)}, attributed_artists = ${bind(attributed)}`;
    }
    // The column is the field's own name, and Postgres infers each parameter's
    // type from the column it is assigned to.
    return `${field} = ${bind(value)}`;
  });
  // `treasures` has `updated_at` where the location table does not, and a row
  // whose value changed without its timestamp moving is one nothing downstream
  // can tell has changed.
  assignments.push('updated_at = NOW()');
  await client.query(
    `UPDATE treasures SET ${assignments.join(', ')}
      WHERE id = $1
        AND EXISTS (SELECT 1 FROM experience_treasures et WHERE et.treasure_id = $1 AND et.experience_id = $2)`,
    params,
  );
}

/** A link folded into the survivor's link to the same work on a merge, and the placements that moved. */
export interface FoldedLinks {
  links: { link: number; target: number }[];
  added: { link: number; membership: number }[];
  /** With what placed each, so an undo gives the placement back as it stood. */
  removed: { link: number; membership: number; evidence: string; handedBy: number | null }[];
}

/**
 * Fold the folded place's links into the survivor's where both link one work
 * (ADR-0086 decision 4): the folded link's placements move onto the survivor's
 * link, whose state stands; the folded link stays on the folded place.
 */
export async function foldLinks(
  client: PoolClient,
  folded: LockedExperience,
  survivor: LockedExperience,
): Promise<FoldedLinks> {
  const pairs = await client.query<{ link: number; target: number }>(
    `SELECT f.id AS link, s.id AS target
       FROM experience_treasures f
       JOIN experience_treasures s ON s.experience_id = $2 AND s.treasure_id = f.treasure_id
      WHERE f.experience_id = $1
      ORDER BY f.id`,
    [folded.id, survivor.id],
  );
  const links = pairs.rows;
  if (links.length === 0) return { links, added: [], removed: [] };
  const from = links.map(pair => pair.link);
  const added = await client.query<{ link: number; membership: number }>(
    `INSERT INTO experience_treasure_placements (link_id, membership_id, evidence, handed_by_source_id)
     SELECT pair.target, p.membership_id, p.evidence, p.handed_by_source_id
       FROM unnest($1::int[], $2::int[]) AS pair(link, target)
       JOIN experience_treasure_placements p ON p.link_id = pair.link
     ON CONFLICT DO NOTHING
     RETURNING link_id AS link, membership_id AS membership`,
    [from, links.map(pair => pair.target)],
  );
  const removed = await client.query<FoldedLinks['removed'][number]>(
    `DELETE FROM experience_treasure_placements WHERE link_id = ANY($1::int[])
     RETURNING link_id AS link, membership_id AS membership, evidence, handed_by_source_id AS "handedBy"`,
    [from],
  );
  return { links, added: added.rows, removed: removed.rows };
}

/** Undo `foldLinks`: the folded links get their own placements back. */
export async function unfoldLinks(client: PoolClient, record: FoldedLinks): Promise<void> {
  if (record.links.length === 0) return;
  await client.query(
    `DELETE FROM experience_treasure_placements p
      USING unnest($1::int[], $2::int[]) AS gained(link, membership)
      WHERE p.link_id = gained.link AND p.membership_id = gained.membership`,
    [record.added.map(row => row.link), record.added.map(row => row.membership)],
  );
  await client.query(
    `INSERT INTO experience_treasure_placements (link_id, membership_id, evidence, handed_by_source_id)
     SELECT * FROM unnest($1::int[], $2::int[], $3::varchar[], $4::int[]) ON CONFLICT DO NOTHING`,
    [record.removed.map(row => row.link), record.removed.map(row => row.membership),
      record.removed.map(row => row.evidence), record.removed.map(row => row.handedBy)],
  );
}

/**
 * Move work links from one place to another (ADR-0086): every link of the
 * folded place whose work the survivor does not link already, on a merge, or
 * the ones a merge moved, named, on its undo.
 */
export async function moveLinks(
  client: PoolClient,
  from: LockedExperience,
  to: LockedExperience,
  only?: number[],
): Promise<number[]> {
  const result = await client.query<{ id: number }>(
    `UPDATE experience_treasures f SET experience_id = $2
      WHERE f.experience_id = $1 AND ($3::int[] IS NULL OR f.id = ANY($3::int[]))
        AND NOT EXISTS (SELECT 1 FROM experience_treasures s WHERE s.experience_id = $2 AND s.treasure_id = f.treasure_id)
      RETURNING f.id`,
    [from.id, to.id, only ?? null],
  );
  return result.rows.map(row => row.id);
}

/**
 * A work link another membership places too, given to the place a curator's
 * separation made (ADR-0144): a link there, which the separated memberships
 * place instead of the original's. Answers each original link's id with the
 * new one's.
 */
export async function copyLinksFor(
  client: PoolClient,
  from: LockedExperience,
  to: LockedExperience,
  membershipIds: readonly number[],
  ids: number[],
): Promise<Array<{ from: number; to: number }>> {
  const copies: Array<{ from: number; to: number }> = [];
  for (const id of ids) {
    const copied = await client.query<{ id: number }>(
      `INSERT INTO experience_treasures (experience_id, treasure_id, curation_state, refused_at, missing_since,
                                         holds_copy, copy_item, copy_image_url, copy_image_credit, copy_curated)
       SELECT $2, treasure_id, curation_state, refused_at, missing_since,
              holds_copy, copy_item, copy_image_url, copy_image_credit, copy_curated
         FROM experience_treasures WHERE id = $3 AND experience_id = $1
       ON CONFLICT (experience_id, treasure_id) DO NOTHING
       RETURNING id`,
      [from.id, to.id, id],
    );
    const copy = copied.rows[0]?.id;
    if (copy === undefined) continue;
    await client.query(
      'UPDATE experience_treasure_placements SET link_id = $1 WHERE link_id = $2 AND membership_id = ANY($3::int[])',
      [copy, id, membershipIds],
    );
    copies.push({ from: id, to: copy });
  }
  return copies;
}

/** A work as a question about it holds it (`unplaced_works`, #1751), or as a curator adds it (#3741). */
export interface WorkToPlace {
  item: string;
  name: string;
  type: string;
  makers: string[];
  imageUrl: string | null;
  imageCredit: unknown;
  sitelinks: number;
  attributedMakers?: string[];
  made?: MadeDate | null;
  wikipediaUrl?: string | null;
  /** The fields the curator wrote, which no run writes over. */
  curatedFields?: string[];
}

/** A link as it stood before a curator placed the work there, kept in the act's row so the act can be taken back (#3741). */
export interface LinkBefore {
  /** Whether a reader could see it; absent on a row written without it. */
  state?: CurationState;
  refusedAt: string | null;
  /** What placed it under the same membership; null where nothing did. */
  placement: { evidence: string; handedBy: number | null } | null;
  /** Its periods where the act added one; null where it left them alone. */
  periods: HeldLinkPeriods | null;
}

/** The period a curator's word adds to a work its source knows as gone: here now, since nobody says when. */
const HERE_AGAIN: LinkPeriod = { from: null, ended: false, until: null, ending: null };

/** The link as it stands under the place's lock; null where the place has none to the work. */
async function linkBefore(client: PoolClient, lock: LockedExperience, item: string, membershipId: number): Promise<LinkBefore | null> {
  const { rows: [row] } = await client.query<{ state: CurationState; refused_at: Date | null; evidence: string | null; handed_by: number | null }>(
    `SELECT et.curation_state AS state, et.refused_at, p.evidence, p.handed_by_source_id AS handed_by
       FROM experience_treasures et JOIN treasures t ON t.id = et.treasure_id
       LEFT JOIN experience_treasure_placements p ON p.link_id = et.id AND p.membership_id = $3
      WHERE et.experience_id = $1 AND t.external_id = $2`,
    [lock.id, item, membershipId],
  );
  if (!row) return null;
  return {
    state: row.state,
    refusedAt: row.refused_at?.toISOString() ?? null,
    placement: row.evidence === null ? null : { evidence: row.evidence, handedBy: row.handed_by },
    periods: null,
  };
}

/**
 * Write a work where a curator says it is shown (ADR-0345): the work where the
 * catalogue does not hold it yet, a highlight at the line a run draws it at, its link to the venue, and the curator's
 * placement on it, which no run writes over or takes away. A person said it,
 * so readers see it at once. A work its source knows as gone from there is
 * here again: the periods it left keep, and one with no known start follows
 * them. Answers the work's id, whether this `made` it, its link's id, those periods as `left`, none for a work
 * that was not gone, and what the link was `before`, which `takeWorkOff` puts back.
 */
export async function placeWorkByHand(
  client: PoolClient, lock: LockedExperience, membershipId: number, work: WorkToPlace, curatorId: number,
): Promise<{ workId: number; made: boolean; linkId: number; left: readonly LinkPeriod[]; before: LinkBefore | null }> {
  const before = await linkBefore(client, lock, work.item, membershipId);
  const { rows: [{ made }] } = await client.query<{ made: boolean }>(
    `INSERT INTO treasures (external_id, name, treasure_type, artists, image_url, sitelinks_count, is_iconic, metadata, curation_state,
                            attributed_artists, wikipedia_url, curated_fields, ${MADE_COLUMNS.join(', ')})
     VALUES ($1, $2, $3, $4, $5, $6, $6 >= ${ICONIC_SITELINKS},
             CASE WHEN $7::jsonb IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('imageCredit', $7::jsonb) END, 'verified',
             $8, $9, $10, ${madeBinds(11).join(', ')})
     ON CONFLICT (external_id) DO UPDATE SET curation_state = CASE WHEN treasures.curation_state = 'pending' THEN 'verified' ELSE treasures.curation_state END
     -- A row the conflict arm updated carries this transaction in xmax; an inserted one carries nothing.
     RETURNING xmax = 0 AS made`,
    [work.item, work.name, work.type, work.makers, work.imageUrl, work.sitelinks,
      work.imageCredit === null ? null : JSON.stringify(work.imageCredit),
      work.attributedMakers ?? [], work.wikipediaUrl ?? null, work.curatedFields ?? [], ...madeParams(work.made ?? null)],
  );
  const { rows: [link] } = await client.query<{ id: number; treasure_id: number }>(
    `INSERT INTO experience_treasures (experience_id, treasure_id, curation_state)
     SELECT $1, t.id, 'verified' FROM treasures t WHERE t.external_id = $2
     ON CONFLICT (experience_id, treasure_id) DO UPDATE
        SET missing_since = NULL, refused_at = NULL,
            curation_state = CASE WHEN experience_treasures.curation_state = 'pending' THEN 'verified' ELSE experience_treasures.curation_state END
     RETURNING id, treasure_id`,
    [lock.id, work.item],
  );
  await client.query(
    `INSERT INTO experience_treasure_placements (link_id, membership_id, evidence) VALUES ($1, $2, 'curator')
     ON CONFLICT (link_id, membership_id) DO UPDATE SET evidence = 'curator', handed_by_source_id = NULL`,
    [link.id, membershipId],
  );
  const held = (await heldLinkPeriodsOf(client, [link.id])).get(link.id);
  const periods = held?.periods ?? [];
  if (!held || hereBy(periods)) return { workId: link.treasure_id, made, linkId: link.id, left: [], before };
  await writeLinkPeriods(client, lock, link.id, [...periods, HERE_AGAIN],
    { sourceId: CURATOR_SOURCE_ID, decidedBy: curatorId });
  return { workId: link.treasure_id, made, linkId: link.id, left: periods, before: before && { ...before, periods: held } };
}

/**
 * Take a work a curator placed off the place again (#3741): the curator's
 * placement goes, and the link is as it was `before` the act. Nothing is
 * deleted, since a traveller's record points at the link: one nothing else
 * places is marked missing, as a run marks the ones it withdraws. Null where
 * no curator's word places the work there any more.
 */
export async function takeWorkOff(
  client: PoolClient, lock: LockedExperience, workId: number, before: LinkBefore | null, curatorId: number,
): Promise<{ item: string; name: string } | null> {
  const { rows: [taken] } = await client.query<{ link_id: number; membership_id: number; item: string; name: string }>(
    `DELETE FROM experience_treasure_placements p
      USING experience_treasures et, treasures t
      WHERE et.id = p.link_id AND t.id = et.treasure_id
        AND et.experience_id = $1 AND et.treasure_id = $2 AND p.evidence = 'curator'
      RETURNING p.link_id, p.membership_id, t.external_id AS item, t.name`,
    [lock.id, workId],
  );
  if (!taken) return null;
  if (before?.placement) {
    await client.query(
      `INSERT INTO experience_treasure_placements (link_id, membership_id, evidence, handed_by_source_id) VALUES ($1, $2, $3, $4)`,
      [taken.link_id, taken.membership_id, before.placement.evidence, before.placement.handedBy],
    );
  }
  await client.query(
    `UPDATE experience_treasures et
        SET refused_at = $2,
            -- A link nobody had passed waits again, or readers would keep what was turned down (ADR-0349).
            curation_state = CASE WHEN $3::boolean THEN 'pending' ELSE et.curation_state END,
            missing_since = CASE WHEN EXISTS (SELECT 1 FROM experience_treasure_placements p WHERE p.link_id = et.id) THEN NULL ELSE NOW() END
      WHERE et.id = $1`,
    [taken.link_id, before?.refusedAt ?? null, before?.state === 'pending'],
  );
  const now = before?.periods && (await heldLinkPeriodsOf(client, [taken.link_id])).get(taken.link_id)?.periods;
  // Periods somebody has changed since the act are not the act's to take back.
  if (before?.periods && jsonEquals(now, [...before.periods.periods, HERE_AGAIN])) {
    const { periods, sourceId, decided } = before.periods;
    await writeLinkPeriods(client, lock, taken.link_id, periods, { sourceId, decidedBy: decided ? curatorId : null });
  }
  return { item: taken.item, name: taken.name };
}
