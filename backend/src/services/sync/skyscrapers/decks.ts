/**
 * #3075: a skyscraper with an observation deck open to visitors is filed
 * under a type of its own, `observation-deck`. A traveller reads a skyscraper
 * two ways: a sight from the street (the Chrysler Building) or a building
 * climbed for the view (the Empire State Building, the Shard). No class tells
 * them apart, so the type is read once the kind's tiers and the never-built
 * refusal have decided, for the places admitted, from three witnesses; any
 * one of them files the place:
 *
 * 1. **The World Federation of Great Towers lists it** among its members
 *    (`greatTowers.ts`), a list read by hand: the Empire State Building, the
 *    Burj Khalifa and the Petronas Towers, whose decks neither Wikidata nor
 *    the map states.
 * 2. **Wikidata states its deck**: the building has as a part (`P527`) an
 *    item of the observation-deck tree (`DECK_CLASS`), or such an item is
 *    part (`P361`) of the building: sky100 of the International Commerce
 *    Centre, Top of the Rock of 30 Rockefeller Plaza. A deck item that only
 *    stands near a building names no building: the Marina Bay Sands SkyPark
 *    stands 186 m from its point, and SHIBUYA SKY 82 m from the next tower's.
 * 3. **OpenStreetMap maps it** within `DECK_METRES` of the building
 *    (`deckLayer.ts`): an object tagged `viewpoint=yes`, a named viewpoint,
 *    or an object whose name names a deck (`DECK_NAME`): the View from the
 *    Shard, Edge. An unnamed viewpoint is not one: the layer maps one beside
 *    Kingkey 100 and Torre Moeve, which have no known deck. The map is read
 *    only where the layer's build kept the viewpoints; where it is unread, a
 *    place neither the list nor Wikidata files keeps the type its record
 *    holds (ADR-0175 decision 6), so the Shard is no skyscraper for one run.
 *    A place with no record yet takes its classes' type.
 *
 * A deck is a type, never an admission: only the admitted places are asked,
 * so it lets in no place the bars leave out and overrides no refusal. Marina
 * Bay Sands stays refused as a casino hotel. Measured on the 586 places the
 * kind admitted on 2026-12-16 (`docs/sources/global/wikidata-skyscrapers.md`).
 */

import type { WikidataLandmark } from '../types.js';
import { chunk, fetchClassTree, values, type SparqlFn } from '../wikidataQueries.js';
import { extractQid, isQid } from '../wikidataUtils.js';
import { readsSubset } from '../subset/reader.js';
import { subsetDeckParts } from '../subset/skyscrapers.js';
import { ASTRONOMY_NAME, DECK_NAME, layerDeckReader, type DeckObject, type ReadDeckLayer } from './deckLayer.js';
import { GREAT_TOWERS_SKYSCRAPERS } from './greatTowers.js';

/** An observation deck (Q177305): the root of the tree a deck item's class is read from. */
export const DECK_CLASS = 'Q177305';

/** What says a skyscraper has a deck open to visitors, and what it read. */
export type DeckEvidence =
  | { witness: 'great-towers'; member: string }
  | { witness: 'wikidata'; decks: string[] }
  | { witness: 'openstreetmap'; objects: DeckObject[] };

export type DeckWitness = DeckEvidence['witness'];

/** What the witnesses said of the places asked, and why the map was not read where it was not. */
export interface DeckWitnesses {
  byItem: Map<string, DeckEvidence[]>;
  mapUnread?: string;
}

/** The type each place's record holds in the kind, by its item; a place with no record has no entry. */
export type ReadStoredTypes = (qids: readonly string[]) => Promise<ReadonlyMap<string, string | null>>;

/** Access tags that close an object to the public. */
const CLOSED = new Set(['private', 'no']);

/**
 * Whether an object the layer maps beside a skyscraper is its deck:
 * `viewpoint=yes`, a viewpoint with a name, or a name that names a deck. One
 * closed to the public (`access=private` or `no`) is none, and nor is an
 * astronomical observatory.
 */
export function mapsADeck(object: DeckObject): boolean {
  if (object.access !== null && CLOSED.has(object.access)) return false;
  if (object.name !== null && ASTRONOMY_NAME.test(object.name)) return false;
  if (object.viewpoint === 'yes') return true;
  if (object.name === null) return false;
  return object.tourism === 'viewpoint' || DECK_NAME.test(object.name);
}

const BATCH = 100;

/** Each building's decks as Wikidata states them, from the subset or the live service; a building with none has no entry. */
export async function fetchDeckParts(sparql: SparqlFn, qids: readonly string[]): Promise<Map<string, string[]>> {
  const asked = [...new Set(qids.filter(isQid))];
  const out = new Map<string, string[]>();
  if (!asked.length) return out;
  const classes = await fetchClassTree(sparql, DECK_CLASS, 'observation deck classes');
  for (const batch of chunk(asked, BATCH)) {
    const answer = readsSubset(sparql) ? await subsetDeckParts(batch, classes) : await liveDeckParts(sparql, batch, classes);
    for (const [qid, decks] of answer) out.set(qid, decks);
  }
  return out;
}

/** The live twin of `subsetDeckParts`: one row a building and its deck, as `wdt:` reads them. */
async function liveDeckParts(sparql: SparqlFn, qids: string[], classes: ReadonlySet<string>): Promise<Map<string, string[]>> {
  const rows = await sparql(`
    SELECT DISTINCT ?b ?d WHERE {
      VALUES ?b { ${values(qids)} }
      VALUES ?cls { ${values([...classes])} }
      { ?b wdt:P527 ?d } UNION { ?d wdt:P361 ?b }
      ?d wdt:P31 ?cls .
    }`, { kind: 'entities', label: `the observation decks of ${qids.length} skyscrapers` });
  const out = new Map<string, string[]>();
  for (const row of rows) {
    const building = extractQid(row.b?.value ?? '');
    const deck = extractQid(row.d?.value ?? '');
    if (!isQid(building) || !isQid(deck)) continue;
    const decks = out.get(building) ?? [];
    if (!decks.includes(deck)) decks.push(deck);
    out.set(building, decks);
  }
  return out;
}

/** What each witness says of `items`: the federation's list, Wikidata's statements and the map, each place's evidence in that order. */
export async function readDeckWitnesses(
  items: readonly Pick<WikidataLandmark, 'qid' | 'lat' | 'lon'>[], sparql: SparqlFn, readLayer: ReadDeckLayer = layerDeckReader(),
): Promise<DeckWitnesses> {
  const stated = await fetchDeckParts(sparql, items.map((item) => item.qid));
  const mapped = await readLayer(items.map(({ qid, lat, lon }) => ({ qid, lat, lon })));
  const byItem = new Map<string, DeckEvidence[]>();
  for (const { qid } of items) {
    const evidence: DeckEvidence[] = [];
    const member = GREAT_TOWERS_SKYSCRAPERS.get(qid);
    if (member) evidence.push({ witness: 'great-towers', member });
    const decks = stated.get(qid);
    if (decks?.length) evidence.push({ witness: 'wikidata', decks });
    const objects = mapped.unread === undefined ? (mapped.byItem.get(qid) ?? []).filter(mapsADeck) : [];
    if (objects.length) evidence.push({ witness: 'openstreetmap', objects });
    if (evidence.length) byItem.set(qid, evidence);
  }
  return mapped.unread === undefined ? { byItem } : { byItem, mapUnread: mapped.unread };
}

/**
 * File every skyscraper a witness says has a deck open to visitors as
 * `observation-deck`, once the kind's tiers and the never-built refusal have
 * decided. Only a place its classes filed as a skyscraper is asked, and
 * nothing is admitted or refused. Where the map is unread, a place no other
 * witness files keeps the type its record holds (`readStored`). Returns what
 * each witness said.
 */
export async function fileDecks(
  items: WikidataLandmark[], sparql: SparqlFn, logPrefix: string, readStored: ReadStoredTypes, readLayer: ReadDeckLayer = layerDeckReader(),
): Promise<DeckWitnesses> {
  const asked = items.filter((item) => item.type === 'skyscraper');
  if (!asked.length) return { byItem: new Map() };
  const witnesses = await readDeckWitnesses(asked, sparql, readLayer);
  const unwitnessed = asked.filter((item) => !witnesses.byItem.has(item.qid)).map((item) => item.qid);
  const stored = witnesses.mapUnread && unwitnessed.length ? await readStored(unwitnessed) : new Map<string, string | null>();
  if (witnesses.mapUnread) console.log(`${logPrefix} ${witnesses.mapUnread}: the federation's list and Wikidata file a deck this run, and every other place keeps its type`);
  const filed: string[] = [];
  const kept: string[] = [];
  for (const item of asked) {
    const evidence = witnesses.byItem.get(item.qid);
    if (evidence) {
      item.type = 'observation-deck';
      filed.push(`${item.label} (${evidence.map((each) => each.witness).join(', ')})`);
    } else if (stored.get(item.qid) === 'observation-deck') {
      item.type = 'observation-deck';
      kept.push(item.label);
    }
  }
  if (filed.length) console.log(`${logPrefix} Filed with an observation deck: ${filed.join(', ')}`);
  if (kept.length) console.log(`${logPrefix} Kept with an observation deck, the map unread: ${kept.join(', ')}`);
  return witnesses;
}
