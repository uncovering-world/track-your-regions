/**
 * ADR-0359: the object that once showed a site on OpenStreetMap, found again by
 * its own id. A mapper renames an object or gives its `wikidata` tag to another
 * item, and the site it showed is read as mapped nowhere, though the ruin
 * stands where it stood. The catalogue remembers the object
 * (`metadata.osm.object`, or the element in the admission's evidence for a site
 * a ruin under its name showed), so it is asked for by id, whatever it is
 * called and whatever item it carries now.
 *
 * Read for the sites a source holds, and for those its run refused because the
 * map showed no ruin (`no-ruin`) with no curator's word on the membership: such
 * a refusal is the same loss, already written. A site never admitted is asked
 * for nowhere, since the run keeps no object for it.
 *
 * Read off the local layer (`osm_objects`, ADR-0134), whose selection pins the
 * object (`pinnedObjects`). With no layer in place a held site is answered as
 * last read (ADR-0175 decision 6), and a refused one not at all.
 */

import { isOsmObject } from '@tyr/shared/identifiers';
import { admissionPinnedSql, sourcePlacesSql } from '../../../db/membership.js';
import { pool } from '../../../db/index.js';
import { layerState } from '../../dumps/osm/layerTables.js';
import { objectOf } from './localOsm.js';
import type { NamedRuin } from './namedRuinsNear.js';
import type { OsmKind, OsmObject, OsmReaderName } from './types.js';

/** The object that once showed a site, still what the kind reads as one. */
export interface KeptObject {
  /** Marked `keptFrom`: it speaks for the site's standing and never for its outline. */
  object: OsmObject;
  /** Whether the source holds the site, or refused it for want of a ruin on the map. */
  standing: 'held' | 'refused';
  /** The tier the site was last admitted to. */
  tier: 'world' | 'surroundings';
  /**
   * The ruin under its name that showed a held site (ADR-0188), where no layer
   * is in place to read it again: its admission records it once more, since
   * nothing else remembers it. Its tag was never kept, so `object` says none.
   */
  lastNamed?: NamedRuin;
}

/** The kept object of each site that has one, by the source's id of the site. */
export type KeptObjects = ReadonlyMap<string, KeptObject>;

interface KeptRow {
  qid: string;
  held: boolean;
  tier: KeptObject['tier'];
  /** The object as the catalogue remembers it. */
  ref: string;
  /** The tag last read off it as `key=value`, where the site's own reading holds one. */
  tag: string | null;
  door: OsmReaderName | null;
  read_at: string | null;
  /** What it was called when last read as a kept object. */
  name: string | null;
  /** What the ruin under the site's name is called, where one showed it. */
  named: string | null;
  osm_type: string | null;
  osm_id: string | null;
  tags: Record<string, string> | null;
}

/** The object as last read, from the note on the site; null where the note holds no tag of it. */
function asLastRead({ ref, tag, door, read_at: readAt, name }: KeptRow): OsmObject | null {
  const at = tag?.indexOf('=') ?? -1;
  if (!isOsmObject(ref) || !tag || at < 1) return null;
  const kind = ref.split('/')[0] as OsmKind;
  const tags = { [tag.slice(0, at)]: tag.slice(at + 1), ...(name ? { name } : {}) };
  return { ref, kind, tags, geometryType: null, wkt: null, ...(door && readAt ? { source: { door, asOf: readAt } } : {}) };
}

/** The ruin under its name that showed a held site, as its admission recorded it; null where the site's note names an object of its own. */
function lastNamedOf({ held, ref, tag, named }: KeptRow): NamedRuin | null {
  return held && !tag && named && isOsmObject(ref) ? { ref, name: named } : null;
}

/**
 * The kept objects of a source's records of `type`, where `shows` still reads
 * the object as the kind's: its ruin or dig tag, for Archaeology's sites.
 */
export async function keptObjectsOf(sourceId: number, type: string, shows: (object: OsmObject) => boolean): Promise<KeptObjects> {
  const layer = await layerState();
  const result = await pool.query<KeptRow>(
    `WITH site AS (
       SELECT m.external_id AS qid, m.admission = 'admitted' AS held,
              CASE WHEN m.tier = 'surroundings' THEN 'surroundings' ELSE 'world' END AS tier,
              CASE WHEN e.metadata->'osm'->>'verdict' = 'ruin' THEN e.metadata->'osm' END AS note,
              m.admission_evidence AS evidence
         FROM ${sourcePlacesSql('e', 'm')}
        WHERE m.source_id = $1 AND m.type = $2 AND e.is_manual = FALSE
          AND (m.admission = 'admitted'
               OR (m.admission_code = 'no-ruin' AND m.admission_decided_by IS NULL AND NOT ${admissionPinnedSql('m')}))
     ),
     known AS (
       SELECT site.*, coalesce(note->>'object', CASE WHEN held THEN evidence->>'element' END) AS ref FROM site
     )
     SELECT k.qid, k.held, k.tier, k.ref, k.note->>'tag' AS tag, k.note->>'door' AS door, k.note->>'readAt' AS read_at,
            k.evidence->>'keptObject' AS name, k.evidence->>'namedRuin' AS named, o.osm_type, o.osm_id::text AS osm_id, o.tags
       FROM known k
       LEFT JOIN osm_objects o
         ON o.osm_type = CASE split_part(k.ref, '/', 1) WHEN 'node' THEN 'N' WHEN 'way' THEN 'W' WHEN 'relation' THEN 'R' END
        AND o.osm_id = CASE WHEN k.ref ~ '^(node|way|relation)/[0-9]{1,18}$' THEN split_part(k.ref, '/', 2)::bigint END
      WHERE k.ref IS NOT NULL
      ORDER BY k.qid`,
    [sourceId, type],
  );
  const withNoLayer = (row: KeptRow) => (row.held ? asLastRead(row) : null);
  const kept = new Map<string, KeptObject>();
  for (const row of result.rows) {
    const lastNamed = layer ? null : lastNamedOf(row);
    if (lastNamed) {
      const object: OsmObject = { ref: lastNamed.ref, kind: lastNamed.ref.split('/')[0] as OsmKind, tags: {}, geometryType: null, wkt: null, keptFrom: true };
      kept.set(row.qid, { object, standing: 'held', tier: row.tier, lastNamed });
      continue;
    }
    const object = layer ? inLayer(row, layer.currentTo) : withNoLayer(row);
    if (!object || !shows(object)) continue;
    kept.set(row.qid, { object: { ...object, keptFrom: true }, standing: row.held ? 'held' : 'refused', tier: row.tier });
  }
  return kept;
}

/** The object as the layer in place holds it; null where it holds none, so the object is gone. */
function inLayer({ osm_type, osm_id, tags }: KeptRow, currentTo: Date): OsmObject | null {
  if (!osm_type || !osm_id || !tags) return null;
  return objectOf({ osm_type, osm_id, tags, geometry_type: null, wkt: null }, currentTo.toISOString());
}
