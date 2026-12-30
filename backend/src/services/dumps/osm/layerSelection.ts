/**
 * What the OpenStreetMap layer keeps (ADR-0134 decisions 2 and 3), stated
 * once: the tags that select an object, and the objects the catalogue names,
 * which are kept whatever their tags.
 *
 * The selection is written as an `osmium tags-filter` expression file, and
 * the layer's flex style (`layer.lua`) reads the same file to decide which of
 * the objects osmium let through become rows: osmium also passes the nodes a
 * kept way is drawn from and the members of a kept relation, which give the
 * geometry and are not rows themselves. One file, so the cut and the rows
 * cannot disagree.
 */

import { isOsmObject } from '@tyr/shared/identifiers';
import { pool } from '../../../db/index.js';
import { linedItems } from '../../../db/pathWriter.js';
import { OSM_KEEP_WKT } from '../../sync/archaeology/siteClasses.js';
import { BRIDGES_SOURCE_ID } from '../../sync/bridges/source.js';
import { placeItems } from '../../sync/osm/namedOutlines.js';
import { ADMINISTRATIVE_TAGS, partItems } from '../../sync/osm/partOutlines.js';
import { surfacedItems } from '../../sync/osm/siteOutlines.js';
import { streetLinedItems } from '../../sync/osm/streetLines.js';
import type { KeepWkt } from '../../sync/osm/types.js';
import { CopyRefusal, pageNameFromUrl, PageCopy } from '../../wikivoyageExtract/pageCopy.js';
import { parseMapshapes } from '../../wikivoyageExtract/parser.js';

/** The `amenity` values of a café, a restaurant, a bar and their kin: what a traveller walks a lively street for (ADR-0191). */
export const VENUE_AMENITIES = ['cafe', 'restaurant', 'bar', 'pub', 'fast_food', 'ice_cream', 'biergarten'] as const;

/**
 * The selection, one `osmium tags-filter` expression per entry: a key on its
 * own keeps any value of it, `key=a,b` those values only, one entry per key
 * since the flex style reads one set of values for each. An address is not
 * among them: every house with an address would bring in most of the mapped
 * world's buildings, and an object kept for another tag keeps its `addr:*`
 * tags with the rest. The food-and-drink venues (`VENUE_AMENITIES`) are kept
 * as points, so a street's liveliness can be read from the venues near it
 * (ADR-0191).
 */
export const LAYER_SELECTION = [
  'wikidata',
  'wikipedia',
  'historic',
  'heritage',
  'archaeological_site',
  'ruins',
  `amenity=place_of_worship,${VENUE_AMENITIES.join(',')}`,
  'tourism',
  'man_made',
  'place',
  'boundary=protected_area,national_park',
  // A World Heritage site's own outline is read by its number (ADR-0232 decision 2, `siteOutlines.ts`).
  'ref:whc',
] as const;

/** The expression file `osmium tags-filter -e` and the flex style read: every selector, for nodes, ways and relations. */
export function selectionFile(): string {
  const lines = LAYER_SELECTION.map(selector => `nwr/${selector}`);
  return `${lines.join('\n')}\n`;
}

/**
 * Whether a build cut with `selection` kept every food-and-drink venue
 * (ADR-0191 decision 3): its `amenity` entry keeps the key whole or names each
 * of `VENUE_AMENITIES`. A build cut before ADR-0191 (`null`) kept a venue only
 * where another tag selected it, so a reader of venues leaves it unread.
 */
export function selectsVenues(selection: readonly string[] | null): boolean {
  const amenity = selection?.find((entry) => entry === 'amenity' || entry.startsWith('amenity='));
  if (amenity === undefined) return false;
  if (amenity === 'amenity') return true;
  const values = amenity.slice('amenity='.length).split(',');
  return VENUE_AMENITIES.every((value) => values.includes(value));
}

/**
 * Whether a build cut with `selection` kept every viewpoint (#3075), as
 * `selectsVenues` asks of the venues: its `tourism` entry keeps the key whole
 * or names `viewpoint`. A build that recorded no selection (`null`) is not
 * vouched for, and a reader of viewpoints leaves it unread.
 */
export function selectsTourism(selection: readonly string[] | null): boolean {
  const tourism = selection?.find((entry) => entry === 'tourism' || entry.startsWith('tourism='));
  if (tourism === undefined) return false;
  return tourism === 'tourism' || tourism.slice('tourism='.length).split(',').includes('viewpoint');
}

/**
 * The objects whose full geometry the layer keeps (ADR-0136): those a kind's
 * keep rule draws, which today is Archaeology's alone — a ruin, a dig, or the
 * protected area drawn around one. The objects that carry an item
 * `drawnItems` lists are kept whole too (ADR-0157, ADR-0212, ADR-0242). The
 * whole rule is `keep()` in `layer.lua`: a street's line or area
 * (`streetOf()`) and whatever `whole()` admits, the site relations' area
 * members among them. Every other object keeps a point.
 */
export const LAYER_DRAWN: KeepWkt = OSM_KEEP_WKT;

/**
 * The drawn rule as the flex style reads it, one key a line: `key=a,b` draws
 * those values, a key on its own draws any value but `no` (`ruins`,
 * `archaeological_site`), the five clauses every door spells; and `ref:whc`,
 * whose areas are a World Heritage site's own outline (ADR-0232 decision 2,
 * `siteOutlines.ts`), which no door reads live.
 */
export function drawnFile(): string {
  const valued = (key: string, values: string[]) => (values.length ? [`${key}=${values.join(',')}`] : []);
  const lines = [
    ...valued('historic', LAYER_DRAWN.historic),
    'ruins',
    'archaeological_site',
    ...valued('man_made', LAYER_DRAWN.manMade),
    ...valued('boundary', LAYER_DRAWN.boundary),
    'ref:whc',
  ];
  return `${lines.join('\n')}\n`;
}

/**
 * Whether a layer cut with the drawn rule `drawn` keeps the full geometry of
 * every object `keep` asks one for. A layer cut before ADR-0136 (`null`) kept
 * every one. A reader asking for more asks those outlines live.
 */
export function layerDraws(drawn: KeepWkt | null, keep: KeepWkt): boolean {
  if (drawn === null) return true;
  const within = (asked: string[], kept: string[]) => asked.every(value => kept.includes(value));
  return within(keep.historic, drawn.historic) && within(keep.manMade, drawn.manMade) && within(keep.boundary, drawn.boundary);
}

/**
 * The tags an area a part's or a place's item alone would draw keeps its point by, as
 * the flex style reads them, one entry a line (`ADMINISTRATIVE_TAGS`).
 */
export function administrativeFile(): string {
  return `${ADMINISTRATIVE_TAGS.join('\n')}\n`;
}

/** A Wikidata item as the store of region shapes keys it, never a Commons map file. */
const ITEM = /^Q[1-9]\d*$/;

/** The items whose objects the layer keeps whole, in the three lists a build counts apart. */
export interface DrawnItems {
  /** The items the world-view imports name: each region's own. */
  named: string[];
  /** The other items the `{{mapshape}}`s on those regions' Wikivoyage pages list. */
  listed: string[];
  /** The items of the places Bridges & engineering marvels admits, passed or waiting for a curator, whose line places them (ADR-0212, ADR-0235, `db/pathWriter.ts`). */
  lined: string[];
  /** The items of the squares Squares & streets admits, passed or waiting for a curator, whose area is their outline (ADR-0232 decision 2, ADR-0235, `siteOutlines.ts`). */
  surfaced: string[];
  /** The items of the streets and promenades Squares & streets admits, passed or waiting for a curator, whose ways, relations and pedestrian areas are their line (ADR-0240, `streetLines.ts`). */
  streetLined: string[];
  /** The items of the parts of the serial World Heritage sites, whose area is a part's outline by its item where no tag names it (ADR-0242 decision 2, `partOutlines.ts`): an area carrying one is kept whole unless it is an administrative boundary (`administrativeFile`); a line, a route or a closed way tagged `area=no` stays a point. */
  parts: string[];
  /** The items of the places of every other kind, whose area is their outline where it lies away from their point (ADR-0357, `namedOutlines.ts`): kept whole as a part's is. */
  placed: string[];
}

/**
 * The Wikidata items whose objects the layer also keeps whole (ADR-0157,
 * ADR-0158): a region is matched by its shape, and the store of region shapes
 * is filled from the layer once a build is swapped in (`layerShapes.ts`).
 * They are the items the world-view imports name, each region's own, and the
 * items each `{{mapshape}}` on a region's Wikivoyage page lists (#2105): the
 * mapshape match draws a child region as the union of those outlines, most
 * often districts no import names. An item an import names or a page lists
 * for the first time is drawn from the next build; until then the region is
 * matched by its markers. Beside them, the items of the bridges, tunnels,
 * dams and aqueducts Bridges & engineering marvels admits, whose line is
 * read from the layer after the swap and places them (ADR-0212), and the
 * items of the squares Squares & streets admits, whose area is read as their
 * outline after the swap (ADR-0232 decision 2), and the items of the streets
 * and promenades it admits, whose ways and relations are read as their line
 * after the swap, wherever they run (ADR-0240): an arrival still waiting for
 * a curator among them, so a waiting square's card shows its surface and a
 * waiting bridge or street holds its line for its placement (ADR-0235).
 * And the items of the parts of serial World Heritage sites, whose areas are
 * read as a part's outline after the swap (ADR-0242 decision 2), save an
 * administrative boundary carrying one, which stays a point as no part's
 * ground, as does a line or a route; and so the items of the places of every
 * kind that reads no outline of its own (ADR-0357). Those are no region's, so the store of region shapes never reads
 * them.
 */
export async function drawnItems(): Promise<DrawnItems> {
  const result = await pool.query<{ item: string | null; source_url: string | null }>(
    'SELECT DISTINCT source_external_id AS item, source_url FROM region_import_state',
  );
  const named = new Set(result.rows.map(row => row.item).filter((item): item is string => item !== null && ITEM.test(item)));
  const titles = result.rows.map(row => (row.source_url ? pageNameFromUrl(row.source_url) : null));
  const listed = new Set(await mapshapeItems(titles.filter((title): title is string => title !== null)));
  const lined = await linedItems(BRIDGES_SOURCE_ID);
  const surfaced = await surfacedItems();
  const streetLined = await streetLinedItems();
  const parts = await partItems();
  const placed = await placeItems();
  return { named: [...named].sort(), listed: [...listed].filter(item => !named.has(item)).sort(), lined, surfaced, streetLined, parts, placed };
}

/**
 * The items the mapshapes of the pages `titles` list, read from the kept copy
 * of English Wikivoyage (#2089), so a build asks the live site nothing; none
 * while no copy is kept, and the regions are then drawn by their own items.
 */
async function mapshapeItems(titles: string[]): Promise<string[]> {
  let copy: PageCopy;
  try {
    copy = await PageCopy.open();
  } catch (error) {
    if (error instanceof CopyRefusal) return [];
    throw error;
  }
  const items: string[] = [];
  for (const title of new Set(titles)) {
    const page = await copy.article(title);
    if (page) items.push(...parseMapshapes(page.wikitext).flatMap(shape => shape.wikidataIds).filter(item => ITEM.test(item)));
  }
  return items;
}

/** `node/123` as `osmium getid` names it, `n123`; null for anything that is not an OSM object. */
export function getidOf(ref: string): string | null {
  if (!isOsmObject(ref)) return null;
  const [kind, id] = ref.split('/');
  return `${kind[0]}${id}`;
}

/**
 * What `osmium getid` cuts beside an object the catalogue names: `-r`, the
 * nodes and members it is drawn from, so its geometry is whole.
 */
export const PINNED_CUT = ['-r'] as const;

/**
 * Every OSM object the catalogue names, as `osmium getid` names them: the
 * object a place's OSM facts were read from and the one its extent was drawn
 * from (`metadata.osm.object` and `extentFrom`, ADR-0059 decision 2), and the
 * one a famous person's marker is (`metadata.markerObject`, ADR-0277). A cached
 * OSM answer names nothing beyond the selection: it was asked by a `wikidata`
 * tag or by the dig tags, both of which select.
 */
export async function pinnedObjects(): Promise<string[]> {
  const result = await pool.query<{ ref: string }>(
    `SELECT DISTINCT refs.ref
       FROM experiences e
       CROSS JOIN LATERAL (VALUES (e.metadata->'osm'->>'object'), (e.metadata->'osm'->>'extentFrom'),
                                 (e.metadata->'markerObject'->>'object')) AS refs(ref)
      WHERE e.metadata ?| ARRAY['osm', 'markerObject'] AND refs.ref IS NOT NULL`,
  );
  return result.rows.map(row => getidOf(row.ref)).filter((id): id is string => id !== null).sort();
}
