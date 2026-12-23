/**
 * Each source's outline and line of a place, on that source's record
 * (`record_geometries`, ADR-0232 decision 2, ADR-0146): the table's one writer
 * (ADR-0069). Its callers: Archaeology's run for the dig outline it read, of a
 * site it admits (`services/sync/experienceUpsert.ts`) and of one it refuses
 * (`services/sync/archaeology/refusedOutlines.ts`, ADR-0236), the layer build
 * for the lines of Bridges & engineering marvels (`db/pathWriter.ts`) and of
 * Squares & streets' streets and promenades (`services/sync/osm/streetLines.ts`,
 * ADR-0240), and the layer build for a World Heritage site's and a square's own
 * outline (`services/sync/osm/siteOutlines.ts`) and a serial site's parts'
 * (`services/sync/osm/partOutlines.ts`), which a run's after-step also reads
 * for the places it moved (`services/sync/osm/placesOutlines.ts`, #3293), and
 * live for a bridge, a street or a square the layer was not cut for
 * (`services/sync/osm/liveOutlines.ts`, ADR-0278).
 *
 * A writer states what its source reads now, one view per record, and the
 * records whose view it decides; this module writes the difference. A view the
 * source no longer reads is deleted, unless the place shows it under a
 * curator's claim on its outline or line, which keeps it and marks it missing
 * (ADR-0146 decision 4); a view the place shows under such a claim never has
 * its geometry rewritten either, only the tags the source reads it by now
 * (`tag_read`). Which view a place shows, and the copy of it in
 * `experiences.boundary` and `path`, follow by trigger (`place_ground_views()`,
 * `db/init/08-ground.sql`).
 *
 * The places whose views it may change are locked first, in id order, as
 * missing detection's mark locks them (`db/locks.ts`): a curator's write on one
 * of them waits for the statement, or the statement for it. A run's upsert
 * already holds its place's lock.
 */

import type { PoolClient } from 'pg';
import { claimedSql } from './claims.js';
import { OBJECT_LOCK } from './locks.js';

/** What a view is of: a place's own outline, or its line. A buffer zone no source gives yet. */
export type ViewRole = 'outline' | 'line';

/** The door OpenStreetMap answered through (ADR-0134): the layer, or a live read. */
export type ViewDoor = 'local' | 'qlever' | 'overpass';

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
}

/**
 * The views of a source, written. `viewsSql` yields one row per view the
 * source reads now: `record_id`, `geom` (any geometry, shaped here),
 * `object_refs` (`text[]`, the objects in `way/…` form) and `tag_read`
 * (`text`, or NULL). `ownedSql` yields the `record_id` of every record whose
 * view of `role` this write decides, those the source reads now among them.
 * Both read the parameters `params`; the writer adds its own after them.
 */
export async function writeRecordViews(
  query: Queryable,
  write: { role: ViewRole; viewsSql: string; ownedSql: string; params: unknown[]; door: ViewDoor; readAt: Date | string },
): Promise<ViewsWritten> {
  const n = write.params.length;
  const [role, door, readAt] = [`$${n + 1}::text`, `$${n + 2}::text`, `$${n + 3}::timestamptz`];
  const result = await query.query<{ place: number; changed: boolean; held: boolean }>(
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
              v.object_refs, v.tag_read
         FROM (${write.viewsSql}) v
         JOIN owned ON owned.record_id = v.record_id
        WHERE owned.place IN (SELECT id FROM locked)),
     fresh AS MATERIALIZED (
       SELECT read.*, before.geom AS before_geom
         FROM read
         LEFT JOIN record_geometries before ON before.record_id = read.record_id AND before.role = ${role}
        WHERE NOT ST_IsEmpty(read.geom)
          AND (before.id IS NULL OR before.id NOT IN (SELECT id FROM kept))),
     written AS (
       INSERT INTO record_geometries (record_id, experience_id, role, geom, object_refs, tag_read, door, read_at)
       SELECT record_id, place, ${role}, geom, object_refs, tag_read, ${door}, ${readAt} FROM fresh
       ON CONFLICT (record_id, role) DO UPDATE
          SET geom = EXCLUDED.geom, object_refs = EXCLUDED.object_refs, tag_read = EXCLUDED.tag_read,
              door = EXCLUDED.door, read_at = EXCLUDED.read_at, missing_since = NULL, updated_at = now()
       RETURNING experience_id AS place),
     lost AS MATERIALIZED (
       SELECT g.id, g.experience_id AS place, g.id IN (SELECT id FROM kept) AS claimed
         FROM record_geometries g
         JOIN owned ON owned.record_id = g.record_id
        WHERE g.role = ${role} AND g.experience_id IN (SELECT id FROM locked)
          AND NOT EXISTS (SELECT 1 FROM read WHERE read.record_id = g.record_id AND NOT ST_IsEmpty(read.geom))),
     dropped AS (
       DELETE FROM record_geometries g USING lost WHERE g.id = lost.id AND NOT lost.claimed
       RETURNING g.experience_id AS place),
     marked AS (
       UPDATE record_geometries g SET missing_since = now(), updated_at = now()
         FROM lost WHERE g.id = lost.id AND lost.claimed AND g.missing_since IS NULL
       RETURNING g.experience_id AS place),
     refound AS (
       -- A kept view its source reads is not missing, and carries the tags the
       -- source reads it by now: they say what names the place (a part's two
       -- ids, part_stands_at()), and an object that lost one names it no
       -- longer. Its geometry stays the claimed one.
       UPDATE record_geometries g SET missing_since = NULL, tag_read = now_read.tag_read, updated_at = now()
         FROM (SELECT DISTINCT ON (record_id) record_id, tag_read FROM read
                WHERE NOT ST_IsEmpty(geom) ORDER BY record_id) now_read
        WHERE g.id IN (SELECT id FROM kept) AND now_read.record_id = g.record_id
          AND (g.missing_since IS NOT NULL OR g.tag_read IS DISTINCT FROM now_read.tag_read)
       RETURNING g.experience_id AS place)
     SELECT place, true AS changed, false AS held FROM dropped
     UNION ALL SELECT place, false, false FROM marked
     UNION ALL SELECT place, false, false FROM refound
     UNION ALL SELECT f.place, f.before_geom IS NULL OR NOT ST_OrderingEquals(f.before_geom, f.geom), true
       FROM fresh f WHERE f.place IN (SELECT place FROM written)
     UNION ALL SELECT k.experience_id, false, true FROM record_geometries k WHERE k.id IN (SELECT id FROM kept)`,
    [...write.params, write.role, write.door, write.readAt],
  );
  return {
    changed: [...new Set(result.rows.filter(row => row.changed).map(row => row.place))].sort((a, b) => a - b),
    held: result.rows.filter(row => row.held).length,
  };
}
