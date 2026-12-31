/**
 * Each source's outline and line of a place, on that source's record
 * (`record_geometries`, ADR-0232 decision 2, ADR-0146): the table's one writer
 * (ADR-0069). Its callers: Archaeology's run for the dig outline it read, of a
 * site it admits (`services/sync/experienceUpsert.ts`) and of one it refuses
 * (`services/sync/archaeology/refusedOutlines.ts`, ADR-0236), the layer build
 * for the lines of Bridges & engineering marvels (`db/pathWriter.ts`) and of
 * Squares & streets' streets and promenades (`services/sync/osm/streetLines.ts`,
 * ADR-0240), and the layer build for a World Heritage site's and a square's own
 * outline (`services/sync/osm/siteOutlines.ts`), a serial site's parts'
 * (`services/sync/osm/partOutlines.ts`) and that of a place mapped away from its
 * source's point (`services/sync/osm/namedOutlines.ts`, ADR-0357), which a run's after-step also reads
 * for the places it moved (`services/sync/osm/placesOutlines.ts`, #3293), and
 * live for a bridge, a street or a square the layer was not cut for
 * (`services/sync/osm/liveOutlines.ts`, ADR-0278); and a curator's word on a
 * place's outline (`controllers/experience/outlineController.ts`, ADR-0354),
 * with what a merge does to it (`placeMerge.ts`). A curator's outline is on no
 * record, so nothing a source's write reads or decides here is it.
 *
 * A writer states what its source reads now, one view per record, and the
 * records whose view it decides; this module writes the difference. A view the
 * source no longer reads is deleted, unless the place shows it under a
 * curator's claim on its outline or line, which keeps it and marks it missing
 * (ADR-0146 decision 4); a view the place shows under such a claim never has
 * its geometry rewritten either, only the tags and the names the source reads
 * it by now (`tag_read`, `object_names`). A view read from a relation
 * OpenStreetMap holds broken for now stands too, where the writer says which
 * records it would still draw (`stillDrawnSql`, #3875). Which view a place shows, and the copy of it in
 * `experiences.boundary` and `path`, follow by trigger (`place_ground_views()`,
 * `db/init/08-ground.sql`).
 *
 * The places whose views it may change are locked first, in id order, as
 * missing detection's mark locks them (`db/locks.ts`): a curator's write on one
 * of them waits for the statement, or the statement for it. A run's upsert
 * already holds its place's lock.
 */

import type { PoolClient } from 'pg';
import { claimedSql, withClaimSql, withoutClaimSql } from './claims.js';
import { updateExperienceColumns, type LockedExperience } from './experienceWriter.js';
import { OBJECT_LOCK } from './locks.js';
import { shownByPartsSql } from './readerPredicates.js';

/** What a view is of: a place's own outline, or its line. A buffer zone no source gives yet. */
export type ViewRole = 'outline' | 'line';

/** The door OpenStreetMap answered through (ADR-0134), the layer or a live read; `commons` is Wikimedia Commons' own, a curator's alone. */
export type ViewDoor = 'local' | 'qlever' | 'overpass' | 'commons';

/** A connection that can run a statement: the pool or a transaction's client. */
type Queryable = Pick<PoolClient, 'query'>;

/** The claim that keeps a role's view: the place's outline or its line. */
const CLAIM: Record<ViewRole, string> = { outline: 'boundary', line: 'path' };

/** The place's column naming the view it shows in a role. */
const SHOWN: Record<ViewRole, string> = { outline: 'boundary_view_id', line: 'path_view_id' };

/**
 * A geometry as a view of `role` holds it: repaired, its polygonal parts for an
 * outline and its lines for a line, as one multi-geometry. Empty where nothing
 * of that kind is left, which the writer stores as no view: a run that sent a
 * line where a polygon was expected holds no outline. The diff of the run that
 * reads outlines measures the incoming one by the same expression.
 */
export function viewGeometrySql(role: ViewRole, geom: string): string {
  return `ST_Multi(ST_CollectionExtract(ST_MakeValid(${geom}), ${role === 'outline' ? 3 : 2}))`;
}

/**
 * The condition that keeps a writer's read to the places `$n` names (#3293):
 * the record `record` is of one of them. A run's after-step reads the outlines
 * and lines of the places it created or moved this way, never the whole world,
 * which a layer build reads.
 */
export function placesScopeSql(record: string, n: number): string {
  return `${record}.experience_id = ANY($${n}::int[])`;
}

/** What one write of a source's views did. */
export interface ViewsWritten {
  /** The places one of whose views was added, changed or removed, in id order; a view a claim keeps changes nothing. */
  changed: number[];
  /** How many records hold a view of the role once it is written. */
  held: number;
  /** The places keeping the outline read before, since the relation that draws it is broken now, by name and id. */
  broken: string[];
}

/**
 * One of the objects `refs` a view was read from is an area relation the layer
 * holds without a shape: osm2pgsql could not join its members into a ring, as
 * when an edit leaves a gap in a park's border (Virunga's relation 404784 on
 * 2026-12-30). A relation deleted, or no longer an area by its tags, is not.
 */
export function holdsBrokenAreaSql(refs: string): string {
  return `EXISTS (SELECT 1 FROM unnest(${refs}) ref
                    JOIN osm_objects o ON o.osm_type = 'R'
                     AND o.osm_id = CASE WHEN ref LIKE 'relation/%' THEN split_part(ref, '/', 2)::bigint END
                   WHERE o.geom IS NULL AND o.tags->>'type' IN ('multipolygon', 'boundary'))`;
}

/**
 * The views of a source, written. `viewsSql` yields one row per view the
 * source reads now: `record_id`, `geom` (any geometry, shaped here),
 * `object_refs` (`text[]`, the objects in `way/…` form), `tag_read`
 * (`text`, or NULL) and, of an outline, `object_names` (`text[]`, what the
 * objects are called, `osm_object_names()`, or NULL). `ownedSql` yields the `record_id` of every record whose
 * view of `role` this write decides, those the source reads now among them.
 * Both read the parameters `params`; the writer adds its own after them.
 *
 * `stillDrawnSql`, of a writer that reads the layer, yields the `record_id` of
 * the records that would hold an outline if their object had its shape. Such a
 * record keeps the view it holds while a relation it was read from is broken,
 * whatever else the source reads meanwhile: that is what is left of an outline
 * joined from several objects, or an object the reader falls back to, as from
 * a park's boundary to the buildings of its site relation. Only a read of every
 * object the view was read from replaces it. A record left out, one its kind
 * refuses for instance, loses its view as ever.
 */
export async function writeRecordViews(
  query: Queryable,
  write: {
    role: ViewRole; viewsSql: string; ownedSql: string; stillDrawnSql?: string; params: unknown[];
    door: Exclude<ViewDoor, 'commons'>; readAt: Date | string;
  },
): Promise<ViewsWritten> {
  const n = write.params.length;
  const names = write.role === 'outline' ? 'v.object_names' : 'NULL::text[]';
  const [role, door, readAt] = [`$${n + 1}::text`, `$${n + 2}::text`, `$${n + 3}::timestamptz`];
  const result = await query.query<{ place: number; changed: boolean; held: boolean; broken: string | null }>(
    `WITH owned AS MATERIALIZED (
       SELECT r.id AS record_id, r.experience_id AS place
         FROM source_records r WHERE r.id IN (${write.ownedSql})),
     locked AS MATERIALIZED (
       -- The claim and the view shown are read off the locked row itself: once
       -- the lock is granted, the row is the version a curator's claim committed
       -- during the wait wrote, which the statement's snapshot is not (db/locks.ts).
       SELECT e.id, CASE WHEN ${claimedSql('e', CLAIM[write.role])} THEN e.${SHOWN[write.role]} END AS kept_view
         FROM experiences e WHERE e.id IN (SELECT place FROM owned) ORDER BY e.id ${OBJECT_LOCK} OF e),
     kept AS MATERIALIZED (
       -- A view the place shows under a curator's claim, whose geometry no run rewrites or removes.
       SELECT g.id FROM record_geometries g
         JOIN owned ON owned.record_id = g.record_id
         JOIN locked ON locked.id = g.experience_id AND locked.kept_view = g.id
        WHERE g.role = ${role}),
     read AS MATERIALIZED (
       SELECT owned.record_id, owned.place, ${viewGeometrySql(write.role, 'v.geom')} AS geom,
              v.object_refs, v.tag_read, ${names} AS object_names
         FROM (${write.viewsSql}) v
         JOIN owned ON owned.record_id = v.record_id
        WHERE owned.place IN (SELECT id FROM locked)),
     broken AS MATERIALIZED (
       SELECT g.id, g.record_id, g.experience_id AS place
         FROM record_geometries g JOIN owned ON owned.record_id = g.record_id
        WHERE ${write.stillDrawnSql ? `g.role = ${role} AND g.origin = 'osm' AND g.record_id IN (${write.stillDrawnSql})
          AND ${holdsBrokenAreaSql('g.object_refs')}
          AND NOT EXISTS (SELECT 1 FROM read WHERE read.record_id = g.record_id AND NOT ST_IsEmpty(read.geom)
                                               AND read.object_refs @> g.object_refs)` : 'false'}),
     fresh AS MATERIALIZED (
       SELECT read.*, before.geom AS before_geom
         FROM read
         LEFT JOIN record_geometries before ON before.record_id = read.record_id AND before.role = ${role}
        WHERE NOT ST_IsEmpty(read.geom)
          AND (before.id IS NULL OR before.id NOT IN (SELECT id FROM kept UNION ALL SELECT id FROM broken))),
     written AS (
       INSERT INTO record_geometries (record_id, experience_id, role, geom, object_refs, tag_read, object_names, door, read_at)
       SELECT record_id, place, ${role}, geom, object_refs, tag_read, object_names, ${door}, ${readAt} FROM fresh
       ON CONFLICT (record_id, role) DO UPDATE
          SET geom = EXCLUDED.geom, object_refs = EXCLUDED.object_refs, tag_read = EXCLUDED.tag_read,
              object_names = EXCLUDED.object_names, door = EXCLUDED.door, read_at = EXCLUDED.read_at, missing_since = NULL, updated_at = now()
       RETURNING experience_id AS place),
     lost AS MATERIALIZED (
       SELECT g.id, g.experience_id AS place, g.id IN (SELECT id FROM kept) AS claimed
         FROM record_geometries g
         JOIN owned ON owned.record_id = g.record_id
        WHERE g.role = ${role} AND g.experience_id IN (SELECT id FROM locked) AND g.id NOT IN (SELECT id FROM broken)
          AND NOT EXISTS (SELECT 1 FROM read WHERE read.record_id = g.record_id AND NOT ST_IsEmpty(read.geom))),
     dropped AS (
       DELETE FROM record_geometries g USING lost WHERE g.id = lost.id AND NOT lost.claimed
       RETURNING g.experience_id AS place),
     marked AS (
       UPDATE record_geometries g SET missing_since = now(), updated_at = now()
         FROM lost WHERE g.id = lost.id AND lost.claimed AND g.missing_since IS NULL
       RETURNING g.experience_id AS place),
     refound AS (
       -- A kept view its source reads is not missing, and carries the tags and
       -- the names the source reads it by now: they say what names the place
       -- (a part's two ids, another place's own name, place_stands_at()), and
       -- an object that lost one names it no longer. Its geometry stays the
       -- claimed one.
       UPDATE record_geometries g
          SET missing_since = NULL, tag_read = now_read.tag_read, object_names = now_read.object_names, updated_at = now()
         FROM (SELECT DISTINCT ON (record_id) record_id, tag_read, object_names FROM read
                WHERE NOT ST_IsEmpty(geom) ORDER BY record_id) now_read
        WHERE g.id IN (SELECT id FROM kept) AND g.id NOT IN (SELECT id FROM broken) AND now_read.record_id = g.record_id
          AND (g.missing_since IS NOT NULL OR g.tag_read IS DISTINCT FROM now_read.tag_read
               OR g.object_names IS DISTINCT FROM now_read.object_names)
       RETURNING g.experience_id AS place)
     SELECT place, true AS changed, false AS held, NULL::text AS broken FROM dropped
     UNION ALL SELECT place, false, false, NULL FROM marked
     UNION ALL SELECT place, false, false, NULL FROM refound
     UNION ALL SELECT f.place, f.before_geom IS NULL OR NOT ST_OrderingEquals(f.before_geom, f.geom), true, NULL
       FROM fresh f WHERE f.place IN (SELECT place FROM written)
     UNION ALL SELECT k.experience_id, false, true, NULL FROM record_geometries k
                WHERE k.id IN (SELECT id FROM kept) AND k.id NOT IN (SELECT id FROM broken)
     UNION ALL SELECT b.place, false, true, e.name || ' (' || e.id || ')' FROM broken b JOIN experiences e ON e.id = b.place`,
    [...write.params, write.role, write.door, write.readAt],
  );
  return {
    changed: [...new Set(result.rows.filter(row => row.changed).map(row => row.place))].sort((a, b) => a - b),
    held: result.rows.filter(row => row.held).length,
    broken: [...new Set(result.rows.flatMap(row => row.broken ?? []))].sort((a, b) => a.localeCompare(b)),
  };
}

/** An outline a curator named, as `services/outlines/readOutline.ts` read it. */
export interface CuratorOutline {
  origin: 'osm' | 'commons';
  /** The object: `way/1155256213`, `Data:Ayutthaya.map`. */
  ref: string;
  /** The licence a Commons file states; null for OpenStreetMap's. */
  licence: string | null;
  door: ViewDoor;
  readAt: Date;
  /** The multipolygon as hex EWKB. */
  geom: string;
}

/** The claim a curator's word on an outline is: it keeps every run's view from the place. */
const claimOutline = (client: PoolClient, lock: LockedExperience) =>
  updateExperienceColumns(client, lock, [`curated_fields = ${withClaimSql('experiences', 'boundary')}`], []);

/**
 * The outline a curator named, on the locked place in the stead of whatever it
 * shows (ADR-0354 decision 2). The view goes in before the claim, so the place
 * never stands without an outline in between.
 */
export async function nameOutline(client: PoolClient, lock: LockedExperience, outline: CuratorOutline, curatorId: number): Promise<void> {
  await client.query(
    `INSERT INTO record_geometries (experience_id, role, geom, origin, object_refs, licence, door, read_at, curated_at, curated_by)
     VALUES ($1, 'outline', $2::geometry, $3, ARRAY[$4::text], $5, $6, $7, now(), $8)
     ON CONFLICT (experience_id) WHERE record_id IS NULL DO UPDATE
        SET geom = EXCLUDED.geom, origin = EXCLUDED.origin, object_refs = EXCLUDED.object_refs, licence = EXCLUDED.licence,
            door = EXCLUDED.door, read_at = EXCLUDED.read_at, curated_at = EXCLUDED.curated_at,
            curated_by = EXCLUDED.curated_by, updated_at = now()`,
    [lock.id, outline.geom, outline.origin, outline.ref, outline.licence, outline.door, outline.readAt, curatorId],
  );
  await claimOutline(client, lock);
}

/**
 * The locked place without an outline, by a curator's word: the one a curator
 * named goes, what is shown is taken off, and the claim then keeps every
 * source's from coming back (`place_ground_views()`, ADR-0354 decision 2).
 */
export async function removeOutline(client: PoolClient, lock: LockedExperience): Promise<void> {
  await client.query('DELETE FROM record_geometries WHERE experience_id = $1 AND record_id IS NULL', [lock.id]);
  await client.query('SELECT place_ground_views($1, true)', [lock.id]);
  await claimOutline(client, lock);
}

/** The locked place's outline back with its sources: the claim goes, and the curator's outline with it (`ground_follows_claims()`). */
export async function handOutlineBack(client: PoolClient, lock: LockedExperience): Promise<void> {
  await updateExperienceColumns(client, lock, [`curated_fields = ${withoutClaimSql('experiences', 'boundary')}`], []);
}

/**
 * What a merge does with a curator's word on the folded place's outline: the
 * survivor has it now; or the survivor shows another outline, of the record
 * `keeps`, which the caller makes its choice; or nothing.
 */
export type CarriedOutlineWord = { word: 'taken' } | { word: 'other'; keeps: number } | null;

/**
 * A curator's word on the folded place's outline, given to the place it is
 * folded into where no curator spoke of that one's (ADR-0354 decision 6). The
 * outline named is copied. One taken off is taken off the survivor too, where
 * that shows the same object or nothing, so it does not come in with its
 * record. A survivor that shows another outline keeps it with no claim, which
 * would call a source's outline a curator's. Called before the records move.
 * The folded place keeps its own word.
 */
export async function carryOutlineWord(
  client: PoolClient, folded: LockedExperience, survivor: LockedExperience,
): Promise<CarriedOutlineWord> {
  const { rows: [word] } = await client.query<{ carried: boolean; named: boolean; other: number | null }>(
    `SELECT NOT ${claimedSql('s', 'boundary')} AND NOT ${shownByPartsSql('s')} AND ${claimedSql('f', 'boundary')} AS carried,
            EXISTS (SELECT 1 FROM record_geometries n WHERE n.experience_id = f.id AND n.record_id IS NULL) AS named,
            (SELECT shown.record_id FROM record_geometries shown
              WHERE shown.id = s.boundary_view_id
                AND NOT EXISTS (SELECT 1 FROM record_geometries off WHERE off.experience_id = f.id AND off.role = 'outline'
                                   AND off.object_refs && shown.object_refs)) AS other
       FROM experiences f
       JOIN experiences s ON s.id = $2
      WHERE f.id = $1`,
    [folded.id, survivor.id],
  );
  if (!word.carried) return null;
  if (!word.named) {
    if (word.other !== null) return { word: 'other', keeps: word.other };
    await removeOutline(client, survivor);
    return { word: 'taken' };
  }
  await client.query(
    `INSERT INTO record_geometries (experience_id, role, geom, origin, object_refs, licence, door, read_at, curated_at, curated_by)
     SELECT $2, role, geom, origin, object_refs, licence, door, read_at, curated_at, curated_by
       FROM record_geometries WHERE experience_id = $1 AND record_id IS NULL`,
    [folded.id, survivor.id],
  );
  await claimOutline(client, survivor);
  return { word: 'taken' };
}

/**
 * The places whose outline from the source `sourceId` stands on a relation
 * broken now, by name and id: what a run that writes its outlines one by one
 * names in its closing line once they are all written (#3876).
 */
export async function brokenOutlines(query: Queryable, sourceId: number): Promise<string[]> {
  const kept = await query.query<{ place: string }>(
    `SELECT e.name || ' (' || e.id || ')' AS place
       FROM record_geometries g
       JOIN source_records r ON r.id = g.record_id
       JOIN experiences e ON e.id = g.experience_id
      WHERE r.source_id = $1 AND g.role = 'outline' AND g.origin = 'osm' AND ${holdsBrokenAreaSql('g.object_refs')}
      ORDER BY e.name, e.id`,
    [sourceId],
  );
  return kept.rows.map(row => row.place);
}
