/**
 * What the objects an outline was drawn from are called, for a curator who
 * reads "way/1155256213" and cannot tell what was drawn there (#3883): the
 * name OpenStreetMap gives it, the English one first, else what it is, "an
 * unnamed wall". Read off the layer in place, which asks no service. An object
 * a curator named that the layer does not hold is called as it was when named.
 */

import type { PoolClient } from 'pg';

/** The tags that say what an object is, the most telling first. */
const KIND_TAGS = [
  'historic', 'barrier', 'man_made', 'building', 'place', 'leisure', 'amenity', 'tourism',
  'natural', 'waterway', 'landuse', 'highway', 'area:highway', 'boundary',
] as const;
/** What a tag says by itself, where its value is only "yes". */
const BARE: Partial<Record<(typeof KIND_TAGS)[number], string>> = { historic: 'historic place', building: 'building' };

/** "wall" of barrier=wall, "building" of building=yes; null where no tag says what the object is. */
export function kindOfObject(tags: Record<string, string>): string | null {
  for (const key of KIND_TAGS) {
    const value = tags[key];
    // A value outside this form is somebody's free text and not the map's word for a kind.
    if (value && value !== 'yes' && /^[a-z][a-z_]{1,39}$/.test(value)) return value.replaceAll('_', ' ');
  }
  const bare = KIND_TAGS.find(key => tags[key] === 'yes' && BARE[key]);
  return bare ? BARE[bare]! : null;
}

/** By object, what it is called; an object nothing is known of is left out. `answeringId` holds the history of the place. */
export async function outlineObjectsCalled(
  db: Pick<PoolClient, 'query'>, answeringId: number, objects: readonly string[],
): Promise<Map<string, string>> {
  const { rows } = await db.query<{ object: string; tags: Record<string, string> | null; named: string | null }>(
    `SELECT asked.object, o.tags,
            (SELECT l.details->>'name' FROM experience_curation_log l
              WHERE l.experience_id = $2 AND l.action = 'outline_replaced' AND l.details->>'object' = asked.object
              ORDER BY l.id DESC LIMIT 1) AS named
       FROM (SELECT DISTINCT unnest($1::text[]) AS object) asked
       LEFT JOIN osm_objects o
         ON asked.object ~ '^(way|relation)/[0-9]{1,18}$'
        AND o.osm_type = CASE WHEN asked.object LIKE 'way/%' THEN 'W' ELSE 'R' END
        AND o.osm_id = CASE WHEN asked.object ~ '^(way|relation)/[0-9]{1,18}$' THEN split_part(asked.object, '/', 2)::bigint END`,
    [objects, answeringId],
  );
  const called = new Map<string, string>();
  for (const { object, tags, named } of rows) {
    const name = tags?.['name:en']?.trim() || tags?.name?.trim() || named;
    const kind = tags && kindOfObject(tags);
    if (name) called.set(object, name.slice(0, 200));
    else if (kind) called.set(object, `an unnamed ${kind}`);
  }
  return called;
}
