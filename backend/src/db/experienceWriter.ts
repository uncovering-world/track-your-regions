/**
 * The curator's writes to `experiences`, and the object lock every writer takes
 * (ADR-0069, #791).
 *
 * The table's writers are a closed list the backend lint names
 * (`EXPERIENCE_WRITE_RULES`): this module, the run's upsert
 * (`services/sync/experienceUpsert.ts`), missing detection's mark and the
 * picture repair, and the seed. Every curator write is a named function here;
 * the statement and what it does live here, and whether to issue it — the
 * verdict, the claim, the held proposal — stays with the caller that decided it.
 *
 * **A write that assumes the object's lock takes the lock.** `lockExperience`
 * runs `OBJECT_LOCK` (`db/locks.ts`) on the caller's connection and hands back a
 * `LockedExperience`, which nothing outside this module produces; every write
 * made under that lock requires one, so a write issued before the lock, or on a
 * path that never took it, does not type-check. The curator's writes to the
 * object's works take it too (`controllers/experience/workWriter.ts`), so for
 * a work "the object first" is a property of the types.
 *
 * A write outside the lock rule takes no token, and `db/locks.ts` names why.
 */

import type { PoolClient } from 'pg';
import { OBJECT_LOCK, PAIRING_LOCK, placeLockOrderSql } from './locks.js';
import { claimedSql, withoutClaimSql } from './claims.js';
import { DESCRIPTION_SOURCE_ID, MEMBERSHIPS, componentRecordSql, placeHoldsKindSql } from './membership.js';
import { shownByPartsSql } from './readerPredicates.js';
import { placeStandsAtSql } from './placePins.js';
import { refusedFieldsSql } from './refusals.js';
import { madeOfSql, standingMergeOntoSql } from './placeWholes.js';
import { castGroupSql } from './visits.js';

declare const locked: unique symbol;

/**
 * Proof that this transaction holds the object's row lock, on the connection it
 * runs on. Produced only in this module: by `lockExperience`,
 * `lockSourcedExperience`, `lockIdentifiedPlace`, and `insertCuratedExperience`,
 * whose insert's own row lock is the object lock.
 */
export type LockedExperience = { readonly id: number; readonly [locked]: true };

/**
 * More writes a caller adds to a writer's transaction, under the lock the
 * writer took, before it commits: a curator's crowding pin written in the act
 * that publishes or refuses the arrival it answers (ADR-0180), so the two land
 * together or not at all.
 */
export type UnderLock = (client: PoolClient, lock: LockedExperience) => Promise<void>;

/**
 * Lock the object, in a statement of its own, and read `columns` of it.
 *
 * `columns` is a select list of the row's own columns — they are re-read at
 * their latest version once the lock is granted, so reading them here is
 * fresh. A column of another table (a membership, a point) is not: `db/locks.ts`
 * § the snapshot says why, and that read belongs in the next statement.
 *
 * Null where the row is gone: a handler's existence check ran earlier, on
 * another connection, and a row deleted in between leaves nothing to lock.
 */
export async function lockExperience<Row extends Record<string, unknown> = { id: number }>(
  client: PoolClient,
  experienceId: number,
  columns = 'id',
): Promise<{ lock: LockedExperience; row: Row } | null> {
  const result = await client.query(
    `SELECT ${columns} FROM experiences WHERE id = $1 ${OBJECT_LOCK}`,
    [experienceId],
  );
  if (result.rows.length === 0) return null;
  return { lock: { id: experienceId } as LockedExperience, row: result.rows[0] as Row };
}

/**
 * Two places' object locks for a merge or its undo (ADR-0086 decision 6), a
 * merge proposal's answer and a curator's word on a part: in the place order
 * (`placeLockOrderSql`), a whole before its parts and among places under as
 * many wholes the lower id first, so two writers over the same pair, or a site's run and a word on
 * one of its parts, cannot each hold one and wait for the other; then the
 * contents, as `db/locks.ts` orders one object. Null where either place is
 * gone. Each row carries `merged_into_id`, which a merge and its undo both
 * check under the lock.
 */
export async function lockTwoExperiences(
  client: PoolClient,
  first: number,
  second: number,
): Promise<Map<number, { lock: LockedExperience; mergedInto: number | null }> | null> {
  return lockPlaces(client, [first, second]);
}

/**
 * Any number of places' object locks, in the place order, as
 * `lockTwoExperiences` takes two: a curator moving a list line from one part
 * of a whole to another holds the whole and both places (#2527).
 */
export async function lockPlaces(
  client: PoolClient,
  ids: readonly number[],
): Promise<Map<number, { lock: LockedExperience; mergedInto: number | null }> | null> {
  const locked = new Map<number, { lock: LockedExperience; mergedInto: number | null }>();
  const order = await client.query<{ id: number }>(
    `SELECT id FROM (SELECT DISTINCT unnest($1::int[]) AS id) AS asked ORDER BY ${placeLockOrderSql('id')}`,
    [ids],
  );
  for (const { id } of order.rows) {
    const result = await lockExperience<{ merged_into_id: number | null }>(client, id, 'merged_into_id');
    if (!result) return null;
    locked.set(id, { lock: result.lock, mergedInto: result.row.merged_into_id });
  }
  return locked;
}

/**
 * The parts' object locks, then the region keys, for a writer that holds the
 * places `wholes` and will write their points and then their parts' rows in one
 * transaction (`db/locks.ts`): the site's run, which names each part for its
 * point (`followTheirRecords`), a merge or its undo, and a separation of a kind
 * off a part. A point write takes
 * region keys through its triggers, and a curator holding a part and writing
 * its point asks for the same keys, so a part's row written after them would
 * close a cycle. Taken before the first such write instead: the parts in the
 * place order (`placeLockOrderSql`), which puts them after their wholes, then
 * in one ordered pass the keys of the wholes, their parts and every whole
 * above any of them, which is what the triggers below take
 * (`refresh_whole_leaves()`, `refresh_place_regions()`).
 */
export async function lockPartsAndRegionKeys(client: PoolClient, wholes: readonly LockedExperience[]): Promise<void> {
  const ids = wholes.map(whole => whole.id);
  await client.query(
    `SELECT 1 FROM experiences
      WHERE id = ANY(${madeOfSql('$1::int[]')}) AND NOT id = ANY($1::int[])
      ORDER BY ${placeLockOrderSql('id')} ${OBJECT_LOCK}`,
    [ids],
  );
  await client.query(
    `WITH made AS (SELECT ${madeOfSql('$1::int[]')} AS places)
     SELECT lock_place_regions(ARRAY(SELECT unnest(places) FROM made UNION SELECT place_ancestors(places) FROM made))`,
    [ids],
  );
}

/**
 * The object locks of the places a run's write to many records reaches, before
 * the write: the places `placesSql` answers as `id`, over `params`, and the
 * parts of those that are World Heritage sites, whose lines start or stop
 * counting with the site's record (`shown_follows_records()`). The write's
 * triggers lock each of them as its record is written, in the order of the
 * rows; a curator's write holds the place first and waits for its record, so
 * the two would each hold what the other waits for. Taken here instead, in the
 * place order (`placeLockOrderSql`). Answers the places locked.
 */
export async function lockPlacesOfRecords(
  client: PoolClient, placesSql: string, params: readonly unknown[],
): Promise<number[]> {
  const locked = await client.query<{ id: number }>(
    `WITH named AS MATERIALIZED (${placesSql})
     SELECT id FROM experiences
      WHERE id IN (SELECT named.id FROM named
                   UNION SELECT rec.experience_id FROM named JOIN ${MEMBERSHIPS} rec ON rec.whole_id = named.id
                          WHERE ${componentRecordSql('rec')})
      ORDER BY ${placeLockOrderSql('id')} ${OBJECT_LOCK}`,
    [...params],
  );
  return locked.rows.map(row => row.id);
}

/**
 * The near-places pairing's key, shared, for the transaction on `client`: the
 * first lock of a writer that could close a cycle with a drain's batch, after
 * only the view trees, which it shares first, before its object locks,
 * region keys and any mark (`PAIRING_LOCK`, `db/locks.ts`). Writers hold it together; a batch waits for them and they
 * wait for a batch.
 */
export async function holdPairingShared(client: PoolClient): Promise<void> {
  await client.query('SELECT share_view_trees()');
  await client.query('SELECT pg_advisory_xact_lock_shared($1, 0)', [PAIRING_LOCK]);
}

/**
 * Mark a place folded into another (ADR-0086 decision 1), or, with null, take
 * the mark back on an undo. The place is kept: its history, its visits and its
 * address stay, and it offers nothing because it keeps no membership.
 */
export async function markFolded(client: PoolClient, folded: LockedExperience, into: number | null): Promise<void> {
  await client.query('UPDATE experiences SET merged_into_id = $2, updated_at = NOW() WHERE id = $1', [folded.id, into]);
}

/**
 * The same lock, found by the source's own name for the object — what a run
 * knows before it knows the id — through the source's membership (ADR-0084:
 * a place belongs to no source). Null where the source is offering it for the first time: there is no
 * row yet, and the insert's own row lock is the object lock (`db/locks.ts`).
 *
 * The membership is read again once the lock is held. The first statement
 * chose the place under the snapshot it took before waiting, so a membership
 * a merge moved to another place during that wait would leave the run holding
 * the place it was moved from; the re-read names the place it hangs on now,
 * and the lock is taken there instead.
 *
 * The source's name for the object is locked first, for the transaction
 * (`pg_advisory_xact_lock`): where there is no place yet there is no row to
 * lock, and two writers offering the same new object — two processes, which
 * the in-memory `runningSyncs` guard cannot see — would both find nothing and
 * both insert two places, the second's membership refused by the source's
 * unique id. With the
 * name locked, the second waits, then finds the membership the first wrote.
 * Nothing else takes this lock, so it is always taken before the row's.
 */
export async function lockSourcedExperience(
  client: PoolClient,
  sourceId: number,
  externalId: string,
): Promise<(LockedExperience & { redirectedFrom?: string }) | null> {
  // The run's own id first; then, for a Wikidata source reading an item, the
  // membership keyed by an item Wikidata has since redirected to it (ADR-0143
  // decision 3, #1895): the place is the same, under the id the source knew it
  // by before the merge on Wikidata. The upsert moves the membership's key to
  // the item the run reads, under the lock this takes.
  const placeOf = async (): Promise<{ id: number; from: string } | undefined> => (await client.query<{ id: number; from: string }>(
    `SELECT m.experience_id AS id, m.external_id AS "from" FROM ${MEMBERSHIPS} m
      WHERE m.source_id = $1
        AND (m.external_id = $2
             OR m.external_id IN (SELECT r.source FROM workbench.wikidata_redirects r WHERE r.target = $2))
      ORDER BY (m.external_id = $2) DESC, m.id
      LIMIT 1`,
    [sourceId, externalId],
  )).rows[0];

  await client.query('SELECT pg_advisory_xact_lock($1::integer, hashtext($2))', [sourceId, externalId]);
  let found = await placeOf();
  for (let attempt = 0; attempt < 3; attempt++) {
    if (found === undefined) return null;
    await client.query(`SELECT id FROM experiences WHERE id = $1 ${OBJECT_LOCK}`, [found.id]);
    const now = await placeOf();
    if (now?.id === found.id) {
      return { id: found.id, ...(found.from === externalId ? {} : { redirectedFrom: found.from }) } as LockedExperience & { redirectedFrom?: string };
    }
    found = now;
  }
  throw new Error(`${sourceId}/${externalId} kept moving between places while a run locked it`);
}

/**
 * `items` with every item Wikidata redirected to or from one of them (ADR-0143
 * decision 3, #1895), as the kept redirects say (`wikidata-redirects`, a
 * keeper of the dumps panel): a place registered under an item Wikidata has
 * since merged into another is found by the item a run reads now, and one
 * registered under the target is found by a stale source. Nothing while no
 * build is in place.
 */
export async function withRedirects(client: Pick<PoolClient, 'query'>, items: readonly string[]): Promise<string[]> {
  if (items.length === 0) return [];
  const rows = await client.query<{ item: string }>(
    `SELECT r.source AS item FROM workbench.wikidata_redirects r WHERE r.target = ANY($1::text[])
     UNION
     SELECT r.target FROM workbench.wikidata_redirects r WHERE r.source = ANY($1::text[])`,
    [items],
  );
  return [...new Set([...items, ...rows.rows.map(row => row.item)])];
}

/**
 * The live place a Wikidata item identifies, locked, for a run whose own
 * membership found nothing (ADR-0143 decision 3, #1894): the place the run
 * joins instead of creating one. `null` when no place is identified by any of
 * `items` and holds no membership in the run's kind yet, and the items' keys
 * are then held (`lock_place_identifiers`), so a second writer of the same new
 * item waits for this transaction's place and then finds it.
 *
 * Only an identifying row is followed (`place_identifiers.identifies`): an item
 * a serial site's parts all carry refers to them, and an item two places claim
 * identifies neither until a person settles it. A place that already holds a
 * membership in the run's kind is not joined, since a place holds one
 * membership per kind; the run creates its own and the catalogue check lists
 * the item.
 *
 * The items are widened to those Wikidata redirected to or from them
 * (`withRedirects`, #1895) before anything is looked up.
 *
 * Looked up first without the keys, and the place locked as any writer locks
 * it, row before keys. Only a first read that found nothing takes the keys and
 * reads again; where that second read finds a place another run created
 * meanwhile, the row is locked after the keys, and a writer of that place
 * waiting on the same keys meets this run in a cycle, which PostgreSQL ends by
 * aborting one (40P01). The run records that item as failed and its next run
 * writes it. Read again once the row is locked, since a merge or an edit
 * during the wait may have moved the item to another place.
 */
export async function lockIdentifiedPlace(
  client: PoolClient,
  sourceId: number,
  candidateItems: readonly string[],
): Promise<LockedExperience | null> {
  const items = await withRedirects(client, candidateItems);
  if (items.length === 0) return null;
  const placeOf = async (): Promise<number | undefined> => (await client.query(
    `SELECT pi.experience_id FROM place_identifiers pi
      WHERE pi.scheme = 'wikidata' AND pi.value = ANY($1::text[]) AND pi.identifies
        AND NOT EXISTS (SELECT 1 FROM ${MEMBERSHIPS} own
                         WHERE own.experience_id = pi.experience_id
                           AND own.kind_id = (SELECT kind_id FROM experience_sources WHERE id = $2))
      ORDER BY pi.experience_id
      LIMIT 1`,
    [items, sourceId],
  )).rows[0]?.experience_id as number | undefined;

  let id = await placeOf();
  let keysHeld = false;
  for (let attempt = 0; attempt < 4; attempt++) {
    if (id === undefined) {
      if (keysHeld) return null;
      await client.query(`SELECT lock_place_identifiers('wikidata', $1::text[])`, [items]);
      keysHeld = true;
      id = await placeOf();
      continue;
    }
    await client.query(`SELECT id FROM experiences WHERE id = $1 ${OBJECT_LOCK}`, [id]);
    const now = await placeOf();
    if (now === id) return { id } as LockedExperience;
    id = now;
  }
  throw new Error(`${items.join(', ')} kept moving between places while a run locked it`);
}

/** What a curator's correction of a place writes (`correctPlace`): `undefined` leaves a field as it is. */
export interface PlaceCorrection {
  name?: string;
  move?: { lon: number; lat: number };
  /** A picture, null to take it off; written with `credit`, its photographer's. */
  picture?: string | null;
  credit?: unknown;
  /** The line under the name (`subtitle`), null to take it off. */
  subtitle?: string | null;
  /** The claims the correction lets go rather than makes: a take-back's, of the fields no curator held before (#958). */
  release?: readonly string[];
}

/**
 * A curator's correction of a place: its name, its coordinate, its picture
 * with the picture's credit, its line under the name, each written on the
 * place and claimed there, so the next run keeps it (ADR-0232 decision 3: a
 * place holds one coordinate, and a curator's is the place's). A place shown
 * by its parts holds no coordinate (ADR-0218), so a move of one writes
 * nothing and answers false; otherwise true. A credit belongs to one
 * photograph, so a picture written without one drops the old one's.
 */
export async function correctPlace(
  client: PoolClient,
  lock: LockedExperience,
  edit: PlaceCorrection,
): Promise<boolean> {
  const assignments: string[] = [];
  const params: unknown[] = [];
  const claims: string[] = [];
  // `$1` is the locked id: each value binds the next placeholder.
  const bind = (value: unknown) => { params.push(value); return `$${params.length + 1}`; };
  if (edit.name !== undefined) {
    assignments.push(`name = ${bind(edit.name)}`);
    claims.push('name');
  }
  if (edit.move) {
    assignments.push(`location = ST_SetSRID(ST_MakePoint(${bind(edit.move.lon)}::float8, ${bind(edit.move.lat)}::float8), 4326)`);
    claims.push('location');
  }
  if (edit.picture !== undefined) {
    assignments.push(`image_url = ${bind(edit.picture)}`);
    assignments.push(edit.picture && edit.credit
      ? `metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('imageCredit', ${bind(JSON.stringify(edit.credit))}::jsonb)`
      : `metadata = COALESCE(metadata, '{}'::jsonb) - 'imageCredit'`);
    claims.push('image_url');
  }
  if (edit.subtitle !== undefined) {
    assignments.push(`subtitle = ${bind(edit.subtitle)}`);
    claims.push('subtitle');
  }
  if (assignments.length === 0) return true;
  assignments.push(`curated_fields = (SELECT COALESCE(array_agg(DISTINCT claim), '{}')::varchar[]
                       FROM unnest(curated_fields || ${bind(claims)}::varchar[]) AS claim
                      WHERE claim <> ALL(${bind(edit.release ?? [])}::varchar[]))`);
  const written = await client.query(
    `UPDATE experiences
        SET ${[...assignments, 'updated_at = NOW()'].join(',\n            ')}
      WHERE id = $1 AND ${edit.move ? `NOT ${shownByPartsSql('experiences')}` : 'true'}
      RETURNING id`,
    [lock.id, ...params],
  );
  return written.rows.length > 0;
}

/**
 * Write columns a caller decided, under the lock: the curator's edit, an
 * accepted source value, a published held proposal.
 *
 * The caller owns which columns and what they are set to — each builds its
 * list from a claim set or a proposal this module has no business reading —
 * and this owns the rest of the statement: the row it names (`$1`, the locked
 * id) and the stamp. `params` bind `$2` onward, in the order the assignments
 * reference them.
 *
 * `updated_at` is stamped here because nothing else stamps it: the table has no
 * trigger, and a row read by readers that reports the time of whatever last
 * touched it answers "last changed" with the wrong moment.
 */
export async function updateExperienceColumns(
  client: PoolClient,
  lock: LockedExperience,
  assignments: readonly string[],
  params: readonly unknown[],
): Promise<void> {
  await client.query(
    `UPDATE experiences
     SET ${[...assignments, 'updated_at = NOW()'].join(',\n         ')}
     WHERE id = $1`,
    [lock.id, ...params],
  );
}

/**
 * A curator's word on what the place is on the ground (ADR-0218 decision 3):
 * the shape stated and pinned, so `default_shape()` reads it over the kinds'
 * rule and no run's write moves it back. `place_ground()` settles the rest in
 * the same statement: an area keeps its coordinate until an outline of its own
 * arrives, and a World Heritage site with components stays `none` whatever is
 * pinned. A place shown by its parts gives its coordinate up, and keeps it as
 * the curator's (`claimed_location`) where no kind record reports one to take
 * back: a place added by hand would otherwise lose its only point, and no
 * other choice could be made for it again. Answers the shape the place holds
 * after the write, which the caller compares with the one the curator chose,
 * the fields the curator holds, the claimed coordinate among them, and whether
 * the pin made a place with parts that another place was merged into a serial
 * object (`mergedOnto`), which is never merged (ADR-0203, ADR-0218 decision
 * 13): the caller refuses it and rolls the write back, as a first part that
 * makes one is refused (`serialRefusal`).
 */
export async function pinShape(
  client: PoolClient, lock: LockedExperience, shape: string, curatorId: number,
): Promise<{ shape: string; curatedFields: string[]; castGroup: boolean; mergedOnto: boolean }> {
  const { rows } = await client.query<{ shape: string; curated_fields: string[]; cast_group: boolean }>(
    // eslint-disable-next-line no-restricted-syntax -- the writer keeps the coordinate it is about to give up; no reader asks the record's shape here
    `UPDATE experiences
     SET shape = $2::varchar, shape_pinned_by = $3, shape_pinned_at = NOW(), updated_at = NOW(),
         curated_fields = CASE
           WHEN $2::varchar = 'none' AND location IS NOT NULL AND NOT 'location' = ANY (curated_fields)
                AND place_reference_point(id, NULL) IS NULL
           THEN array_append(curated_fields, 'location'::varchar)
           ELSE curated_fields END
     WHERE id = $1
     RETURNING shape, curated_fields, ${castGroupSql('experiences.id')} AS cast_group`,
    [lock.id, shape, curatorId],
  );
  // Read after the write: the statement's own functions see the row as it stood before it.
  const mergedOnto = rows[0].shape === 'none' && (await client.query<{ barred: boolean }>(
    `SELECT place_is_whole($1) AND ${standingMergeOntoSql('$1')} AS barred`, [lock.id],
  )).rows[0].barred;
  return { shape: rows[0].shape, curatedFields: rows[0].curated_fields, castGroup: rows[0].cast_group, mergedOnto };
}

/**
 * Take a curator's pinned shape back under the lock (#2126): the place stands
 * as its sources say again, its coordinate from its kinds' records, as it did
 * before the pin. A series answer's take-back calls it while the pin is still
 * that answer's.
 */
export async function unpinShape(client: PoolClient, lock: LockedExperience): Promise<void> {
  await client.query(
    'UPDATE experiences SET shape_pinned_by = NULL, shape_pinned_at = NULL, updated_at = NOW() WHERE id = $1',
    [lock.id],
  );
}

/**
 * A place a curator adds by hand, as `createManualExperience` builds it:
 * `is_manual`, owned by nobody's run, and `active` from the moment it exists.
 *
 * Answers with the object's token, because the insert's own row lock *is* the
 * object lock (`db/locks.ts`): no other transaction can hold a row of an object
 * that did not exist when it began. The caller's transaction goes on to write
 * the membership and the point under it.
 */
export async function insertCuratedExperience(
  client: PoolClient,
  row: {
    name: unknown;
    description: unknown;
    longitude: unknown;
    latitude: unknown;
    imageUrl: unknown;
    tags: string | null;
    metadata: string | null;
    address: string | null;
    createdBy: number;
    /** The fields the curator wrote, claimed from the start (below). */
    claims: readonly string[];
  },
): Promise<LockedExperience> {
  const inserted = await client.query(`
    INSERT INTO experiences (
      name, description,
      location, image_url, tags,
      metadata, is_manual, created_by, status, address, curated_fields
    ) VALUES (
      $1, $2,
      ST_SetSRID(ST_MakePoint($3, $4), 4326), $5, $6,
      $7, true, $8, 'active', $9,
      -- What the curator wrote is claimed from the start: a merge that later
      -- brings a source's membership here neither shows that source's value over
      -- it (shown_reading(), ADR-0287) nor credits the text to that source, and
      -- no run replaces it (ADR-0149).
      $10::varchar[]
    ) RETURNING id
  `, [
    row.name, row.description,
    row.longitude, row.latitude, row.imageUrl, row.tags,
    row.metadata, row.createdBy, row.address, row.claims,
  ]);
  return { id: inserted.rows[0].id as number } as LockedExperience;
}

/** The five fields a place shows, with the picture's credit, as a merge's record keeps them; the coordinate as its stored form. */
export interface ShownFields {
  name: string;
  subtitle: string | null;
  imageUrl: string | null;
  imageCredit: unknown;
  wikipediaUrl: string | null;
  location: string | null;
}

/**
 * What the locked place shows, where it is in no kind, else null: a place in
 * one shows what its sources give it (`shown_reading()`, ADR-0287).
 */
export async function shownWithoutAKind(client: PoolClient, lock: LockedExperience): Promise<ShownFields | null> {
  const { rows } = await client.query<ShownFields>(
    `SELECT e.name, e.subtitle, e.image_url AS "imageUrl", e.metadata -> 'imageCredit' AS "imageCredit",
            e.metadata ->> 'wikipediaUrl' AS "wikipediaUrl", e.location::text AS location
       FROM experiences e WHERE e.id = $1 AND NOT ${placeHoldsKindSql('e.id')}`,
    [lock.id],
  );
  return rows[0] ?? null;
}

/**
 * Give the locked place back what it showed before a merge brought it the
 * records of a kind (`shownWithoutAKind`), now that they are gone: no source
 * stands behind what they gave it. A place still in a kind shows that kind's
 * values, and a field a curator claimed is the curator's.
 */
export async function showAgain(client: PoolClient, lock: LockedExperience, shown: ShownFields): Promise<void> {
  const kept = (claim: string, held: string, before: string) =>
    `CASE WHEN ${claimedSql('e', claim)} THEN ${held} ELSE ${before} END`;
  const keyed = (key: string, value: string) =>
    `CASE WHEN ${value} IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('${key}', ${value}) END`;
  await client.query(
    `UPDATE experiences e
        SET name = ${kept('name', 'e.name', '$2::text')},
            subtitle = ${kept('subtitle', 'e.subtitle', '$3::text')},
            image_url = ${kept('image_url', 'e.image_url', '$4::text')},
            metadata = COALESCE(e.metadata, '{}'::jsonb) - 'imageCredit' - 'wikipediaUrl'
                       || ${keyed('imageCredit', kept('image_url', "e.metadata -> 'imageCredit'", '$5::jsonb'))}
                       || ${keyed('wikipediaUrl', kept('metadata.wikipediaUrl', "e.metadata -> 'wikipediaUrl'", 'to_jsonb($6::text)'))},
            location = ${kept('location', 'e.location', '$7::geometry')},
            updated_at = NOW()
      WHERE e.id = $1 AND NOT ${placeHoldsKindSql('e.id')}`,
    [lock.id, shown.name, shown.subtitle, shown.imageUrl,
      shown.imageCredit ? JSON.stringify(shown.imageCredit) : null, shown.wikipediaUrl, shown.location],
  );
}

/**
 * Undoing a separation of the UNESCO membership brings its text back with it
 * (ADR-0149): the merge moves no content, so the description, its claim and
 * the two keys the separation took off the original return from the folded
 * place. Only where the separation moved the UNESCO membership, and the
 * original has no description of its own and now holds it.
 */
export async function returnSeparatedUnescoText(
  client: PoolClient,
  original: LockedExperience,
  folded: LockedExperience,
  separationId: number,
): Promise<void> {
  await client.query(
    `UPDATE experiences o
        SET description = f.description,
            curated_fields = ${withoutClaimSql('o', 'description')}
              || CASE WHEN ${claimedSql('f', 'description')} THEN ARRAY['description']::varchar[] ELSE '{}'::varchar[] END,
            metadata = (COALESCE(o.metadata, '{}'::jsonb) - 'unesco' - 'descriptionAdaptedFrom')
              || jsonb_strip_nulls(jsonb_build_object('unesco', f.metadata -> 'unesco',
                                                      'descriptionAdaptedFrom', f.metadata -> 'descriptionAdaptedFrom'))
       FROM experiences f
      WHERE o.id = $1 AND f.id = $2 AND o.description IS NULL AND f.description IS NOT NULL
        AND EXISTS (SELECT 1 FROM ${MEMBERSHIPS} m WHERE m.experience_id = o.id AND m.source_id = $3)
        AND EXISTS (SELECT 1 FROM experience_separations s JOIN ${MEMBERSHIPS} sm ON sm.id = s.membership_id
                     WHERE s.id = $4 AND sm.source_id = $3)`,
    [original.id, folded.id, DESCRIPTION_SOURCE_ID, separationId],
  );
}

/**
 * A place UNESCO's membership leaves lets UNESCO's text go with it (ADR-0149):
 * it keeps a description only where a curator wrote it as their own, and
 * loses the mark and the curator's word on whose text it is. Called by the
 * separation and by the undo of the merge that had undone one.
 */
export async function releaseUnescoText(client: PoolClient, place: LockedExperience): Promise<void> {
  await client.query(
    `UPDATE experiences e
        SET description = CASE WHEN own.kept THEN e.description END,
            curated_fields = CASE WHEN own.kept THEN e.curated_fields
                                  ELSE ${withoutClaimSql('e', 'description')} END,
            metadata = COALESCE(e.metadata, '{}'::jsonb) - 'unesco' - 'descriptionAdaptedFrom'
       FROM (SELECT p.id, ${claimedSql('p', 'description')}
                          AND p.metadata->>'descriptionAdaptedFrom' IS NULL AS kept
               FROM experiences p WHERE p.id = $1) own
      WHERE e.id = own.id`,
    [place.id],
  );
}

/** The place `e` is a part its World Heritage site lists, a place whatever kinds it holds. */
const LISTED_PART = `EXISTS (SELECT 1 FROM experience_parts listed WHERE listed.part_id = e.id AND listed.reason = 'component')`;

/**
 * Take off a part of a World Heritage site what its last kind wrote on it, once
 * that kind's record has left: the names in other languages, the tags, and the
 * keys `metadata` its source's runs write (`metadataOfSource`). Nothing but a
 * kind writes them, so nobody would correct them on a part in none: the
 * Danish Trelleborg would go on lying in ruins, as the Swedish one does.
 * A field a curator claimed stays. Answers whether the part is in no kind now,
 * so what else the kind wrote goes too (`kindContent.ts`).
 *
 * A part that still holds a kind keeps everything. The names and the tags are
 * no one source's, and the next run of the kind that stays writes them anew
 * and drops what only the one that left brought (`otherFamiliesFields`).
 *
 * The name, the subtitle, the picture, the coordinate and the article are not
 * this function's: a part in a kind shows them by an order of its sources
 * (`shown_reading()`, ADR-0287), and on one in none its site's own writers set
 * them (`partFieldsWriter.ts`). The website is shown by the same order, and goes
 * with the last kind by it (`settle_shown_values()`). Nor is the description, which UNESCO's source
 * alone writes (`releaseUnescoText`).
 */
export async function clearKindFields(client: PoolClient, part: LockedExperience, metadata: readonly string[]): Promise<boolean> {
  const cleared = await client.query(
    `UPDATE experiences e
        SET name_local = CASE WHEN ${claimedSql('e', 'name_local')} THEN e.name_local END,
            tags = CASE WHEN ${claimedSql('e', 'tags')} THEN e.tags END,
            metadata = e.metadata - ARRAY(SELECT key FROM unnest($2::text[]) AS key
                                           WHERE 'metadata.' || key <> ALL(e.curated_fields)),
            updated_at = NOW()
      WHERE e.id = $1 AND ${LISTED_PART} AND NOT ${placeHoldsKindSql('e.id')}`,
    [part.id, [...metadata]],
  );
  return (cleared.rowCount ?? 0) > 0;
}

/**
 * Give a part back what `clearKindFields` took off it, from the place `folded`
 * its kind comes back from, as that place holds it now. Only what the part
 * holds nothing of, and never a field a curator claimed on either: a value
 * written since is the newer word. Answers whether the place is such a part.
 */
export async function returnKindFields(
  client: PoolClient, part: LockedExperience, folded: LockedExperience, metadata: readonly string[],
): Promise<boolean> {
  const filled = (column: string) => `COALESCE(e.${column}, CASE WHEN NOT ${claimedSql('e', column)} AND NOT ${claimedSql('f', column)} THEN f.${column} END)`;
  const returned = await client.query(
    `UPDATE experiences e
        SET name_local = ${filled('name_local')}, tags = ${filled('tags')},
            metadata = COALESCE((SELECT jsonb_object_agg(key, f.metadata -> key) FROM unnest($3::text[]) AS key
                                  WHERE f.metadata ? key AND 'metadata.' || key <> ALL(e.curated_fields || f.curated_fields)), '{}'::jsonb)
                       || COALESCE(e.metadata, '{}'::jsonb),
            updated_at = NOW()
       FROM experiences f
      WHERE e.id = $1 AND f.id = $2 AND ${LISTED_PART}`,
    [part.id, folded.id, [...metadata]],
  );
  return (returned.rowCount ?? 0) > 0;
}

/**
 * The membership `m` holds the outline the place `e`'s `metadata.osm` speaks
 * for: its view was read from the object the note says the extent came from
 * (`extentFrom`, else the `object` itself, as `writeOwnOutline` reads it).
 * Another source's outline of the place, as the World Heritage list's from the
 * layer, is not it, though it was read from the note's verdict object.
 */
const DRAWS_AN_OUTLINE = `EXISTS (SELECT 1 FROM record_geometries drawn
                                   WHERE drawn.record_id = m.id AND drawn.role = 'outline'
                                     AND coalesce(e.metadata->'osm'->>'extentFrom', e.metadata->'osm'->>'object') = ANY (drawn.object_refs))`;

/**
 * The place a curator's separation makes of one kind's membership (ADR-0144):
 * the original's content, under the membership's own view of the name, the
 * subtitle, the picture and its credit, and the point (`reported_*`), and the
 * membership's source and id. What a curator refused of that view for the
 * original is left out (ADR-0344): the place shows what was accepted of the
 * field, once the record is on it, or none; a name and a point nothing was
 * accepted of are the original's. The source's next run writes the rest through
 * the usual rules, finding its membership on this place. The membership's
 * outline and line are on its record and go with it (`record_geometries`,
 * ADR-0146 decision 5, ADR-0232 decision 2), and what OpenStreetMap said about
 * an outline (`metadata.osm`) goes with the record that holds one, since its
 * run reaches only the place its membership is on. UNESCO's text goes the same way (ADR-0149): the
 * description, its mark and the curator's word on it go with the UNESCO
 * membership, and the original keeps only a description a curator claimed as
 * their own. The point is the membership's view of it, else where the
 * original stands (`placeStandsAtSql`). Answers with the object's token: the
 * insert's own row lock is the object lock, as for a curator's created place;
 * null, inserting nothing, where no point is to be had: a place that is not a
 * dispersed whole holds one.
 */
export async function insertSeparatedExperience(
  client: PoolClient,
  original: LockedExperience,
  membershipId: number,
): Promise<LockedExperience | null> {
  const inserted = await client.query(`
    WITH next AS (SELECT nextval(pg_get_serial_sequence('experiences', 'id')) AS id)
    INSERT INTO experiences (
      id, name, name_local, subtitle, description, tags, location,
      image_url, metadata, status, curated_fields
    )
    SELECT next.id,
           COALESCE(CASE WHEN NOT 'name' = ANY (refused.fields) THEN m.reported_name END, e.name), e.name_local,
           CASE WHEN m.reported_name IS NULL THEN e.subtitle WHEN NOT 'subtitle' = ANY (refused.fields) THEN m.reported_subtitle END,
           CASE WHEN m.source_id = $3 AND NOT (${claimedSql('e', 'description')} AND e.metadata->>'descriptionAdaptedFrom' IS NULL) THEN e.description END, e.tags, stands.point,
           CASE WHEN m.reported_name IS NULL THEN e.image_url WHEN pictured THEN m.reported_image_url END,
           -- What OpenStreetMap said goes only with the outline it is about;
           -- the picture's credit and the article are the view's (#1975), the
           -- article read on its own column: a view can hold one without having
           -- recorded a name. The website is left out: the place shows what is
           -- accepted of it once the record is on it (ADR-0329).
           (COALESCE(e.metadata, '{}'::jsonb) - 'imageCredit' - 'wikipediaUrl' - 'website'
              - CASE WHEN ${DRAWS_AN_OUTLINE} THEN '' ELSE 'osm' END
              - CASE WHEN m.source_id = $3 THEN '{}'::text[] ELSE ARRAY['unesco', 'descriptionAdaptedFrom'] END)
             || jsonb_strip_nulls(jsonb_build_object(
                  'imageCredit', CASE WHEN m.reported_name IS NULL THEN e.metadata -> 'imageCredit' WHEN pictured THEN m.reported_image_credit END,
                  'wikipediaUrl', CASE WHEN m.reported_name IS NULL AND m.reported_wikipedia_url IS NULL
                                       THEN e.metadata -> 'wikipediaUrl'
                                       WHEN NOT 'metadata.wikipediaUrl' = ANY (refused.fields) THEN to_jsonb(m.reported_wikipedia_url) END)),
           e.status,
           -- A curator's edit of UNESCO's text stays theirs on the place it
           -- goes to; a description a curator wrote as their own stays behind.
           (CASE WHEN m.source_id = $3 AND ${claimedSql('e', 'description')}
                      AND e.metadata->>'descriptionAdaptedFrom' IS NOT NULL
                 THEN ARRAY['description']::varchar[] ELSE '{}'::varchar[] END)
           -- A curator's subtitle copied where the view recorded none stays
           -- theirs, so the card never calls it Wikidata's description.
           || (CASE WHEN m.reported_name IS NULL AND ${claimedSql('e', 'subtitle')}
                    THEN ARRAY['subtitle']::varchar[] ELSE '{}'::varchar[] END)
      FROM next, experiences e
      JOIN ${MEMBERSHIPS} m ON m.experience_id = e.id AND m.id = $2
      CROSS JOIN LATERAL (SELECT ${refusedFieldsSql('m', 'e.id')} AS fields) refused
      -- A picture and its credit are one.
      CROSS JOIN LATERAL (SELECT NOT refused.fields && ARRAY['imageUrl', 'metadata.imageCredit'] AS pictured) picture
      -- The membership's view of the point, else where the original stands: a
      -- dispersed whole holds no point of its own (ADR-0210).
      CROSS JOIN LATERAL (SELECT COALESCE(CASE WHEN NOT 'location' = ANY (refused.fields) THEN m.reported_location END, ${placeStandsAtSql('e')}) AS point) stands
     WHERE e.id = $1 AND stands.point IS NOT NULL
    RETURNING id, (SELECT source_id FROM ${MEMBERSHIPS} WHERE id = $2) AS source_id
  `, [original.id, membershipId, DESCRIPTION_SOURCE_ID]);
  if (inserted.rows.length === 0) return null;
  if (inserted.rows[0].source_id === DESCRIPTION_SOURCE_ID) await releaseUnescoText(client, original);
  await client.query(
    `UPDATE experiences e SET metadata = COALESCE(e.metadata, '{}'::jsonb) - 'osm'
       FROM ${MEMBERSHIPS} m
      WHERE e.id = $1 AND m.id = $2 AND ${DRAWS_AN_OUTLINE}`,
    [original.id, membershipId],
  );
  return { id: inserted.rows[0].id as number } as LockedExperience;
}
