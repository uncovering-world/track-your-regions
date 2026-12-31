/**
 * The outline a refused site keeps (ADR-0236): the area OpenStreetMap draws
 * around a site this run judged and refused, held on its Archaeology record
 * while another kind admits the place.
 *
 * An outline is a claim about the ground, not about admission. The Temple of
 * Peace in Rome is refused by Archaeology below the world bars and shown in
 * Places of worship, and its ruin's area (relation 1841167) is the place's
 * ground in either kind. The site door reads every candidate's objects before
 * the rule and the bars judge it (`collectSitesByFame`, `surroundingsSites.ts`),
 * so a refused site's area is read already; the item writer writes the outline
 * of an admitted one (`processSite`), and this writes a refused one's, through
 * the owner of the records' views (`db/recordGeometryWriter.ts`).
 *
 * A refused record whose place no other kind admits holds none, as ADR-0235
 * decision 2 has it; a refused record the run did not judge this time keeps the
 * outline last read while another kind admits its place.
 */

import type { Pool } from 'pg';
import { kindRecordSql, membershipAdmittedSql, MEMBERSHIPS, refusedKeepsGroundSql } from '../../../db/membership.js';
import { writeRecordViews } from '../../../db/recordGeometryWriter.js';
import type { OsmReaderName } from '../osm/types.js';
import type { FilteredEntity } from '../syncContract.js';
import { provenanceOf, type JudgedSite } from './sites.js';
import { siteExtent } from './siteTest.js';

const ARCHAEOLOGY_SOURCE_ID = 5;

/** What the site door read of one site it refused: the area it would draw, and where that was read. */
export interface RefusedOutline {
  qid: string;
  /** The area `siteExtent` chooses among the site's objects, or null where the map draws none. */
  extent: { ref: string; wkt: string; tags: Record<string, string> } | null;
  /** When the area was read, and through which door where its object names one. */
  readAt: string;
  door?: OsmReaderName;
}

/**
 * Every refused site the site door judged, with the outline it read. A
 * refusal the run made without reading the site's objects (a museum the
 * museum door refused, a site the frame never put to the rule) names none.
 * `judged` is each door's reading: the world door's and the surroundings
 * tier's.
 */
export function refusedOutlinesOf(
  refused: readonly FilteredEntity[],
  judged: readonly (ReadonlyMap<string, JudgedSite> | undefined)[],
  runReadAt: string,
): RefusedOutline[] {
  const out = new Map<string, RefusedOutline>();
  for (const { externalId: qid } of refused) {
    const reading = judged.map((door) => door?.get(qid)).find((one) => one !== undefined);
    if (!reading || out.has(qid)) continue;
    const extent = siteExtent(reading.objects, reading.at);
    out.set(qid, { qid, extent, ...provenanceOf(reading.objects, extent?.ref ?? null, runReadAt) });
  }
  return [...out.values()];
}

/** The door a view is stamped with: the area's own, else the run's. */
function viewDoor(outline: RefusedOutline, runDoor: OsmReaderName): OsmReaderName {
  return outline.door ?? runDoor;
}

/** No view at all: the statement for a write that only takes outlines away. */
const NO_VIEWS = 'SELECT NULL::integer AS record_id, NULL::geometry AS geom, NULL::text[] AS object_refs, NULL::text AS tag_read, NULL::text[] AS object_names WHERE false';

/** The refused records of Archaeology, in its kind: `$1` is the source. */
const REFUSED = (r: string) => `${r}.source_id = $1 AND ${kindRecordSql(r)} AND NOT ${membershipAdmittedSql(r)}`;

/** The refused records that hold an outline where the map draws one, and so keep it while its relation is broken (#3876). */
const KEEPS_GROUND = `SELECT r.id FROM ${MEMBERSHIPS} r WHERE ${REFUSED('r')} AND ${refusedKeepsGroundSql('r')}`;

/**
 * Write the outlines of the refused sites this run judged: the area read, on
 * the record of each one whose place another kind admits; none on a judged
 * site the map draws no area for, nor on any refused record whose place no
 * other kind admits. One statement per door and time the areas were read
 * through, since a view carries its own. `admitted` is what this run admits:
 * a record it admits again is still refused until the sweep restores it, and
 * keeps the outline its item writer just wrote. `pool` is handed in, so the
 * collection that builds the outlines imports no connection. Each statement
 * commits on its own, so the places whose shown outline may have changed are
 * handed to `onChanged` as each one commits: a later statement that throws
 * cannot lose them. Answers them too, every one, in id order.
 */
export async function writeRefusedOutlines(
  pool: Pick<Pool, 'query'>,
  outlines: readonly RefusedOutline[],
  run: { door: OsmReaderName; admitted: readonly string[]; onChanged?: (place: number) => void },
): Promise<number[]> {
  const runDoor = run.door;
  const changed = new Set<number>();
  const record = (places: readonly number[]) => {
    for (const place of places) {
      changed.add(place);
      run.onChanged?.(place);
    }
  };
  const byRead = new Map<string, RefusedOutline[]>();
  for (const outline of outlines) {
    if (!outline.extent) continue;
    const key = `${viewDoor(outline, runDoor)} ${outline.readAt}`;
    byRead.set(key, [...(byRead.get(key) ?? []), outline]);
  }
  for (const group of byRead.values()) {
    const written = await writeRecordViews(pool, {
      role: 'outline',
      viewsSql: `SELECT r.id AS record_id, ST_GeomFromText(v.wkt, 4326) AS geom, ARRAY[v.ref] AS object_refs, NULL::text AS tag_read,
                          osm_object_names(v.tags::jsonb) AS object_names
                   FROM unnest($2::text[], $3::text[], $4::text[], $5::text[]) AS v(item, wkt, ref, tags)
                   JOIN ${MEMBERSHIPS} r ON r.external_id = v.item AND ${REFUSED('r')}
                  WHERE ${refusedKeepsGroundSql('r')}`,
      ownedSql: `SELECT r.id FROM ${MEMBERSHIPS} r WHERE ${REFUSED('r')} AND r.external_id = ANY($2::text[])`,
      stillDrawnSql: KEEPS_GROUND,
      params: [
        ARCHAEOLOGY_SOURCE_ID, group.map((o) => o.qid), group.map((o) => o.extent!.wkt), group.map((o) => o.extent!.ref),
        group.map((o) => JSON.stringify(o.extent!.tags)),
      ],
      door: viewDoor(group[0], runDoor),
      readAt: group[0].readAt,
    });
    record(written.changed);
  }
  // Only the records holding an outline are taken, so a refused record with none locks no place.
  const gone = await writeRecordViews(pool, {
    role: 'outline',
    viewsSql: NO_VIEWS,
    ownedSql: `SELECT r.id FROM ${MEMBERSHIPS} r
                WHERE ${REFUSED('r')}
                  AND EXISTS (SELECT 1 FROM record_geometries g WHERE g.record_id = r.id AND g.role = 'outline')
                  AND (r.external_id = ANY($2::text[]) OR NOT ${refusedKeepsGroundSql('r')})
                  AND r.external_id <> ALL($3::text[])`,
    stillDrawnSql: KEEPS_GROUND,
    params: [ARCHAEOLOGY_SOURCE_ID, outlines.filter((o) => !o.extent).map((o) => o.qid), run.admitted],
    door: 'local',
    readAt: new Date(),
  });
  record(gone.changed);
  return [...changed].sort((a, b) => a - b);
}
