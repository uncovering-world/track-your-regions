/**
 * The members of the site relations that carry a World Heritage number, which
 * the layer keeps whole (#2742, ADR-0233 decision 2). A site relation groups
 * objects and draws nothing itself: Bremen's Town Hall and Roland carries its
 * number (`ref:whc=1087`) only on relation 16138006, whose members are the
 * Roland (way 111389011) and the Town Hall (relation 2190791, a building
 * multipolygon). The union of the members that are areas is ground a mapper
 * drew, so the style keeps each listed member whole and names the site
 * relations it belongs to (`site_relations`), and `siteOutlines.ts` reads the
 * union for a site with no area of its own.
 *
 * Two steps of the build read them:
 * - **the cut**: `osmium tags-filter` adds a matching relation's members but
 *   not a member relation's own members, so the site relations the layer in
 *   place holds are cut through `osmium getid -r` beside the objects the
 *   catalogue names (`heldSiteRelations`), and a member multipolygon is cut
 *   whole. A site relation new in this planet is cut one level deep until the
 *   next build;
 * - **the pass over the cut**: `osmium tags-filter -R r/ref:whc` to OPL lists
 *   every site relation's member list (`siteMembersOf`), which reaches the
 *   style as a file (`OSM_LAYER_SITE_MEMBERS`).
 */

import { pool } from '../../../db/index.js';

/** The file the style reads the site relations' members from, in the cut's directory. */
export const SITE_MEMBERS_FILE = 'site-members.txt';

/** The `osmium tags-filter` arguments of the pass over the cut: the relations carrying a number, without their members, as OPL. */
export const SITE_RELATIONS_FILTER = ['-R', 'r/ref:whc', '-f', 'opl'] as const;

/**
 * Decode an OPL string: `%` encloses a character's hexadecimal code
 * (`%20%` for a space, `%2c%` for a comma).
 */
function oplText(value: string): string {
  return value.replace(/%([0-9a-fA-F]+)%/g, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)));
}

/** The tags of an OPL object, from its `T` field: `type=site,ref:whc=1087`. */
function oplTags(field: string): Map<string, string> {
  const tags = new Map<string, string>();
  if (field === '') return tags;
  for (const pair of field.split(',')) {
    const at = pair.indexOf('=');
    if (at > 0) tags.set(oplText(pair.slice(0, at)), oplText(pair.slice(at + 1)));
  }
  return tags;
}

/**
 * Each member of a site relation carrying a World Heritage number, as
 * `osmium getid` names it (`w111389011`), with the site relations it is a
 * member of (`relation/16138006`), read from the OPL of the relations that
 * carry a number. A relation of another type (a multipolygon, a boundary)
 * is an area of its own and lists nothing; a node member is never an area
 * and is left out.
 */
export function siteMembersOf(opl: string): Map<string, string[]> {
  const members = new Map<string, string[]>();
  for (const line of opl.split('\n')) {
    if (!line.startsWith('r')) continue;
    const fields = line.split(' ');
    const id = fields[0].slice(1);
    const tags = oplTags(fields.find(field => field.startsWith('T'))?.slice(1) ?? '');
    const list = fields.find(field => field.startsWith('M'))?.slice(1) ?? '';
    if (!/^[1-9]\d*$/.test(id) || tags.get('type') !== 'site' || !tags.has('ref:whc') || list === '') continue;
    for (const member of list.split(',')) {
      const match = /^([wr])([1-9]\d*)@/.exec(member);
      if (!match) continue;
      // OPL's type letter and id are how `osmium getid` and the style name the object.
      const key = `${match[1]}${match[2]}`;
      const relations = members.get(key) ?? [];
      const relation = `relation/${id}`;
      if (!relations.includes(relation)) relations.push(relation);
      members.set(key, relations);
    }
  }
  return members;
}

/** The members as the style reads them, one a line: `w111389011\trelation/16138006,relation/…`. */
export function siteMembersFile(members: Map<string, string[]>): string {
  const lines = [...members].sort(([a], [b]) => a.localeCompare(b)).map(([key, relations]) => `${key}\t${relations.join(',')}`);
  return lines.length > 0 ? `${lines.join('\n')}\n` : '';
}

/**
 * The site relations carrying a World Heritage number that the layer in place
 * holds, as `osmium getid` names them (`r16138006`): cut with every level of
 * their members. None where no layer was ever loaded.
 */
export async function heldSiteRelations(): Promise<string[]> {
  const result = await pool.query<{ ref: string }>(
    `SELECT 'r' || o.osm_id AS ref FROM osm_objects o
      WHERE o.osm_type = 'R' AND o.tags ? 'ref:whc' AND o.tags->>'type' = 'site'
      ORDER BY o.osm_id`,
  );
  return result.rows.map(row => row.ref);
}
