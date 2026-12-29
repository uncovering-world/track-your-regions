/**
 * By whose readers a World Heritage Site is known (#3797).
 *
 * The item UNESCO's number leads to is often about the listing, and nobody reads that one: "Mont-Saint-Michel
 * and its Bay" has a handful of readers, the island's own article hundreds of thousands. So a site is known by
 * whichever is best known of its own items and of these:
 *
 * - an item Wikidata gives the site's own number, or says is a part of the site or has it as a part;
 * - an article whose title is a run of words of the site's name and which stands where the site does;
 * - a place of the catalogue that stands inside the site: the Eiffel Tower on the banks of the Seine.
 *
 * What is of one part of a site is counted on the part's own record: Bath's readers are the City of Bath's, not those of
 * all the Great Spa Towns of Europe, so that a country's list ranks the site by the parts in it (#3814).
 *
 * What is far larger than the site says nothing of it: a country, a city or an island of many people, the river
 * a delta is named after, the town a single church stands in.
 */

import { pool } from '../../db/index.js';
import { membershipAdmittedSql, MEMBERSHIPS, WORLD_HERITAGE_SOURCE_ID } from '../../db/membership.js';
import { BEST } from './subset/entities.js';
import { onEarthSql } from './subset/kit.js';

/** A country (`Q6256`) and a sovereign state (`Q3624078`): San Marino is not its old town. */
const COUNTRIES = ['Q6256', 'Q3624078'];
const SETTLEMENT = 'Q486972';
const RIVER = 'Q4022';
/** A town up to this size is known by its old centre, as Salamanca is; it is where the OECD's small urban areas end. */
const TOWN_PEOPLE = 200_000;
/** A site named after a town is that town from this size on; a smaller one is a building or a square in it, as Speyer Cathedral is. */
const TOWN_FROM_HA = 3;
/** The criteria a site of nature is listed by; a reserve named after a town is not the town. */
const NATURE = ['(vii)', '(viii)', '(ix)', '(x)'];
/**
 * A larger city still counts where its name is the site's and the site has room for all of it, at the density the OECD
 * takes for a city, 1,500 people a square kilometre: Venice stands whole in the 702 of its lagoon.
 */
const CITY_PEOPLE_A_HA = 15;
/** An island or a district of more people is more than the site on it: Antigua is not its dockyard. */
const LAND_PEOPLE = 50_000;
/** How far from the site a thing its name says may stand; a site larger than that reaches as far as twice its own radius. */
const NAMED_WITHIN_M = 15_000;
/** An item Wikidata ties to a site is of the part it stands this near to, the nearest one; farther from all of them, of the site. */
const OF_A_PART_WITHIN_M = 3_000;
/** An outline of less than this share of the area UNESCO gives is of something else: Venice's is of two of its quarters. */
const OUTLINE_SHARE = 0.25;
/**
 * A site no outline tells of is taken for a circle of its own area, or for one round each of its parts that share
 * the area equally. No circle is larger than this: what is near the middle of a large site is in it, what is far may not be.
 * A larger site of parts is scattered over the land between them, so nothing round a part is taken for the site's.
 */
const CIRCLE_UP_TO_HA = 1_500;
/** The longest run of words read as a title. */
const TITLE_WORDS = 7;

interface Site { id: number; place: number; number: string; name: string; items: string[] }
interface Candidate { id: number; item: string; named: boolean }

/** Every run of words of a site's name that may be the title of an article: from a capital on, across no comma. */
export function titlesIn(name: string): string[] {
  const titles = new Set<string>();
  for (const phrase of name.split(/[,:;()/]/)) {
    const words = phrase.split(/\s+/).filter(Boolean);
    words.forEach((word, from) => {
      if (!/^\p{Lu}/u.test(word)) return;
      for (let to = from + 1; to <= Math.min(from + TITLE_WORDS, words.length); to += 1) titles.add(words.slice(from, to).join(' '));
    });
  }
  return [...titles];
}

async function heritageSites(): Promise<Site[]> {
  const sites = await pool.query<Site>(
    `SELECT m.id, m.experience_id AS place, m.external_id::text AS number, e.name::text AS name, m.wikidata_items::text[] AS items
       FROM ${MEMBERSHIPS} m JOIN experiences e ON e.id = m.experience_id
      WHERE m.source_id = $1 AND cardinality(m.wikidata_items) > 0`,
    [WORLD_HERITAGE_SOURCE_ID],
  );
  return sites.rows;
}

/** What Wikidata ties to a site: its number, a part of it, what it is a part of being the site. */
async function statedItems(sites: readonly Site[]): Promise<Candidate[]> {
  const found = await pool.query<Candidate>(
    `WITH site AS (SELECT * FROM unnest($1::int[], $2::text[]) AS s(id, number)),
          own AS (SELECT * FROM unnest($3::int[], $4::text[]) AS o(id, item))
     SELECT s.id, c.subject AS item, false AS named
       FROM site s JOIN wikidata_claims c ON c.property = 'P757' AND c.rank >= 0
        AND c.value #>> '{}' IN (s.number, s.number || 'bis', s.number || 'rev')
     UNION
     SELECT o.id, c.value_item, false FROM own o
       JOIN wikidata_claims c ON c.subject = o.item AND c.property = 'P527' AND c.rank >= 0 AND c.value_item IS NOT NULL
     UNION
     SELECT o.id, c.subject, false FROM own o
       JOIN wikidata_claims c ON c.value_item = o.item AND c.property = 'P361' AND c.rank >= 0`,
    [
      sites.map(site => site.id), sites.map(site => site.number),
      sites.flatMap(site => site.items.map(() => site.id)), sites.flatMap(site => site.items),
    ],
  );
  return found.rows;
}

async function namedItems(sites: readonly Site[]): Promise<Candidate[]> {
  const titles = sites.flatMap(site => titlesIn(site.name).map(title => ({ id: site.id, title })));
  const found = await pool.query<Candidate>(
    `SELECT DISTINCT t.id, l.id AS item, true AS named
       FROM unnest($1::int[], $2::text[]) AS t(id, title)
       JOIN wikidata_sitelinks l ON l.site = 'enwiki' AND l.title = t.title`,
    [titles.map(({ id }) => id), titles.map(({ title }) => title)],
  );
  return found.rows;
}

/**
 * The parts of the sites whose records `records` selects, as `(site, record, pin, parts)`: the part's own record in its
 * whole, where it stands and how many the site has. A part readers are not shown is none: no list reads its record. A part with no record in a
 * whole counts for the site, and one of two sites on its record in each. The one part of a site is the site: Vienna's centre has the Ring Road
 * for its only part, and St. Stephen's Cathedral is not the Ring Road's.
 */
const partsSql = (records: string): string => `
       SELECT s.id AS site, CASE WHEN n.parts = 1 THEN s.id ELSE COALESCE(r.id, s.id) END AS record, e.pin, n.parts
         FROM ${MEMBERSHIPS} s JOIN whole_leaves wl ON wl.whole_id = s.experience_id AND wl.offered JOIN experiences e ON e.id = wl.leaf_id
         LEFT JOIN LATERAL (SELECT p.id FROM ${MEMBERSHIPS} p WHERE p.experience_id = wl.leaf_id AND p.whole_id IS NOT NULL
                             ORDER BY p.whole_id = s.experience_id DESC, p.id LIMIT 1) r ON true
         JOIN LATERAL (SELECT COUNT(*) AS parts FROM whole_leaves a WHERE a.whole_id = s.experience_id AND a.offered) n ON true
        WHERE s.id IN (${records})`;

/**
 * Of what was found, what is no larger than its site and has a place on the Earth, near the site where only the name led
 * to it. The dingo, which Wikidata has as a part of K'gari, has none.
 */
async function thatFit(found: readonly Candidate[]): Promise<Candidate[]> {
  const fit = await pool.query<Candidate>(
    `WITH found AS (SELECT * FROM unnest($1::int[], $2::text[], $3::boolean[]) AS f(id, item, named)),
          part AS (${partsSql('SELECT DISTINCT id FROM found')}),
          item AS (
            SELECT i.item,
                   EXISTS (SELECT 1 FROM wikidata_claims c JOIN wikidata_class_closure k ON k.class = c.value_item
                            WHERE c.subject = i.item AND c.property = 'P31' AND c.rank >= 0 AND k.ancestor = ANY($4::text[])) AS country,
                   EXISTS (SELECT 1 FROM wikidata_claims c JOIN wikidata_class_closure k ON k.class = c.value_item
                            WHERE c.subject = i.item AND c.property = 'P31' AND c.rank >= 0 AND k.ancestor = $5) AS settlement,
                   EXISTS (SELECT 1 FROM wikidata_claims c JOIN wikidata_class_closure k ON k.class = c.value_item
                            WHERE c.subject = i.item AND c.property = 'P31' AND c.rank >= 0 AND k.ancestor = $9) AS river,
                   (SELECT MAX((c.value ->> 'amount')::numeric) FROM wikidata_claims c
                     WHERE c.subject = i.item AND c.property = 'P1082' AND c.rank >= 0 AND c.value ? 'amount' AND ${BEST('c')}) AS people
              FROM (SELECT DISTINCT item FROM found) i)
     SELECT DISTINCT COALESCE(part.record, f.id) AS id, f.item, f.named
       FROM found f JOIN item USING (item)
       JOIN ${MEMBERSHIPS} m ON m.id = f.id
       LEFT JOIN record_heritage_inscriptions h ON h.record_id = m.id
       JOIN LATERAL (
         SELECT (array_agg(p.point ORDER BY p.point <-> COALESCE(m.accepted_location, m.reported_location), p.point))[1] AS point,
                array_agg(p.point) AS points FROM (
           SELECT ST_SetSRID(ST_MakePoint((c.value ->> 'longitude')::float8, (c.value ->> 'latitude')::float8), 4326) AS point
             FROM wikidata_claims c
            WHERE c.subject = f.item AND c.property = 'P625' AND c.rank >= 0 AND c.value ? 'latitude' AND ${onEarthSql('c')}) p
         HAVING COUNT(*) > 0) stands ON true
       LEFT JOIN LATERAL (
         SELECT p.record FROM part p CROSS JOIN unnest(stands.points) AS at(point)
          WHERE NOT f.named AND p.site = f.id AND ST_DWithin(p.pin::geography, at.point::geography, $13)
          ORDER BY p.pin::geography <-> at.point::geography, p.record LIMIT 1) part ON true
      WHERE NOT item.country
        AND COALESCE(item.people, 0) <= CASE
              WHEN item.settlement AND f.named THEN GREATEST($6::int, h.area_ha * $12::int)
              WHEN item.settlement THEN $6::int ELSE $7::int END
        AND NOT item.river
        AND (NOT (f.named AND item.settlement) OR (h.area_ha >= $10::int AND NOT h.criteria::text[] <@ $11::text[]))
        AND (NOT f.named OR ST_DWithin(COALESCE(m.accepted_location, m.reported_location)::geography, stands.point::geography,
              GREATEST($8::float8, 2 * sqrt(COALESCE(h.area_ha, 0) * 10000 / pi()))))`,
    [
      found.map(({ id }) => id), found.map(({ item }) => item), found.map(({ named }) => named),
      COUNTRIES, SETTLEMENT, TOWN_PEOPLE, LAND_PEOPLE, NAMED_WITHIN_M,
      RIVER, TOWN_FROM_HA, NATURE, CITY_PEOPLE_A_HA, OF_A_PART_WITHIN_M,
    ],
  );
  return fit.rows;
}

/** The catalogue's places inside each site, by their items: within its outline, or where none tells of it within a circle of its area. */
async function itemsInside(sites: readonly Site[]): Promise<Array<{ id: number; item: string }>> {
  const inside = await pool.query<{ id: number; item: string }>(
    `WITH site AS (
       SELECT s.id, s.place, CASE WHEN h.area_ha IS NULL OR e.area_km2 * 100 >= h.area_ha * $5::float8 THEN e.boundary END AS boundary,
              e.boundary IS NOT NULL AS drawn, COALESCE(m.accepted_location, m.reported_location) AS pin, h.area_ha
         FROM unnest($1::int[], $2::int[]) AS s(id, place)
         JOIN experiences e ON e.id = s.place
         JOIN ${MEMBERSHIPS} m ON m.id = s.id
         LEFT JOIN record_heritage_inscriptions h ON h.record_id = s.id),
          part AS (${partsSql('SELECT id FROM site')}),
          centre AS (
       SELECT site.id, site.pin, site.area_ha AS hectares FROM site
        WHERE site.boundary IS NULL AND site.area_ha IS NOT NULL AND NOT EXISTS (SELECT 1 FROM whole_leaves wl WHERE wl.whole_id = site.place AND wl.offered)
       UNION ALL
       SELECT part.record, part.pin, site.area_ha / part.parts FROM site JOIN part ON part.site = site.id
        WHERE NOT site.drawn AND site.area_ha <= $3::int),
          circle AS (SELECT id, pin, sqrt(LEAST(hectares, $3::int) * 10000 / pi()) AS radius FROM centre),
          stands AS (
       SELECT site.id, e.id AS place FROM site JOIN experiences e ON ST_Intersects(site.boundary, e.pin)
       UNION
       SELECT circle.id, e.id FROM circle JOIN experiences e
           ON ST_DWithin(circle.pin, e.pin, circle.radius / 20000) AND ST_DWithin(circle.pin::geography, e.pin::geography, circle.radius))
     SELECT DISTINCT s.id, i.item
       FROM stands s
       JOIN ${MEMBERSHIPS} m ON m.experience_id = s.place AND m.source_id <> $4 AND m.whole_id IS NULL AND ${membershipAdmittedSql('m')}
       CROSS JOIN LATERAL unnest(CASE WHEN m.external_id ~ '^Q[1-9][0-9]*$' THEN ARRAY[m.external_id::text] ELSE m.wikidata_items::text[] END) AS i(item)`,
    [sites.map(site => site.id), sites.map(site => site.place), CIRCLE_UP_TO_HA, WORLD_HERITAGE_SOURCE_ID, OUTLINE_SHARE],
  );
  return inside.rows;
}

/** Beside its own items, those each World Heritage Site and each of its parts is known by, by the id of its record. */
export async function heritageKnownBy(): Promise<Map<number, string[]>> {
  const sites = await heritageSites();
  const found = [...await statedItems(sites), ...await namedItems(sites)];
  const known = new Map<number, string[]>();
  for (const { id, item } of [...await thatFit(found), ...await itemsInside(sites)]) known.set(id, [...known.get(id) ?? [], item]);
  return known;
}
