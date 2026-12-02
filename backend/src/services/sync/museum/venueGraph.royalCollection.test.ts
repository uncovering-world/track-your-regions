/**
 * The Royal Collection is a holding of several houses, and its works hang in
 * them (ADR-0170): on a graph loaded the way a run loads it, over the classes a
 * museum can be as `fetchMuseumClasses` reads them, with the parts question
 * answered by the classes its query names. The facts are the development
 * subset's of 2026-12-02 (dump of 2026-11-23): Wikidata types the historic
 * house museum (Q2087181) an *instance* of `museum`, so the `P279*` tree under
 * `museum` does not reach it, and Windsor Castle, Hampton Court Palace and
 * Buckingham Palace carry no other museum class.
 */
import { describe, it, expect, vi } from 'vitest';
import { foldVenues, loadVenueGraph, makeResolver } from './venueGraph.js';
import { fetchMuseumClasses } from './queries.js';
import { museumRule } from './venueTest.js';
import { placeArtwork, type VenueStatement } from './placement.js';
import { why } from '@tyr/shared/admission';
import type { SparqlBinding } from '../wikidataUtils.js';
import type { QueryRunner, SparqlFn } from '../wikidataQueries.js';
import { isWikipediaEditionsQuery, wikipediaEditionsRows } from '../wikipediaEditionsFixture.js';

const ENTITY = 'http://www.wikidata.org/entity/';
const MUSEUM = 'Q33506';
const ART_MUSEUM = 'Q207694';
const HISTORIC_HOUSE_MUSEUM = 'Q2087181';
const ART_COLLECTION = 'Q7328910';
const MUSEUM_NETWORK = 'Q88667167';

const ROYAL_COLLECTION = 'Q1459037';
const KINGS_GALLERY = 'Q1434767';
const WINDSOR = 'Q42646';
const BUCKINGHAM = 'Q42182';
const HAMPTON_COURT = 'Q205666';
const CROWN_JEWELS = 'Q918264';
const FRICK = 'Q682827';
const TATE = 'Q430682';
const TATE_BRITAIN = 'Q195436';
const TATE_MODERN = 'Q193375';

/** The class trees as the subset walks them: `museum` reaches the art museum, not the historic house museum. */
const TREES: Record<string, string[]> = {
  [MUSEUM]: [MUSEUM, ART_MUSEUM],
  [HISTORIC_HOUSE_MUSEUM]: [HISTORIC_HOUSE_MUSEUM],
};

interface Entity {
  lat: number; lon: number; sitelinks: number; classes: string[]; parents?: string[]; locations?: string[];
}

const WORLD: Record<string, Entity> = {
  // corporate body, museum, art collection; Buckingham Palace's coordinate.
  [ROYAL_COLLECTION]: { lat: 51.501, lon: -0.142, sitelinks: 27, classes: ['Q106668099', MUSEUM, ART_COLLECTION] },
  [KINGS_GALLERY]: {
    lat: 51.4998, lon: -0.142408, sitelinks: 12, classes: [ART_MUSEUM], parents: [ROYAL_COLLECTION], locations: [BUCKINGHAM],
  },
  // castle, palace, royal palace, English country house, historic house museum, …
  [WINDSOR]: {
    lat: 51.483889, lon: -0.604444, sitelinks: 85,
    classes: ['Q131986827', 'Q23413', 'Q53536964', 'Q16560', 'Q1343246', HISTORIC_HOUSE_MUSEUM, 'Q751876'],
    parents: [ROYAL_COLLECTION],
  },
  // crown jewels, regalia: part of the collection, no museum.
  [CROWN_JEWELS]: { lat: 51.508587, lon: -0.075596, sitelinks: 30, classes: ['Q298742', 'Q119814'], parents: [ROYAL_COLLECTION] },
  // royal palace, historic house museum, art collection, country house, royal residence.
  [BUCKINGHAM]: {
    lat: 51.501, lon: -0.142, sitelinks: 95,
    classes: ['Q53536964', HISTORIC_HOUSE_MUSEUM, ART_COLLECTION, 'Q16884952', 'Q131986827'],
  },
  [HAMPTON_COURT]: { lat: 51.4034, lon: -0.337499, sitelinks: 53, classes: [HISTORIC_HOUSE_MUSEUM, 'Q16560', 'Q24354', 'Q115154402'] },
  [FRICK]: { lat: 40.7712, lon: -73.9672, sitelinks: 40, classes: [ART_COLLECTION, ART_MUSEUM] },
  [TATE]: { lat: 51.4910, lon: -0.1275, sitelinks: 60, classes: [MUSEUM_NETWORK] },
  [TATE_BRITAIN]: { lat: 51.4910, lon: -0.1274, sitelinks: 50, classes: [ART_MUSEUM], parents: [TATE] },
  [TATE_MODERN]: { lat: 51.5076, lon: -0.0994, sitelinks: 70, classes: [ART_MUSEUM], parents: [TATE] },
};

/** The eight works of the Royal Collection the subset places, each with the house its location names. */
const WORKS: Record<string, { label: string; house: string }> = {
  Q2336984: { label: 'The Music Lesson', house: BUCKINGHAM },
  Q3630745: { label: 'Self-Portrait as the Allegory of Painting', house: BUCKINGHAM },
  Q1134250: { label: 'The Massacre of the Innocents', house: WINDSOR },
  Q3998985: { label: 'Charles I in Three Positions', house: WINDSOR },
  Q3937482: { label: 'Charles I with M. de St Antoine', house: WINDSOR },
  Q2574120: { label: 'Boy Peeling Fruit', house: HAMPTON_COURT },
  Q3614563: { label: 'Amor and Psyche', house: HAMPTON_COURT },
  Q7840471: { label: 'The Tribuna of the Uffizi', house: KINGS_GALLERY },
};

/** Each work's statements: owned by the Royal Collection, located in its house, both at normal rank. */
const statementsOf = (work: string): VenueStatement[] => [
  { venue: ROYAL_COLLECTION, property: 'P195', rank: 'normal' },
  { venue: WORKS[work].house, property: 'P276', rank: 'normal' },
];

const uri = (qid: string) => ({ value: `${ENTITY}${qid}` });
const point = (lat: number, lon: number) => ({ value: `Point(${lon} ${lat})` });

/** The entities a question names in its `VALUES ?e` block. */
const askedFor = (query: string): string[] =>
  [...(/VALUES \?e \{([^}]*)\}/.exec(query)?.[1] ?? '').matchAll(/wd:(Q\d+)/g)].map((m) => m[1]);

/** The classes a parts question counts as a museum: the trees under the roots it names. */
function museumClassesAsked(query: string): Set<string> {
  const block = /VALUES \?museum \{([^}]*)\}/.exec(query)?.[1] ?? /wdt:P279\* (wd:Q\d+) ; wdt:P625/.exec(query)?.[1] ?? '';
  return new Set([...block.matchAll(/wd:(Q\d+)/g)].flatMap((m) => TREES[m[1]] ?? [m[1]]));
}

/** The museum parts each entity counts, as the query service answers `fetchMuseumParts`: reverse `P361`, of a museum class, with a point. */
function partRows(query: string): SparqlBinding[] {
  const museum = museumClassesAsked(query);
  return askedFor(query).flatMap((whole) => Object.entries(WORLD)
    .filter(([, part]) => part.parents?.includes(whole) && part.classes.some((cls) => museum.has(cls)))
    .map(([qid, part]) => ({ e: uri(whole), part: uri(qid), coord: point(part.lat, part.lon) })));
}

function sparqlOverWorld(): SparqlFn {
  return vi.fn<SparqlFn>(async (query) => {
    if (isWikipediaEditionsQuery(query)) return wikipediaEditionsRows(query, (q) => WORLD[q]?.sitelinks);
    const tree = /\?c wdt:P279\* wd:(Q\d+)/.exec(query);
    if (tree) return (TREES[tree[1]] ?? [tree[1]]).map((cls) => ({ c: uri(cls) }));
    if (query.includes('?part wdt:P31/wdt:P279*')) return partRows(query);
    const qids = askedFor(query).filter((q) => WORLD[q]);
    if (query.includes('?e wdt:P31 ?cls')) {
      return qids.flatMap((qid) => [
        ...WORLD[qid].classes.map((cls) => ({ e: uri(qid), cls: uri(cls) })),
        ...(WORLD[qid].parents ?? []).map((parent) => ({ e: uri(qid), parent: uri(parent) })),
        ...(WORLD[qid].locations ?? []).map((loc) => ({ e: uri(qid), loc: uri(loc) })),
      ]);
    }
    if (query.includes('?e wdt:P625 ?coord')) {
      return qids.map((qid) => ({
        e: uri(qid), eLabel: { value: qid }, coord: point(WORLD[qid].lat, WORLD[qid].lon),
        sl: { value: String(WORLD[qid].sitelinks) },
      }));
    }
    throw new Error(`unexpected query: ${query}`);
  });
}

async function royalGraph() {
  const sparql = sparqlOverWorld();
  const run: QueryRunner = { sparql, phase: () => {}, step: async () => {} };
  const rule = museumRule(await fetchMuseumClasses(sparql));
  const seeds = [...new Set([ROYAL_COLLECTION, ...Object.values(WORKS).map((w) => w.house), FRICK, TATE])];
  const graph = await loadVenueGraph(run, seeds, rule);
  return { graph, rule, resolver: makeResolver(graph, rule) };
}

describe('the Royal Collection, a holding of several houses (ADR-0170)', () => {
  it('reads the historic house museum as a museum class, though the tree under museum does not reach it', async () => {
    const classes = await fetchMuseumClasses(sparqlOverWorld());
    expect(classes).toContain(HISTORIC_HOUSE_MUSEUM);
    expect(classes).toContain(ART_MUSEUM);
  });

  it('counts Windsor Castle among its houses, 32 km away, and so refuses it as a holding', async () => {
    const { graph, resolver } = await royalGraph();
    expect(graph.parts.get(ROYAL_COLLECTION)?.map((part) => part.qid).sort()).toEqual([KINGS_GALLERY, WINDSOR].sort());
    expect(graph.facts(ROYAL_COLLECTION)?.housesApart).toBe(true);
    expect(resolver.resolution(ROYAL_COLLECTION)).toEqual({ unresolved: why('kill-list', { labels: ['art collection'] }) });
  });

  it('admits each house its works hang in: Buckingham Palace as a one-house museum typed a collection', async () => {
    const { resolver } = await royalGraph();
    for (const house of [BUCKINGHAM, WINDSOR, HAMPTON_COURT, KINGS_GALLERY]) expect(resolver.resolve(house)).toBe(house);
  });

  it('places each of its eight works at the house its location names, and none at the collection', async () => {
    const { graph, resolver } = await royalGraph();
    const placed = Object.fromEntries(Object.keys(WORKS).map((work) => [work, placeArtwork(
      statementsOf(work), resolver.resolve, graph.ancestors, resolver.keptBack, resolver.standsForHouses,
    )]));
    expect(placed).toEqual(Object.fromEntries(Object.entries(WORKS).map(([work, { house }]) => [work, [house]])));
  });

  it('folds the King\'s Gallery into Buckingham Palace, the building it is located in, as every door', async () => {
    const { graph, rule } = await royalGraph();
    const folds = foldVenues({ Q7840471: [KINGS_GALLERY], Q2336984: [BUCKINGHAM] }, graph, rule);
    expect(folds[KINGS_GALLERY]).toMatchObject({ into: BUCKINGHAM, kind: 'door' });
    expect(folds[BUCKINGHAM]).toBeUndefined();
  });

  it('still admits the Frick as one house, and stands the Tate for the house at its coordinate', async () => {
    const { resolver } = await royalGraph();
    expect(resolver.resolve(FRICK)).toBe(FRICK);
    expect(resolver.resolve(TATE)).toBe(TATE_BRITAIN);
  });
});
