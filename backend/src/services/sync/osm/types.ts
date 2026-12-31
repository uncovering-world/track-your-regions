/**
 * What an OpenStreetMap object is to this catalogue, and the shapes an answer
 * arrives in.
 *
 * Kind-agnostic on purpose: this module knows that an object has an id, a set
 * of tags and possibly a polygon, and nothing about archaeology. Which tags
 * mean *ruin* and which mean *a town people live in* is the kind's
 * (`archaeology/classes.ts`), because a second kind reading OSM will draw a
 * different line through the same keys and must not have to fork the reader to
 * do it.
 *
 * The provenance shape ADR-0059 decision 2 asks for is built from `ref`: the
 * object (`node/way/relation` and id), the tag read, and the date. `ref` is
 * therefore spelled the way a person quotes one — `way/423938794` — rather than
 * as the URI osm2rdf answers with.
 */

import type { SparqlBinding } from '../wikidataUtils.js';

export type OsmKind = 'node' | 'way' | 'relation';

/**
 * The doors OpenStreetMap is read through: QLever's mirror, the public
 * Overpass instances, or the layer the dump worker cuts from the planet
 * (`localOsm.ts`, ADR-0134), by the name an operator writes in `OSM_READER`.
 */
export type OsmReaderName = 'qlever' | 'overpass' | 'local';

/** One mapped object carrying `wikidata=<item>`. */
export interface OsmObject {
  /** `way/423938794` — what a reason names and an extent is credited to. */
  ref: string;
  kind: OsmKind;
  /** Only the keys asked for, only where the object carries them. */
  tags: Record<string, string>;
  /** `POLYGON`, `POINT`, … read off the first characters of the WKT; null where the object has none. */
  geometryType: string | null;
  /** The full WKT, only for the objects the query's own rule sends it for. */
  wkt: string | null;
  /**
   * Where the object was read and as of when, where a run reads through more
   * than one door (the layer, with Overpass for what it cannot vouch for,
   * ADR-0134 decision 5); absent, the run's one door at the run's time.
   */
  source?: { door: OsmReaderName; asOf: string };
  /**
   * The object once showed the place and no longer carries its item (ADR-0359,
   * `keptObjects.ts`). It keeps the place standing and draws nothing: whose
   * outline it is now, the map does not say.
   */
  keptFrom?: true;
}

/**
 * The tags one question asks for.
 *
 * `name` is here because a refusal a curator reads is better for saying what
 * OSM calls the thing, and with `name:en` because an outline that carries the
 * place's own name says where the place stands (ADR-0352), and `natural` because a lake tagged `natural=water` is
 * how the measurement told Lake Bled from a ruin. `amenity` and `building` say
 * a place is used today — a congregation, residents — which a dig tag on the
 * same item does not undo (#1352: Reims Cathedral, Lingaraja Temple). `museum`
 * is what the map says a museum is about (#889): `museum=archaeological` on the
 * Altes Museum, `museum=art` on the Cleveland Museum of Art. `opening_hours` says
 * visitors are let in, which is one of the things the map's visit witness
 * reads (#1768, `visit/witnesses.ts`). `site_type` is deliberately
 * absent: the tagging wiki does not document it for `historic=archaeological_site`
 * and it was unused across all 1,544 objects measured on 2026-09-14.
 */
export const OSM_TAG_KEYS = [
  'historic', 'place', 'archaeological_site', 'ruins', 'heritage',
  'tourism', 'boundary', 'man_made', 'natural', 'name', 'name:en', 'amenity', 'building', 'museum', 'opening_hours',
] as const;

/**
 * Which objects a question may send a geometry for; the kind decides the
 * values, and every reader spells the same rule in its own language
 * (`qleverOsm.ts`, `overpassOsm.ts`).
 */
export interface KeepWkt {
  /** `historic` values that mean a ruin. */
  historic: string[];
  /** `man_made` values that mean one. */
  manMade: string[];
  /** `boundary` values worth an extent — a protected area, never an administrative one. */
  boundary: string[];
}

/**
 * The tags that name a dig or ruins, for the enumeration (#895): which
 * `historic` values, and which keys by their presence. The kind decides the
 * values (`archaeology/siteClasses.ts`), as it does for `KeepWkt`.
 */
export interface DigTags {
  historic: string[];
  keys: string[];
}

/**
 * What the enumeration answers: every object tagged as a dig or as ruins,
 * filed under the item its `wikidata` tag names — or, where it carries only a
 * `wikipedia` tag, under that article as `lang:Title`, for the caller to
 * resolve. An object carrying both is filed under the item alone.
 */
export interface OsmDigs {
  byItem: Map<string, OsmObject[]>;
  byArticle: Map<string, OsmObject[]>;
}

/** The name a tag's column goes by in a SPARQL answer, where a variable holds no colon: `name:en` is `name_en`. */
export function tagColumn(key: string): string {
  return key.replace(/[^a-z0-9_]/g, '_');
}

/** A tag value may be spliced into a query only if it is one. */
const TAG_VALUE = /^[a-z0-9_:-]+$/;

/**
 * The values, once each is known to be a plain tag value.
 *
 * Every reader splices these into query text — a SPARQL `IN` list, an
 * Overpass regular expression — so the one thing checked here is that no
 * value can close a string or mean anything to a parser: lowercase letters,
 * digits, `_`, `:` and `-`, which is what OSM tag values are.
 */
export function assertTagValues(values: string[]): string[] {
  for (const value of values) {
    if (!TAG_VALUE.test(value)) {
      throw new Error(`${value} is not an OSM tag value this reader will ask for`);
    }
  }
  return values;
}

const OBJECT_URI = /^https:\/\/www\.openstreetmap\.org\/(node|way|relation)\/(\d+)$/;

/**
 * The object a `?s` binding names, or nothing.
 *
 * Nothing rather than a guess: osm2rdf's subjects include changesets and
 * metadata nodes, and a reference the catalogue stores has to be one a person
 * can open.
 */
export function osmRefOf(uri: string): { ref: string; kind: OsmKind } | null {
  const match = OBJECT_URI.exec(uri);
  if (!match) return null;
  return { ref: `${match[1]}/${match[2]}`, kind: match[1] as OsmKind };
}

/**
 * Whether a WKT string is an extent this catalogue can store.
 *
 * `experiences.boundary` is a `MultiPolygon`, so a point, a line and a
 * geometry collection are not extents — and a collection is what a relation of
 * mixed members answers with (the Acropolis of Athens, measured). Read off the
 * text rather than parsed: the whole of what is needed is the type word in
 * front, and parsing a megabyte of coordinates to learn it would be work for
 * nothing.
 */
export function wktIsPolygonal(wkt: string | null): boolean {
  if (!wkt) return false;
  return /^\s*(POLYGON|MULTIPOLYGON)\s*\(/i.test(wkt);
}

/** The geometry type word of a WKT prefix (`POLYGON((26.` → `POLYGON`), or null. */
function typeOf(prefix: string | undefined): string | null {
  if (!prefix) return null;
  const word = /^\s*([A-Z]+)/i.exec(prefix);
  return word ? word[1].toUpperCase() : null;
}

/**
 * The keys this reader asked for, taken off one row onto one object.
 *
 * The first value of each key wins, as the pool parses do: a key carrying two
 * values on one object cross-multiplies in SPARQL, and a second row about the
 * same object must not overwrite what the first said.
 */
function mergeTags(row: SparqlBinding, tags: Record<string, string>): void {
  for (const key of OSM_TAG_KEYS) {
    const value = row[tagColumn(key)]?.value;
    if (value && tags[key] === undefined) tags[key] = value;
  }
}

/**
 * One answer's rows folded into the map, each under the item that was asked
 * about.
 *
 * Only items already in the map are filled, and every asked item is in it
 * before the question is sent: absence from the map means the caller never
 * asked, and an empty list means OSM maps nothing carrying this item. A row
 * about anything else is dropped with no key invented for it — a key nobody
 * asked about would be read later as an answer.
 *
 * Rows about one object are merged rather than listed twice: a key with two
 * values on one object cross-multiplies in SPARQL, and the first value of each
 * key is taken, as the pool parses do.
 */
export function foldOsmRows(rows: SparqlBinding[], into: Map<string, OsmObject[]>): void {
  for (const row of rows) {
    const qid = row.q?.value;
    if (!qid) continue;
    const objects = into.get(qid);
    if (!objects) continue;
    const named = osmRefOf(row.s?.value ?? '');
    if (!named) continue;
    let object = objects.find((o) => o.ref === named.ref);
    if (!object) {
      object = { ref: named.ref, kind: named.kind, tags: {}, geometryType: null, wkt: null };
      objects.push(object);
    }
    mergeTags(row, object.tags);
    object.geometryType ??= typeOf(row.geomType?.value);
    // The empty string is what the query binds where its own rule says not to
    // send the geometry. That is no geometry, not an empty one.
    const wkt = row.wkt?.value;
    if (wkt && object.wkt === null) object.wkt = wkt;
  }
}

/** One object of an answer, found under its key or started there. */
function objectUnder(into: Map<string, OsmObject[]>, key: string, named: { ref: string; kind: OsmKind }): OsmObject {
  const objects = into.get(key) ?? [];
  if (!into.has(key)) into.set(key, objects);
  let object = objects.find((o) => o.ref === named.ref);
  if (!object) {
    object = { ref: named.ref, kind: named.kind, tags: {}, geometryType: null, wkt: null };
    objects.push(object);
  }
  return object;
}

/**
 * The enumeration's rows folded by what each object carries: the item under
 * `?q`, else the article under `?wp` (#895). A row naming neither is dropped —
 * there is nothing to file it by. Rows about one object merge as
 * `foldOsmRows` merges them, first value of each key wins; the geometry is
 * never asked for here, so none is read.
 */
export function foldOsmDigRows(rows: SparqlBinding[]): OsmDigs {
  const digs: OsmDigs = { byItem: new Map(), byArticle: new Map() };
  for (const row of rows) {
    const named = osmRefOf(row.s?.value ?? '');
    if (!named) continue;
    const qid = row.q?.value;
    const article = row.wp?.value;
    if (!qid && !article) continue;
    const object = qid
      ? objectUnder(digs.byItem, qid, named)
      : objectUnder(digs.byArticle, article as string, named);
    mergeTags(row, object.tags);
  }
  return digs;
}

/**
 * The ground a polygonal WKT covers, as a number good for ranking: the
 * shoelace area of each polygon's outer ring less its holes, in degrees with
 * the longitudes scaled by the cosine of the latitude, so a shape at 60° north
 * is not read as wider than it is.
 *
 * Not a measurement anybody stores — PostGIS measures the chosen polygon
 * properly the moment it is written (`area_km2`) — and enough to tell the
 * Nazca Lines' 774 km² World Heritage zone from the 0.0015 km² ruin object
 * inside it. Anything that is not polygonal covers nothing.
 */
export function wktAreaOf(wkt: string | null): number {
  return ringsOf(wkt).reduce((area, ring) => area + (ring.hole ? -ringArea(ring.text) : ringArea(ring.text)), 0);
}

/** Each ring of a polygonal WKT, as its text, and whether it is a hole. */
function ringsOf(wkt: string | null): Array<{ text: string; hole: boolean }> {
  if (!wktIsPolygonal(wkt) || !wkt) return [];
  const rings: Array<{ text: string; hole: boolean }> = [];
  // A walk over the parentheses rather than a regular expression: each
  // polygon is `((outer), (hole), …)`, so a ring opened straight after a `(`
  // is an outer ring and adds, and one opened after a `,` is a hole and takes
  // away. Linear in the text, which a 60,000-character tracing asks for.
  let at = 0;
  for (;;) {
    const open = wkt.indexOf('(', at);
    if (open === -1) break;
    let next = open + 1;
    while (wkt[next] === ' ') next += 1;
    if (wkt[next] === '(') {
      at = next;
      continue;
    }
    const close = wkt.indexOf(')', open);
    if (close === -1) break;
    let before = open - 1;
    while (before >= 0 && wkt[before] === ' ') before -= 1;
    rings.push({ text: wkt.slice(open + 1, close), hole: wkt[before] !== '(' });
    at = close + 1;
  }
  return rings;
}

const vertices = (ring: string): Array<readonly [number, number]> => ring.split(',').map((pair) => {
  const [lon, lat] = pair.trim().split(' ').filter(Boolean).map(Number);
  return [lon, lat] as const;
});

/** Metres in one degree of latitude, on the sphere of `distanceMeters` (`@tyr/shared/moves`). */
const DEGREE_METRES = (Math.PI / 180) * 6_371_000;

/**
 * How far a point lies from the ground a polygonal WKT covers, in metres: 0 on
 * it, a hole being no ground, and infinite where the WKT is not polygonal. Flat
 * around the point, so good near it and only a rough size far away.
 */
export function wktDistance(wkt: string | null, at: { lat: number; lon: number }): number {
  const scale = Math.cos((at.lat * Math.PI) / 180);
  let nearest = Infinity;
  let inside = false;
  for (const { text } of ringsOf(wkt)) {
    const ring = vertices(text);
    // East and north of the point in metres, the ring as a whole taken the short way round the globe.
    const turns = Math.round((ring[0][0] - at.lon) / 360) * 360;
    const points = ring.map(([lon, lat]) => [(lon - turns - at.lon) * scale * DEGREE_METRES, (lat - at.lat) * DEGREE_METRES]);
    for (let i = 1; i < points.length; i++) {
      const [x1, y1] = points[i - 1];
      const [x2, y2] = points[i];
      if ((y1 > 0) !== (y2 > 0) && x1 - (y1 * (x2 - x1)) / (y2 - y1) > 0) inside = !inside;
      const length = (x2 - x1) ** 2 + (y2 - y1) ** 2;
      const along = length === 0 ? 0 : Math.min(1, Math.max(0, -(x1 * (x2 - x1) + y1 * (y2 - y1)) / length));
      nearest = Math.min(nearest, Math.hypot(x1 + along * (x2 - x1), y1 + along * (y2 - y1)));
    }
  }
  return inside ? 0 : nearest;
}

function ringArea(ring: string): number {
  const points = vertices(ring);
  if (points.length < 3 || points.some(([lon, lat]) => !Number.isFinite(lon) || !Number.isFinite(lat))) {
    return 0;
  }
  const meanLat = points.reduce((sum, [, lat]) => sum + lat, 0) / points.length;
  const scale = Math.cos((meanLat * Math.PI) / 180);
  let twice = 0;
  for (let i = 0; i < points.length; i++) {
    const [x1, y1] = points[i];
    const [x2, y2] = points[(i + 1) % points.length];
    twice += x1 * scale * y2 - x2 * scale * y1;
  }
  return Math.abs(twice) / 2;
}

/**
 * The object covering the most ground, by the area its WKT traces.
 *
 * By area and not by the length of the text: two polygons of one site differ
 * by how finely they are traced as much as by how much they enclose, and a
 * small ruin surveyed vertex by vertex would outweigh the park drawn around it
 * in four corners.
 */
export function largestByArea(objects: OsmObject[]): OsmObject | null {
  let best: OsmObject | null = null;
  let bestArea = 0;
  for (const object of objects) {
    if (!object.wkt) continue;
    const area = wktAreaOf(object.wkt);
    if (!best || area > bestArea) {
      best = object;
      bestArea = area;
    }
  }
  return best;
}
