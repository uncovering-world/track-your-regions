/**
 * An umbrella organisation is never a door (#798), on a graph loaded the way a
 * run loads it: the walk's details and edges, then the museum parts of every
 * door candidate. The Kupferstich-Kabinett is part of the Staatliche
 * Kunstsammlungen Dresden, whose coordinate lies 11 m from its own and which
 * is the better-known name — the two signals the door rule reads — but whose
 * fifteen museums reach as far as the Grassi in Leipzig. Palazzo Pitti, the
 * door of the Galleria Palatina, counts only museums inside it.
 */
import { describe, it, expect, vi } from 'vitest';
import { foldVenues, loadVenueGraph, makeResolver } from './venueGraph.js';
import { museumRule } from './venueTest.js';
import type { SparqlBinding } from '../wikidataUtils.js';
import type { QueryRunner, SparqlFn } from '../wikidataQueries.js';
import { isWikipediaEditionsQuery, wikipediaEditionsRows } from '../wikipediaEditionsFixture.js';

const ENTITY = 'http://www.wikidata.org/entity/';
const ART_MUSEUM = 'Q207694';

const KABINETT = 'Q570620';
const SKD = 'Q653002';
const GRASSI = 'Q876610';
const PALATINA = 'Q866498';
const PITTI = 'Q29286';
const GAM_FLORENCE = 'Q3094628';
// The Museo Soumaya (#1617): a museum network of three houses whose coordinate sits on Plaza Carso.
const MUSEUM_NETWORK = 'Q88667167';
const SOUMAYA = 'Q2097646';
const PLAZA_CARSO = 'Q5970021';
const PLAZA_LORETO = 'Q5970023';
// The Antikensammlung Berlin (#2207): an art collection typed a museum, part of the
// Pergamon and Altes Museums, its coordinate the Altes Museum's; and the Frick
// Collection, an art collection typed a museum that is one house and part of nothing.
const ART_COLLECTION = 'Q7328910';
const ANTIKENSAMMLUNG = 'Q475394';
const PERGAMON = 'Q157298';
const ALTES = 'Q156722';
const FRICK = 'Q682827';
// A one-house museum typed a collection that is part of a network standing for
// that very house: the network's house at its coordinate is the museum itself.
const CARNEGIE = 'Q1043967';
const CARNEGIE_NETWORK = 'Q5042370';
const WARHOL = 'Q751128';
// A one-house museum typed a collection whose network's coordinate sits on a
// sister branch: the network resolves to that branch, not to the museum.
const SISTER_MUSEUM = 'Q90000001';
const SISTER_NETWORK = 'Q90000002';
const SISTER_BRANCH = 'Q90000003';
// A room of the Pergamon Museum (#3168): no venue, its coordinate inside the museum's radius.
const EXHIBITION_SPACE = 'Q90000010';
const PERGAMON_ROOM = 'Q90000011';

interface Entity {
  lat: number; lon: number; sitelinks: number; parents?: string[]; locations?: string[];
  /** Its classes, where they are not the art museum's alone. */
  classes?: string[];
  /** Museums it counts among its parts, where they stand. */
  parts?: [string, number, number][];
}

const WORLD: Record<string, Entity> = {
  [KABINETT]: { lat: 51.0527, lon: 13.7373, sitelinks: 11, parents: [SKD] },
  [SKD]: {
    lat: 51.0528, lon: 13.7374, sitelinks: 17,
    parts: [[KABINETT, 51.0527, 13.7373], [GRASSI, 51.3369, 12.3886]],
  },
  [PALATINA]: { lat: 43.7651, lon: 11.2500, sitelinks: 30, locations: [PITTI] },
  [PITTI]: {
    lat: 43.7651, lon: 11.2501, sitelinks: 50,
    parts: [[PALATINA, 43.7651, 11.2500], [GAM_FLORENCE, 43.7652, 11.2504]],
  },
  [SOUMAYA]: {
    lat: 19.4406, lon: -99.2047, sitelinks: 28, classes: [MUSEUM_NETWORK],
    parts: [[PLAZA_CARSO, 19.4406, -99.2048], [PLAZA_LORETO, 19.3625, -99.1986]],
  },
  [PLAZA_CARSO]: { lat: 19.4406, lon: -99.2048, sitelinks: 4, parents: [SOUMAYA] },
  [PLAZA_LORETO]: { lat: 19.3625, lon: -99.1986, sitelinks: 2, parents: [SOUMAYA] },
  [ANTIKENSAMMLUNG]: { lat: 52.5194, lon: 13.3989, sitelinks: 12, classes: [ART_COLLECTION, ART_MUSEUM], parents: [PERGAMON, ALTES] },
  [PERGAMON]: { lat: 52.5210, lon: 13.3960, sitelinks: 60 },
  [ALTES]: { lat: 52.5194, lon: 13.3989, sitelinks: 50 },
  [FRICK]: { lat: 40.7712, lon: -73.9672, sitelinks: 40, classes: [ART_COLLECTION, ART_MUSEUM] },
  [CARNEGIE]: { lat: 40.4435, lon: -79.9491, sitelinks: 30, classes: [ART_COLLECTION, ART_MUSEUM], parents: [CARNEGIE_NETWORK] },
  [CARNEGIE_NETWORK]: {
    lat: 40.4435, lon: -79.9491, sitelinks: 10, classes: [MUSEUM_NETWORK],
    parts: [[CARNEGIE, 40.4435, -79.9491], [WARHOL, 40.4483, -79.9975]],
  },
  [WARHOL]: { lat: 40.4483, lon: -79.9975, sitelinks: 20, parents: [CARNEGIE_NETWORK] },
  [SISTER_MUSEUM]: { lat: 41.0, lon: -80.0, sitelinks: 12, classes: [ART_COLLECTION, ART_MUSEUM], parents: [SISTER_NETWORK] },
  [SISTER_NETWORK]: {
    lat: 41.1, lon: -80.1, sitelinks: 5, classes: [MUSEUM_NETWORK],
    parts: [[SISTER_MUSEUM, 41.0, -80.0], [SISTER_BRANCH, 41.1, -80.1]],
  },
  [SISTER_BRANCH]: { lat: 41.1, lon: -80.1, sitelinks: 8, parents: [SISTER_NETWORK] },
  [PERGAMON_ROOM]: { lat: 52.5212, lon: 13.3955, sitelinks: 1, classes: [EXHIBITION_SPACE] },
};

const uri = (qid: string) => ({ value: `${ENTITY}${qid}` });
const point = (lat: number, lon: number) => ({ value: `Point(${lon} ${lat})` });

/** The entities a question names in its `VALUES ?e` block. */
function askedFor(query: string): string[] {
  const block = /VALUES \?e \{([^}]*)\}/.exec(query)?.[1] ?? '';
  return [...block.matchAll(/wd:(Q\d+)/g)].map((m) => m[1]);
}

/** The museum parts each entity counts, as `fetchMuseumParts` asks for them. */
const partRows = (qids: string[]): SparqlBinding[] => qids.flatMap((qid) =>
  (WORLD[qid].parts ?? []).map(([part, lat, lon]) => ({ e: uri(qid), part: uri(part), coord: point(lat, lon) })));

/** Classes, parents and locations, as `fetchEntityEdges` asks for them. */
const edgeRows = (qids: string[]): SparqlBinding[] => qids.flatMap((qid) => [
  ...(WORLD[qid].classes ?? [ART_MUSEUM]).map((cls) => ({ e: uri(qid), cls: uri(cls) })),
  ...(WORLD[qid].parents ?? []).map((parent) => ({ e: uri(qid), parent: uri(parent) })),
  ...(WORLD[qid].locations ?? []).map((loc) => ({ e: uri(qid), loc: uri(loc) })),
]);

/** Where each entity stands and how known it is, as `fetchEntityDetails` asks for them. */
const detailRows = (qids: string[]): SparqlBinding[] => qids.map((qid) => ({
  e: uri(qid), eLabel: { value: qid }, coord: point(WORLD[qid].lat, WORLD[qid].lon),
  sl: { value: String(WORLD[qid].sitelinks) },
}));

function world(): { sparql: ReturnType<typeof vi.fn<SparqlFn>>; asked: string[][] } {
  const asked: string[][] = [];
  const sparql = vi.fn<SparqlFn>(async (query) => {
    if (isWikipediaEditionsQuery(query)) return wikipediaEditionsRows(query, (q) => WORLD[q]?.sitelinks);
    const qids = askedFor(query).filter((q) => WORLD[q]);
    if (query.includes('?part wdt:P31/wdt:P279*')) {
      asked.push(askedFor(query));
      return partRows(qids);
    }
    if (query.includes('?e wdt:P31 ?cls')) return edgeRows(qids);
    if (query.includes('?e wdt:P625 ?coord')) return detailRows(qids);
    throw new Error(`unexpected query: ${query}`);
  });
  return { sparql, asked };
}

async function graphFor() {
  const { sparql, asked } = world();
  const run: QueryRunner = { sparql, phase: () => {}, step: async () => {} };
  const rule = museumRule(new Set([ART_MUSEUM]));
  const graph = await loadVenueGraph(run, [KABINETT, PALATINA], rule);
  return { graph, rule, asked };
}

describe('an umbrella organisation and the door rule', () => {
  it('reads an entity whose museums stand across the country as an organisation, and a palace as a building', async () => {
    const { graph } = await graphFor();
    expect(graph.isOrganisation(SKD)).toBe(true);
    expect(graph.isOrganisation(PITTI)).toBe(false);
    // A venue with no parts of its own is no organisation.
    expect(graph.isOrganisation(KABINETT)).toBe(false);
  });

  it('asks the parts question of the door candidates only, not of the venues', async () => {
    const { asked } = await graphFor();
    expect(asked.flat().sort()).toEqual([PITTI, SKD].sort());
  });

  it('leaves a branch under its own name rather than folding it into its umbrella', async () => {
    const { graph, rule } = await graphFor();
    const folds = foldVenues({ Q1: [KABINETT], Q2: [PALATINA] }, graph, rule);

    expect(folds[KABINETT]).toBeUndefined();
    // The door rule is otherwise untouched: the Galleria Palatina is Palazzo Pitti's.
    expect(folds[PALATINA]).toMatchObject({ into: PITTI, kind: 'door' });
  });
});

describe('a museum network and the house at its coordinate (#1617)', () => {
  async function networkGraph() {
    const { sparql, asked } = world();
    const run: QueryRunner = { sparql, phase: () => {}, step: async () => {} };
    const rule = museumRule(new Set([ART_MUSEUM]));
    // A work names the Soumaya and nothing else: the network is the only seed.
    const graph = await loadVenueGraph(run, [SOUMAYA], rule);
    return { graph, rule, asked };
  }

  it('asks a network about its parts, reads it as an organisation, and names the house its coordinate sits on', async () => {
    const { graph, asked } = await networkGraph();
    expect(asked.flat()).toContain(SOUMAYA);
    expect(graph.facts(SOUMAYA)?.housesApart).toBe(true);
    expect(graph.houseOf(SOUMAYA)).toBe(PLAZA_CARSO);
    expect(graph.houseOf(PLAZA_CARSO)).toBeUndefined();
  });

  it('walks the house, so a work that names the network resolves to it', async () => {
    const { graph, rule } = await networkGraph();
    expect(graph.facts(PLAZA_CARSO)?.classes).toEqual([ART_MUSEUM]);
    expect(makeResolver(graph, rule).resolve(SOUMAYA)).toBe(PLAZA_CARSO);
  });

  it('says the network stands for a house, and the house for itself (#2207)', async () => {
    const { graph, rule } = await networkGraph();
    const resolver = makeResolver(graph, rule);
    expect(resolver.standsForHouses(SOUMAYA)).toBe(true);
    expect(resolver.standsForHouses(PLAZA_CARSO)).toBe(false);
  });
});

describe('a collection forgiven as a museum (#2207)', () => {
  async function collectionsGraph() {
    const { sparql } = world();
    const run: QueryRunner = { sparql, phase: () => {}, step: async () => {} };
    const rule = museumRule(new Set([ART_MUSEUM]));
    const graph = await loadVenueGraph(run, [ANTIKENSAMMLUNG, FRICK, CARNEGIE, SISTER_MUSEUM], rule);
    return { graph, resolver: makeResolver(graph, rule) };
  }

  it('resolves both to themselves, as ADR-0170 decision 1 forgives them', async () => {
    const { resolver } = await collectionsGraph();
    expect(resolver.resolve(ANTIKENSAMMLUNG)).toBe(ANTIKENSAMMLUNG);
    expect(resolver.resolve(FRICK)).toBe(FRICK);
  });

  it('says a collection part of venues that resolve stands for houses, and a one-house museum for itself', async () => {
    const { resolver } = await collectionsGraph();
    expect(resolver.standsForHouses(ANTIKENSAMMLUNG)).toBe(true);
    expect(resolver.standsForHouses(FRICK)).toBe(false);
    expect(resolver.standsForHouses(PERGAMON)).toBe(false);
  });

  it('does not read a one-house museum as a stand-in because its network stands for that very house', async () => {
    const { resolver } = await collectionsGraph();
    // The network's house at its coordinate is the museum itself, so its one
    // parent resolves back to it and names no other house.
    expect(resolver.resolve(CARNEGIE_NETWORK)).toBe(CARNEGIE);
    expect(resolver.standsForHouses(CARNEGIE_NETWORK)).toBe(true);
    expect(resolver.standsForHouses(CARNEGIE)).toBe(false);
  });

  it('nor because its network stands for a sister branch: a parent counts only as a venue of its own', async () => {
    const { resolver } = await collectionsGraph();
    expect(resolver.resolve(SISTER_NETWORK)).toBe(SISTER_BRANCH);
    expect(resolver.standsForHouses(SISTER_NETWORK)).toBe(true);
    expect(resolver.standsForHouses(SISTER_MUSEUM)).toBe(false);
  });
});

describe('a room and the museum it stands in (#3168)', () => {
  it('says a room stands within the museum around it, and not within one 300 m off', async () => {
    const { sparql } = world();
    const run: QueryRunner = { sparql, phase: () => {}, step: async () => {} };
    const rule = museumRule(new Set([ART_MUSEUM]));
    const graph = await loadVenueGraph(run, [PERGAMON_ROOM, PERGAMON, ALTES], rule);
    const resolver = makeResolver(graph, rule);
    expect(resolver.resolve(PERGAMON_ROOM)).toBeNull();
    expect(resolver.standsWithin(PERGAMON_ROOM, PERGAMON)).toBe(true);
    expect(resolver.standsWithin(PERGAMON_ROOM, ALTES)).toBe(false);
    // An entity the walk never fetched stands nowhere.
    expect(resolver.standsWithin(FRICK, PERGAMON)).toBe(false);
  });
});
