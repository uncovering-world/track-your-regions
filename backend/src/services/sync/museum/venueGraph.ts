/**
 * The venue side of the works-first import: what Wikidata knows about every entity a work
 * points at, what that makes of it, and which pin survives when two of them are one visit.
 *
 * Three things here exist only because of how the tested modules compose, and no module's own
 * tests can see them:
 *
 *   - `ancestors` is the *transitive* `P361` closure. `placeArtwork` walks it as one hop, so a
 *     direct-parents function would fail to see that a branch two organisations below an owner
 *     is that owner's institution — and hand the work to the building one level up.
 *   - `survivorOf` walks the fold map to a fixed point. `computeFolds` records only immediate
 *     relationships and they chain, so a single lookup can name a venue that is itself gone.
 *   - `foldVenues` offers a venue's doors to `computeFolds` only after the venue test, the
 *     editorial exclusions and the organisation check (`isOrganisation`, #798) have had their
 *     say, and the graph has facts for a door only because the walk followed `P276` from an
 *     entity the rule's classes match. `pipeline.test.ts` and `venueGraph.test.ts` hold the
 *     cases.
 */

import { resolveVenue, type Resolution } from './resolveVenue.js';
import {
  computeFolds, CONTAINER_RADIUS_M, metresBetween, type Fold, type FoldCandidate,
} from './venueFolds.js';
import {
  HOLDING_CLASSES, isUmbrella, UMBRELLA_CLASSES, venueVerdict, type VenueFacts, type VenueRule,
} from './venueTest.js';
import { ART_CLASSES, EDITORIAL_OUT } from './artTest.js';
import {
  fetchEntityDetails,
  fetchEntityEdges,
  fetchMuseumParts,
  type EntityDetails,
  type EntityEdges,
  type MuseumPart,
} from './queries.js';
import { chunk, unique, type QueryRunner } from '../wikidataQueries.js';

const LOG_PREFIX = '[Museum Sync]';

/** How far `P361` is walked, both to find a venue and to know what an institution contains. */
export const VENUE_HOPS = 3;
const FACT_BATCH = 50;

export interface VenueGraph {
  details: Map<string, EntityDetails>;
  /**
   * Every entity's classes, parents and locations as fetched — what `facts`,
   * `parents` and `locations` read. On the graph so that `extendVenueGraph`
   * can go on from where the walk stopped rather than from nothing.
   */
  edges: Map<string, EntityEdges>;
  facts: (qid: string) => VenueFacts | undefined;
  parents: (qid: string) => string[];
  /** What an entity is located in (`P276`) — a candidate for its door, never walked for a venue. */
  locations: (qid: string) => string[];
  /** The full `P361` closure, which is what placement needs — see the file header. */
  ancestors: (qid: string) => ReadonlySet<string>;
  /**
   * The museums each door candidate counts among its parts, as fetched
   * (`fetchMuseumParts`) — on the graph for the reason `edges` is.
   */
  parts: Map<string, MuseumPart[]>;
  /**
   * Whether an entity is an organisation rather than a building (#798): some
   * museum it counts among its parts stands farther from it than the
   * container radius. The Staatliche Museen zu Berlin and the Staatliche
   * Kunstsammlungen Dresden are; Palazzo Pitti, the Petit Palais and the
   * Forbidden City are not. An organisation is never a door, whatever its
   * coordinate and its fame say — the umbrella's coordinate sits on one of its
   * houses, and an umbrella is routinely better known than any one branch.
   */
  isOrganisation: (qid: string) => boolean;
  /**
   * The house an entity's own coordinate sits on (#1617): the nearest of its
   * museum parts within the container radius, or none. What a museum network a
   * work names stands for (`resolveVenue`): the Museo Soumaya for Plaza Carso.
   */
  houseOf: (qid: string) => string | undefined;
}

/**
 * Follow `into` until it names a venue the fold map does not mention.
 *
 * `computeFolds` measures one relationship at a time and never chases it further, so its map
 * chains: a room folds into the gallery around it while that gallery folds into the palace
 * around it, and a container can independently be folded away as a same-spot duplicate of a
 * third record. A single lookup would hand the work to a venue that is itself gone.
 */
export function survivorOf(folds: Record<string, Fold>, qid: string): string {
  let current = qid;
  const seen = new Set<string>([qid]);
  while (folds[current]) {
    const next = folds[current].into;
    // Wikidata contains reciprocal P361 pairs; without this the walk never returns.
    if (seen.has(next)) break;
    seen.add(next);
    current = next;
  }
  return current;
}

/** Every `P361` ancestor, not just the parent — memoised, and safe on a cycle. */
function makeAncestors(parents: (qid: string) => string[]): (qid: string) => ReadonlySet<string> {
  const memo = new Map<string, Set<string>>();
  return (qid: string) => {
    const cached = memo.get(qid);
    if (cached) return cached;
    const found = new Set<string>();
    memo.set(qid, found);
    const queue = [...parents(qid)];
    while (queue.length) {
      const next = queue.pop() as string;
      if (found.has(next) || next === qid) continue;
      found.add(next);
      queue.push(...parents(next));
    }
    return found;
  };
}

/**
 * Facts for every entity a work names, and for every entity above those within reach of the
 * `P361` walk — a venue reached at hop 3 has to be judged by the same test as one named outright.
 *
 * An entity the rule's classes match has its location (`P276`) followed too, one hop like a
 * parent, so that the building a collection is housed in has facts when `foldVenues` asks
 * whether it is the door: no work names Palazzo Pitti, so nothing else brings it into the graph
 * (#781). Only from an entity the rule's classes match, because only those can be venues with a
 * door, and the location of anything else is a district or a city — which the walk would
 * otherwise fetch by the hundred.
 */
export async function loadVenueGraph(
  run: QueryRunner,
  seeds: string[],
  rule: VenueRule,
): Promise<VenueGraph> {
  const details = new Map<string, EntityDetails>();
  const edges = new Map<string, EntityEdges>();
  const parts = new Map<string, MuseumPart[]>();
  await walk(run, seeds, rule, details, edges);
  console.log(`${LOG_PREFIX} Venue candidates: ${details.size} entities`);
  await askParts(run, rule, edges, parts);
  await walkHouses(run, rule, details, edges, parts);
  return graphOver(details, edges, parts);
}

/**
 * The houses the networks among the entities stand for (#1617): a work names
 * the Museo Soumaya, a network of three museums, and the network's own
 * coordinate sits on Plaza Carso. That house is no seed and no parent of one,
 * so the walk never fetched it; it is walked here, so that `resolveVenue` can
 * judge it as it judges any venue.
 */
async function walkHouses(
  run: QueryRunner,
  rule: VenueRule,
  details: Map<string, EntityDetails>,
  edges: Map<string, EntityEdges>,
  parts: Map<string, MuseumPart[]>,
): Promise<void> {
  const house = houseAt(details, parts);
  const houses = [...edges.entries()]
    .filter(([, row]) => isUmbrella(row.classes))
    .map(([qid]) => house(qid))
    .filter((qid): qid is string => qid !== undefined && !edges.has(qid));
  if (houses.length) await walk(run, unique(houses), rule, details, edges);
}

/**
 * The house an entity's own coordinate sits on: the nearest of its museum
 * parts within the container radius, or none. An umbrella's item is placed on
 * one of its houses by Wikidata's editors — the Soumaya's on Plaza Carso, Tate's
 * on Millbank — and that house is what a visitor who follows the item finds.
 */
function houseAt(
  details: Map<string, EntityDetails>, parts: Map<string, MuseumPart[]>,
): (qid: string) => string | undefined {
  return (qid) => {
    const row = details.get(qid);
    if (!row || row.lat === null || row.lon === null) return undefined;
    const at = { qid, lat: row.lat, lon: row.lon, works: 0, sitelinks: 0 };
    const near = (parts.get(qid) ?? [])
      .map((part) => ({ qid: part.qid, metres: metresBetween(at, { ...part, works: 0, sitelinks: 0 }) }))
      .filter((part) => part.metres <= CONTAINER_RADIUS_M)
      .sort((a, b) => a.metres - b.metres);
    return near[0]?.qid;
  };
}

/**
 * The same graph with more entities in it: the walk above from `seeds`, over
 * the maps the graph already holds, fetching only what it does not know.
 *
 * For the venue-side read (#890, `venueSide.ts`): an object an admitted venue
 * holds can name a venue no pool work ever pointed at — the admitted venue
 * itself, where it entered by its class or its category and holds no pool
 * work — and placing the object needs that venue's facts and parents exactly as
 * placing a pool work does. A new graph object, because `ancestors` memoises
 * over what it has seen; the maps are shared, so a resolver made over the old
 * graph still answers about the entities it knew.
 *
 * Every seed is walked, known or not. A seed the earlier walk fetched at its
 * last hop is in `edges` with none of its parents — the walk exits after its
 * last fetch without expanding it — and a statement venue that landed there
 * needs `VENUE_HOPS` of `P361` from itself to resolve. The walk fetches only
 * what `edges` lacks, so a known seed costs map lookups and no query.
 */
export async function extendVenueGraph(
  run: QueryRunner,
  graph: VenueGraph,
  seeds: string[],
  rule: VenueRule,
): Promise<VenueGraph> {
  if (!seeds.length) return graph;
  await walk(run, unique(seeds), rule, graph.details, graph.edges);
  console.log(`${LOG_PREFIX} Venue candidates: ${graph.details.size} entities after the venue-side read`);
  await askParts(run, rule, graph.edges, graph.parts);
  await walkHouses(run, rule, graph.details, graph.edges, graph.parts);
  return graphOver(graph.details, graph.edges, graph.parts);
}

/**
 * The museum parts of every door candidate the graph holds and has not asked
 * about: what an entity the rule's classes match is part of or located in —
 * exactly what `foldVenues` offers the door rule — so the question is asked of
 * a few dozen entities, not of every district the walk passed through.
 */
async function askParts(
  run: QueryRunner,
  rule: VenueRule,
  edges: Map<string, EntityEdges>,
  parts: Map<string, MuseumPart[]>,
): Promise<void> {
  const candidates = new Set<string>();
  for (const [qid, row] of edges.entries()) {
    // An umbrella or a holding is asked about its own parts (#1617): whether a
    // collection typed a museum is one house or several (`VenueFacts.housesApart`),
    // and which house a network's coordinate sits on (`houseOf`).
    if (!parts.has(qid) && row.classes.some((c) => UMBRELLA_CLASSES[c] || HOLDING_CLASSES[c])) candidates.add(qid);
    if (!row.classes.some((c) => rule.classes.has(c))) continue;
    for (const door of [...row.parents, ...row.locations]) {
      if (!parts.has(door)) candidates.add(door);
    }
  }
  const batches = chunk([...candidates], FACT_BATCH);
  for (let i = 0; i < batches.length; i++) {
    run.phase(`Asking which door candidates are organisations, ${i + 1}/${batches.length}...`);
    await run.step();
    for (const [qid, found] of await fetchMuseumParts(run.sparql, batches[i])) parts.set(qid, found);
  }
}

/** The walk itself: `VENUE_HOPS` of `P361` from the seeds, and `P276` one hop from a venue-class entity. */
async function walk(
  run: QueryRunner,
  seeds: string[],
  rule: VenueRule,
  details: Map<string, EntityDetails>,
  edges: Map<string, EntityEdges>,
): Promise<void> {
  const nextOf = (qid: string): string[] => {
    const found = edges.get(qid);
    if (!found) return [];
    const matchesRule = found.classes.some((c) => rule.classes.has(c));
    return matchesRule ? [...found.parents, ...found.locations] : found.parents;
  };

  let frontier = unique(seeds);
  for (let hop = 0; hop <= VENUE_HOPS && frontier.length; hop++) {
    const todo = frontier.filter((qid) => !edges.has(qid));
    const batches = chunk(todo, FACT_BATCH);
    for (let i = 0; i < batches.length; i++) {
      run.phase(`Fetching venue facts, hop ${hop}, ${i + 1}/${batches.length}...`);
      await run.step();
      for (const [qid, row] of await fetchEntityDetails(run, batches[i])) {
        details.set(qid, row);
      }
      await run.step();
      for (const [qid, row] of await fetchEntityEdges(run.sparql, batches[i])) {
        edges.set(qid, row);
      }
    }
    // Every node of the frontier is expanded, fetched now or known before: a
    // walk that goes on from where an earlier one stopped (`extendVenueGraph`)
    // reaches nodes the first walk fetched at its last hop and never expanded,
    // and stopping there would leave a `P361` path unwalked and a venue-side
    // object unresolved. A node expanded twice costs nothing — its parents
    // are already in `edges`, and only what is not there is fetched.
    frontier = unique(frontier.flatMap(nextOf));
  }
}

/** The graph's readers over its maps: details, edges and the door candidates' parts. */
function graphOver(
  details: Map<string, EntityDetails>,
  edges: Map<string, EntityEdges>,
  parts: Map<string, MuseumPart[]>,
): VenueGraph {
  const parents = (qid: string) => edges.get(qid)?.parents ?? [];
  const locations = (qid: string) => edges.get(qid)?.locations ?? [];
  const isOrganisation = (qid: string): boolean => {
    const row = details.get(qid);
    if (!row || row.lat === null || row.lon === null) return false;
    const at = { qid, lat: row.lat, lon: row.lon, works: 0, sitelinks: 0 };
    return (parts.get(qid) ?? []).some((part) =>
      metresBetween(at, { ...part, works: 0, sitelinks: 0 }) > CONTAINER_RADIUS_M);
  };
  const facts = (qid: string): VenueFacts | undefined => {
    const row = details.get(qid);
    if (!row) return undefined;
    return {
      qid,
      classes: edges.get(qid)?.classes ?? [],
      lat: row.lat,
      lon: row.lon,
      housesApart: isOrganisation(qid),
    };
  };
  return {
    details, edges, facts, parents, locations, ancestors: makeAncestors(parents), parts, isOrganisation,
    houseOf: houseAt(details, parts),
  };
}

/** The verdict on a QID a work named, memoised — and the venue it stands for, if any. */
export function makeResolver(graph: VenueGraph, rule: VenueRule) {
  const memo = new Map<string, Resolution>();
  const resolution = (qid: string): Resolution => {
    let found = memo.get(qid);
    if (!found) {
      found = resolveVenue(qid, graph.facts, graph.parents, rule, VENUE_HOPS, graph.houseOf);
      memo.set(qid, found);
    }
    return found;
  };
  const resolve = (qid: string): string | null => {
    const found = resolution(qid);
    return 'venue' in found ? found.venue : null;
  };
  /** Whether a work located here stays here, unplaced (`VenueRule.readingRooms`). */
  const keptBack = (qid: string): boolean => {
    const found = resolution(qid);
    return 'readingRoom' in found && found.readingRoom === true;
  };
  /**
   * Whether the entity stands for a house rather than being a visit of its
   * own (#2207): a network resolved through the house at its coordinate
   * (`Resolution.house`), or a holding forgiven as a museum (ADR-0170
   * decision 1) that is `part of` a venue which resolves on its own — the
   * Antikensammlung Berlin, an `art collection` typed an archaeological
   * museum, part of the Pergamon, Altes and Neues Museums, whose coordinate
   * is the Altes Museum's while its works stand in the Pergamon Museum too.
   * A forgiven holding that is part of no such venue is the one-house museum
   * the forgiveness is for — the Frick Collection, the Carnegie Museum of
   * Art — and stands for nothing but itself; so is one whose only parent is
   * a network, which resolves through a house rather than as a venue of its
   * own, whether that house is this museum or a sister branch. Only a parent
   * that is a venue in its own right — the Pergamon Museum above the
   * Antikensammlung — makes the holding a stand-in. `placeArtwork` reads it
   * so a work whose location names a venue is not also placed where a
   * collection's coordinate happens to sit.
   */
  const standsForHouses = (qid: string): boolean => {
    const found = resolution(qid);
    if (!('venue' in found)) return false;
    if (found.house) return true;
    const holding = graph.facts(qid)?.classes.some((c) => HOLDING_CLASSES[c]) ?? false;
    return holding && graph.parents(qid).some((parent) => {
      const above = resolution(parent);
      return 'venue' in above && !above.house && above.venue !== found.venue;
    });
  };
  /**
   * Whether a location stands inside the venue (#3168): its own coordinate
   * within the container radius of the venue's, the radius a building is
   * folded into its door by. What `placeArtwork` reads a preferred room by,
   * whose `P361` names the building or nothing rather than the museum.
   */
  const standsWithin = (location: string, venue: string): boolean => {
    const room = graph.details.get(location);
    const house = graph.details.get(venue);
    if (!room || !house || room.lat === null || room.lon === null || house.lat === null || house.lon === null) return false;
    const at = (qid: string, lat: number, lon: number) => ({ qid, lat, lon, works: 0, sitelinks: 0 });
    return metresBetween(at(location, room.lat, room.lon), at(venue, house.lat, house.lon)) <= CONTAINER_RADIUS_M;
  };
  return { resolve, resolution, keptBack, standsForHouses, standsWithin };
}

/**
 * Which pins are one visit.
 *
 * The venues are those that actually received a work. A container holding nothing of its own
 * is not in this run's catalogue, and folding into it on the strength of `P361` alone would
 * invent a museum rather than merge two — which is how a city quarter once swallowed the museum
 * inside it. What such a container can be is a *door* (#781): the building or complex a
 * collection is housed in, offered to the door rule only when it would pass the venue test on
 * its own, is not an entity the editors excluded — the quarter that did the swallowing is
 * `EDITORIAL_OUT` for exactly that, and an entity kept out of the catalogue cannot be the door
 * to anything in it — and is not an organisation of several houses (`isOrganisation`, #798).
 * Whether it *is* the door — on the same site, and the better-known name —
 * is `computeFolds`'s measurement, not this function's. What it is handed for that is each
 * row's classes read as one fact: whether Wikidata types it an art museum (ADR-0234).
 */
export function foldVenues(
  placements: Record<string, string[]>,
  graph: VenueGraph,
  rule: VenueRule,
): Record<string, Fold> {
  const works = new Map<string, number>();
  for (const venues of Object.values(placements)) {
    for (const venue of venues) works.set(venue, (works.get(venue) ?? 0) + 1);
  }
  const candidateOf = (qid: string): FoldCandidate | undefined => {
    const row = graph.details.get(qid);
    // Unreachable for a venue — it only reaches a placement by passing the venue test, which
    // requires its own coordinates — but the fold rule is metres, so it says so.
    if (!row || row.lat === null || row.lon === null) return undefined;
    const artMuseum = graph.facts(qid)?.classes.some((c) => ART_CLASSES[c]) ?? false;
    return { qid, lat: row.lat, lon: row.lon, works: works.get(qid) ?? 0, sitelinks: row.sitelinks, artMuseum };
  };
  const candidates: FoldCandidate[] = [];
  for (const qid of works.keys()) {
    const candidate = candidateOf(qid);
    if (candidate) candidates.push(candidate);
  }
  const wouldBeVenue = (qid: string): boolean => {
    const facts = graph.facts(qid);
    return !!facts && venueVerdict(facts, rule).pass;
  };
  const doorsOf = (qid: string): FoldCandidate[] =>
    unique([...graph.parents(qid), ...graph.locations(qid)])
      .filter((door) => !EDITORIAL_OUT[door] && !graph.isOrganisation(door) && wouldBeVenue(door))
      .map(candidateOf)
      .filter((door): door is FoldCandidate => !!door);
  return computeFolds(candidates, graph.parents, doorsOf);
}

/** Move every placement onto the venue that survives the folds. */
export function applyFolds(
  placements: Record<string, string[]>,
  folds: Record<string, Fold>,
): Record<string, string[]> {
  const folded: Record<string, string[]> = {};
  for (const [work, venues] of Object.entries(placements)) {
    folded[work] = unique(venues.map((venue) => survivorOf(folds, venue)));
  }
  return folded;
}
