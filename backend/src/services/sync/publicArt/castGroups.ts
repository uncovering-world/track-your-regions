/**
 * A group of casts is a whole of its casts, each a place of its own (#880,
 * ADR-0145 decision 2b, ADR-0232 decision 4). Wikidata keeps Rodin's *The Burghers of Calais* as a "group of
 * casts" with one coordinate of its own and the casts as parts (`P527`), each
 * an item with its own coordinate — Calais, Victoria Tower Gardens, Stanford —
 * and *The Thinker* as a group with no coordinate at all, over cast items that
 * name it as what they are part of (`P361`). The group carries the fame; the
 * casts carry the points, each keyed by its item's coordinate statement
 * (`castKey`).
 *
 * A cast is a part, an item naming the group by `P361`, or one naming it by
 * `P144`, `P629` or `P179` with the group's creator (`castPattern`), that has a coordinate of
 * its own and a placement that has not ended: a part with no
 * coordinate — the study of one figure — is no cast, and a cast whose every
 * `P276` carries an end time has left. It is called by where it stands, the
 * placement that holds, else by its own label, and judged by where it stands
 * (`placements`): the group is somebody else's only when every cast is (#2036).
 *
 * `fetchCastItems` is the live reader; `subsetCastItems` (`subset/castGroups.ts`)
 * the dump's; `attachCasts` writes what either read onto the pool entity.
 */

import { type Door, doorOf, values } from '../wikidataQueries.js';
import { readsSubset } from '../subset/reader.js';
import { subsetCastItems } from '../subset/castGroups.js';
import {
  extractQid, isQid, parseWktPoint, preferredCoordinate, statementIdOf, withCoordinate, LABEL_LANGS, type SparqlBinding,
} from '../wikidataUtils.js';
import type { CastItemReading } from '../subset/castGroups.js';
import { KILL_CLASSES, VETO_CLASSES } from './classes.js';
import { castKey, namingPart } from './castNaming.js';
import type { EntityFacts, PoolEntity } from './queries.js';

/** One cast of a group, standing where its point is. */
export interface CastItem {
  qid: string;
  /** The id of the cast item's coordinate statement, the cast's key in its work (`castKey`, ADR-0232 decision 4). */
  key: string;
  lat: number;
  lon: number;
  name: string | null;
  /** The cast's classes — what the group is read as, since its own say only "group of casts". */
  classes: string[];
  /** Where the cast stands (`P276`, the placements that hold): what the rule judges it by (#2036). */
  placements: string[];
}

interface CastReading {
  wkt: string | null;
  /** Every coordinate the cast's rows offered: what `wkt` is kept from. */
  coordinates: string[];
  /** Per coordinate, the statements stating it: what the kept one is keyed by. */
  statements: Map<string, Set<string>>;
  label: string | null;
  classes: Set<string>;
  /** Each placement named, and whether any best-rank statement still places the cast there. */
  placements: Map<string, { label: string | null; standing: boolean }>;
}

function castOf(qid: string, reading: CastReading): CastItem | null {
  const at = reading.wkt ? parseWktPoint(reading.wkt) : null;
  const key = reading.wkt ? castKey([...(reading.statements.get(reading.wkt) ?? [])]) : null;
  if (!at || !key) return null;
  const standing = [...reading.placements].filter(([, p]) => p.standing).map(([id]) => id);
  if (reading.placements.size && !standing.length) return null;
  const place = standing.length ? namingPart(standing) : null;
  return {
    qid,
    key,
    lat: at.lat,
    lon: at.lon,
    name: (place ? reading.placements.get(place)?.label : undefined) ?? reading.label,
    classes: [...reading.classes],
    placements: standing,
  };
}

/** A subset reading as the live reader answers it: the point parsed, the rest as read. */
function castFromSubset(reading: CastItemReading): CastItem | null {
  const at = parseWktPoint(reading.wkt);
  if (!at) return null;
  const { qid, key, name, classes, placements } = reading;
  return { qid, key, lat: at.lat, lon: at.lon, name, classes, placements };
}

/** One more row of the casts question folded into what is read of its cast. */
function readCastRow(reading: CastReading, cast: string, row: SparqlBinding): void {
  reading.coordinates = withCoordinate(reading.coordinates, row.coord?.value);
  reading.wkt = preferredCoordinate(reading.coordinates);
  if (row.coord?.value && row.coordStatement?.value) {
    reading.statements.set(row.coord.value,
      (reading.statements.get(row.coord.value) ?? new Set()).add(statementIdOf(row.coordStatement.value)));
  }
  reading.label ??= row.castLabel?.value && row.castLabel.value !== cast ? row.castLabel.value : null;
  const cls = extractQid(row.cls?.value ?? '');
  if (isQid(cls)) reading.classes.add(cls);
  const at = extractQid(row.at?.value ?? '');
  if (isQid(at)) {
    const placement = reading.placements.get(at) ?? { label: null, standing: false };
    if (row.atLabel?.value && !isQid(row.atLabel.value)) placement.label ??= row.atLabel.value;
    placement.standing = placement.standing || !row.ended?.value;
    reading.placements.set(at, placement);
  }
}

/** The rows of the casts question, grouped by group and cast. */
function readCastRows(rows: SparqlBinding[]): Map<string, Map<string, CastReading>> {
  const readings = new Map<string, Map<string, CastReading>>();
  for (const row of rows) {
    const group = extractQid(row.g?.value ?? '');
    const cast = extractQid(row.cast?.value ?? '');
    if (!isQid(group) || !isQid(cast)) continue;
    const ofGroup = readings.get(group) ?? new Map<string, CastReading>();
    const reading = ofGroup.get(cast) ?? {
      wkt: null, coordinates: [], statements: new Map(), label: null, classes: new Set(), placements: new Map(),
    };
    readCastRow(reading, cast, row);
    ofGroup.set(cast, reading);
    readings.set(group, ofGroup);
  }
  return readings;
}

/**
 * The pattern binding `?cast` to a cast of `group`, a SPARQL term: a part, an
 * item naming it as what it is part of, or an item with the group's creator
 * naming it as what it is based on, what it is an edition of or the series it
 * is in (`P144`, `P629`, `P179`): *The Thinker* in Buenos Aires names it by
 * `P629` alone, the one on Laeken Cemetery by `P179` (#2869, ADR-0355). A work
 * based on *The Thinker* by no one, or by someone else — the parody in
 * Greenwich — is another work (#2092, ADR-0155). One branch a property and
 * the maker joined, a row for each maker they share: over six groups the live
 * service answers this in a second, runs past its minute on the same test
 * written as `FILTER EXISTS`, and fails on a path of alternatives (2026-12-30).
 */
export function castPattern(group: string): string {
  const byItsCreator = ['P144', 'P629', 'P179'].map((property) =>
    `UNION { ?cast wdt:${property} ${group} ; wdt:P170 ?maker . ${group} wdt:P170 ?maker }`);
  return `{ ${group} wdt:P527 ?cast } UNION { ?cast wdt:P361 ${group} }
      ${byItsCreator.join('\n      ')}`;
}

/** The casts of each of `groups`, by group; a group with none has no entry. */
export async function fetchCastItems(door: Door, groups: string[]): Promise<Map<string, CastItem[]>> {
  const asked = groups.filter(isQid);
  const out = new Map<string, CastItem[]>();
  if (!asked.length) return out;
  const { sparql, step } = doorOf(door);
  await step();
  if (readsSubset(sparql)) {
    for (const [group, readings] of await subsetCastItems(asked)) {
      const casts = readings.flatMap((reading) => castFromSubset(reading) ?? []);
      if (casts.length) out.set(group, casts);
    }
    return out;
  }
  const rows = await sparql(`
    SELECT ?g ?cast ?castLabel ?coord ?coordStatement ?cls ?at ?atLabel ?ended WHERE {
      VALUES ?g { ${values(asked)} }
      ${castPattern('?g')}
      ?cast p:P625 ?coordStatement . ?coordStatement a wikibase:BestRank ; ps:P625 ?coord .
      OPTIONAL { ?cast wdt:P31 ?cls }
      OPTIONAL { ?cast p:P276 ?placement . ?placement a wikibase:BestRank ; ps:P276 ?at .
                 OPTIONAL { ?placement pq:P582 ?ended } }
      SERVICE wikibase:label { bd:serviceParam wikibase:language "${LABEL_LANGS}" }
    }`, { kind: 'edges', label: `the casts of ${asked.length} groups of casts` });
  for (const [group, ofGroup] of readCastRows(rows)) {
    const casts = [...ofGroup].flatMap(([qid, reading]) => castOf(qid, reading) ?? []);
    if (casts.length) out.set(group, casts);
  }
  return out;
}

/**
 * Write a group's casts onto its pool entity: every cast a `PoolCast`, the
 * casts' classes onto the group's facts (so the rule reads the Burghers as the
 * sculptures its casts are, but never as what would refuse it), and the first cast's point where the group has
 * none of its own, since the verdict reads a point.
 * Casts follow numeric item order so an equal-distance anchor is stable. The
 * group's own coordinate is not a cast: it stands on one of them.
 */
export function attachCasts(entity: PoolEntity, facts: EntityFacts | undefined, casts: readonly CastItem[]): void {
  if (!casts.length) return;
  const ordered = [...casts].sort((a, b) => Number(a.qid.slice(1)) - Number(b.qid.slice(1)));
  entity.casts = ordered.map(cast => ({
    key: cast.key, lat: cast.lat, lon: cast.lon, placeQid: cast.qid, placeLabel: cast.name,
    placements: cast.placements, classes: cast.classes,
  }));
  if (entity.lat === null || entity.lon === null) {
    entity.lat = ordered[0].lat;
    entity.lon = ordered[0].lon;
    entity.onEarth = true;
  }
  if (facts) {
    for (const cls of ordered.flatMap(cast => cast.classes)) {
      // What one cast is as well is no refusal of the work: *The Thinker* on a grave in Laeken is typed a tomb.
      if (KILL_CLASSES[cls] || VETO_CLASSES[cls]) continue;
      if (!facts.classes.includes(cls)) facts.classes.push(cls);
    }
  }
}
