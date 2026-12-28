/**
 * What an admitted venue holds, read from the venue's side (#890).
 *
 * The works pool is class-first: `collectWorks` asks classes, then reads where
 * what it collected is kept. So an object at an admitted venue that carries no
 * class the pool asks for never reaches the kind's keep rule, however famous —
 * the Pergamon Altar is typed `altar` and carries a discovery place, which is a
 * road into the finds and not a class; the Ishtar Gate is `city gate` and
 * `arch`, made in 575 BC. Neither was ever shown to `findReason`, and the
 * Pergamon Museum arrived without either of the two things it is visited for.
 *
 * This stage asks the other question — *what does Wikidata say this venue
 * holds, by a current `P195` or `P276` statement, at the pool's floor?* — of
 * every venue a kind admits, and hands what comes back to the same keep rule
 * the pool uses, with the venue as a known fact. It runs after a kind's
 * admission is settled, because it is asked of the venues that admission
 * produced; what it keeps is placed by the rule a pool work is placed by and
 * merged into the collection, so the writer, the floor (ADR-0044) and the
 * gate never learn which road an object came in on. What it refuses is not
 * lost silently: each refusal carries the object's classes, which is what the
 * class-list slice (#891) reads.
 *
 * **The fold sources are asked too.** The Ishtar Gate's collection is the
 * Vorderasiatisches Museum, which folds into the Pergamon Museum 64 m away
 * (checked 2026-09-15); asked of the survivor alone, the read would miss the
 * one object it exists for.
 *
 * **Bounded and cached like every other pool question** (ADR-0030): one
 * question per batch of venues, at the floor, never a venue whole; one
 * question per batch of objects for what each is; the venue statements and
 * the graph walk the pool's own. The floor is the pool's (`POOL_MIN_SITELINKS`)
 * and not the kind's finds line, because a venue-side object is a pool object
 * the classes never asked for, and a pool question has one floor: a find at 12
 * sitelinks is on its museum's card whichever road found it.
 */

import { why, type AdmissionWhy } from '@tyr/shared/admission';
import { placeArtwork, standing } from './placement.js';
import { extendVenueGraph, makeResolver, applyFolds, survivorOf } from './venueGraph.js';
import { fetchVenueStatements, POOL_MIN_SITELINKS, type PoolWork, type RawStatement } from './queries.js';
import { fetchVenueHoldings, fetchWorksByIds, lowestClass, type VenueHolding, type WorkDetails } from './venueSideQueries.js';
import type { ArticleHoldingsReader } from './articleHoldings.js';
import { isQid } from '../wikidataUtils.js';
import {
  unseenReason,
  type UnseenWork,
  type WorkFacts,
  type WorksCollection,
  type WorksCollectorOptions,
} from './worksCollector.js';
import { chunk, unique, type QueryRunner } from '../wikidataQueries.js';

const VENUE_BATCH = 50;
const OBJECT_BATCH = 50;

/** An object an admitted venue holds that the kind's rule turned down: what it is, for the report. */
export interface RefusedHolding {
  qid: string;
  label: string;
  sitelinks: number;
  /** Every class it carries, with the label the service gave it. */
  classes: { qid: string; label: string }[];
  /** The admitted venues holding it — survivors, so a fold source's holding names the row the run writes. */
  heldBy: string[];
}

export interface VenueSideRead {
  /** The collection with what the read kept merged in: pool, statements, graph, placements, folds applied. */
  collection: WorksCollection;
  /** What the read kept, by id — already in `collection.pool`; listed so a caller can say what arrived this way. */
  kept: Map<string, PoolWork>;
  /** Every object the rule turned down, whatever its fame: what was fetched and not kept. */
  refused: RefusedHolding[];
  /** The refusals at or above the report line: what the run's changeset names (`reportFloor`). */
  reported: RefusedHolding[];
  /** The facts read of every object the venues hold that the pool did not, kept or not. */
  facts: Map<string, WorkFacts>;
  /** Which admitted venues (survivors) hold each object the read met, kept or not. */
  heldBy: Map<string, string[]>;
  /** Every class each object the read asked about carries, with its label, for the report. */
  classes: Map<string, { qid: string; label: string }[]>;
  /** The line a refusal is named above, as the read was given it. */
  reportFloor: number;
  counts: { venues: number; held: number; alreadyInPool: number };
}

/** A work another kind refused as held at a place (ADR-0102): who refused it, why, and where it found it held. */
export interface HandOver {
  /** The refusing kind's source, which the placement it makes names (`handed_by_source_id`). */
  sourceId: number;
  /** The refusing kind's name. */
  by: string;
  /** The refusing kind's code and what it read, as `whyLine` (`../whyLine.ts`) prints them (`recordHandOvers`). */
  reason: string;
  /** Item ids, nearest first: the Cornaro chapel, then Santa Maria della Vittoria. */
  heldIn: readonly string[];
}

export interface VenueSideOptions {
  /** The venues the kind admits and writes: the survivors. Their fold sources are added here. */
  admitted: Iterable<string>;
  /** The floor the holdings are read at; the pool's unless a caller says otherwise. */
  floor?: number;
  /**
   * The line a refusal is *reported* above: the kind's own contents line — the
   * finds' stay line, a church's, the art museums' release line. What is kept
   * is kept at the pool's floor, like any pool work; what is refused is named
   * only where the world has heard of it, because the report exists for a
   * person to read which classes the pool never asked for, and every painting
   * in the Louvre refused as not a find would bury the Library of Ashurbanipal
   * under a long tail. Absent, every refusal is reported.
   */
  reportFloor?: number;
  /**
   * Objects an earlier read already judged, by id — a kind that reads in
   * rounds hands the last rounds' refusals in, so a museum both hold does not
   * have the same object fetched and refused twice. Its holders are still
   * recorded (`heldBy`), since the question is asked of the venues and the
   * answer names it; only the fetch and the verdict are spared.
   */
  skip?: ReadonlySet<string>;
  /**
   * The works other kinds refused as held at a place, by id (ADR-0102,
   * `readHandOvers`). One this read finds held at one of those places is kept
   * whatever this kind's class rule says: the places of worship take the Bamberg
   * Horseman, which Public Art refused as inside Bamberg Cathedral, though a
   * sculpture is no worship object to their rule. A pool work its own
   * statements place at no admitted venue goes to the admitted places the
   * refusal named (ADR-0112).
   */
  handedOver?: ReadonlyMap<string, HandOver>;
  /**
   * What the kind keeps at some of its venues of what its keep refused
   * (ADR-0229): a pool work `keep` keeps here, and the read finds held at one of
   * `venues`, is kept and placed at those venues alone. Archaeology keeps the
   * Chimera of Arezzo at the National Archaeological Museum of Florence, an
   * undated bronze its find rule refuses: in a museum of archaeology an ancient
   * sculpture is what a traveller came to see. What `keep` refuses here stays
   * the pool's refusal, named nowhere twice.
   */
  keptAt?: {
    venues: ReadonlySet<string>;
    keep: (work: PoolWork, facts: WorkFacts | undefined) => boolean;
  };
  /**
   * What English Wikipedia files in the admitted venues' collection categories
   * (ADR-0166, `readArticleHoldings`), read beside what Wikidata's statements
   * place there, or none: no copy of Wikipedia's structure is built, or a test
   * asks none. A work it names that Wikidata places nowhere is placed at the
   * venue by a statement Wikipedia makes (`RawStatement.via`), and marked so.
   */
  articleHoldings?: ArticleHoldingsReader;
  /**
   * What makes a shelved item a place rather than a holding, by its classes: a
   * museum's shelf on English Wikipedia files the Mausoleum at Halicarnassus
   * beside the fragments of it the museum shows, and a kind that knows its
   * sites says so (Archaeology's site, fortification, palace, worship and
   * settlement trees). Read of what a shelf alone brought; a kind with no
   * places to tell leaves it unset.
   */
  shelfPlace?: (classes: ReadonlyMap<string, string>) => boolean;
}

/** The venues to ask about: every admitted survivor, and every venue folded into one. */
function venuesToRead(collection: WorksCollection, admitted: ReadonlySet<string>): string[] {
  const venues = new Set(admitted);
  for (const source of Object.keys(collection.folds)) {
    if (admitted.has(survivorOf(collection.folds, source))) venues.add(source);
  }
  return [...venues];
}

/**
 * The classes a kind calls its own, in the order a label is chosen: the extra
 * classes (a relic, a find class), then the roots, then the pinned ones. An
 * object carrying one is typed by it, because that is the word the kind would
 * have shown had the class pool collected it.
 */
function ownClassesOf(opts: WorksCollectorOptions): Map<string, string> {
  const own = new Map<string, string>();
  for (const [qid, label] of Object.entries(opts.extraClasses ?? {})) own.set(qid, label);
  for (const root of [...opts.broadRoots, ...opts.wholeRoots]) own.set(root.qid, root.type);
  for (const [qid, label] of Object.entries(opts.pinned)) own.set(qid, label);
  return own;
}

/**
 * The object typed as the pool would have typed it: by a class the kind calls
 * its own where it carries one, else by the lowest-numbered class the pool
 * asked for (the closure's word, which the by-id answer labelled), else as the
 * by-id question left it.
 */
function retyped(
  details: WorkDetails,
  own: ReadonlyMap<string, string>,
  asked: ReadonlySet<string>,
): PoolWork {
  for (const [qid, label] of own) {
    if (details.classes.has(qid)) return { ...details.work, type: label, typeQid: qid };
  }
  const inPool = new Map([...details.classes].filter(([qid]) => asked.has(qid)));
  const typeQid = lowestClass(inPool);
  if (typeQid === null) return details.work;
  const label = inPool.get(typeQid);
  return label !== undefined && !isQid(label)
    ? { ...details.work, type: label, typeQid }
    : { ...details.work, typeQid };
}

/** The kind's typing of an object read by id: how the venue-side read and the versions of a series (`seriesVersions.ts`) word a work. */
export function typerOf(opts: WorksCollectorOptions, asked: ReadonlySet<string>): (details: WorkDetails) => PoolWork {
  const own = ownClassesOf(opts);
  return (details) => retyped(details, own, asked);
}

/** What the read found held at the venues: by whom, where, and whether only Wikipedia says so. */
interface Held { sitelinks: number; heldBy: Set<string>; venues: Set<string>; viaWikipedia: Set<string> }

async function readHoldings(
  run: QueryRunner,
  venues: string[],
  floor: number,
  folds: WorksCollection['folds'],
): Promise<Map<string, Held>> {
  const held = new Map<string, Held>();
  const batches = chunk(venues, VENUE_BATCH);
  for (let i = 0; i < batches.length; i++) {
    run.phase(`Reading what each admitted venue holds (batch ${i + 1}/${batches.length})...`);
    await run.step();
    addHoldings(held, await fetchVenueHoldings(run, batches[i], floor), folds);
  }
  return held;
}

function addHoldings(held: Map<string, Held>, holdings: VenueHolding[], folds: WorksCollection['folds']): void {
  for (const holding of holdings) {
    const entry = held.get(holding.work)
      ?? { sitelinks: holding.sitelinks, heldBy: new Set<string>(), venues: new Set<string>(), viaWikipedia: new Set<string>() };
    entry.heldBy.add(survivorOf(folds, holding.venue));
    entry.venues.add(holding.venue);
    if (holding.via === 'wikipedia') entry.viaWikipedia.add(holding.venue);
    held.set(holding.work, entry);
  }
}

/**
 * What English Wikipedia files in the venues' collection categories, added to
 * what Wikidata placed there (ADR-0166): a work Wikidata already holds at a
 * venue is Wikidata's, and the article adds nothing to it.
 */
async function addArticleHoldings(
  run: QueryRunner,
  held: Map<string, Held>,
  venues: string[],
  graph: WorksCollection['graph'],
  folds: WorksCollection['folds'],
  read: ArticleHoldingsReader | undefined,
  logPrefix: string,
): Promise<Map<string, Set<string>>> {
  const shelved = new Map<string, Set<string>>();
  if (!read) return shelved;
  run.phase('Reading what English Wikipedia files in each admitted venue\'s collection...');
  await run.step();
  const filed = await read(run, venues.map((qid) => ({ qid, articleUrl: graph.details.get(qid)?.articleUrl ?? null })));
  for (const holding of filed) shelved.set(holding.work, (shelved.get(holding.work) ?? new Set()).add(holding.venue));
  const fresh = filed.filter((holding) => !held.has(holding.work));
  addHoldings(held, fresh, folds);
  console.log(`${logPrefix} Filed by English Wikipedia at the admitted venues: ${filed.length}, `
    + `${fresh.length} that Wikidata places at none of them`);
  return shelved;
}

/**
 * What the kind's keep refused that another kind handed over (ADR-0102) and its
 * own statements hold at a venue this read asks about, though under the floor
 * the holdings were read at: a work the kind named under the pool's floor by
 * what the year reads of it (the finds door, ADR-0165), which the hand-over then
 * decides at the place the refusal named, as it decides a holding at the floor.
 * Hoa Hakananai'a is a moai on nine Wikipedias that 42,574 readers a year read,
 * and Public art refused it as inside the British Museum. A refused work at the
 * floor is met by the holdings already. The number added.
 */
async function addHandedUnderFloor(
  run: QueryRunner,
  held: Map<string, Held>,
  venues: string[],
  collection: WorksCollection,
  handedOver: ReadonlyMap<string, HandOver> | undefined,
): Promise<number> {
  const unmet = [...collection.refusedByKeep].filter((qid) => handedOver?.has(qid) && !held.has(qid));
  if (!unmet.length) return 0;
  const asked = new Set(venues);
  // A statement that has ended says the work was there once, not that it is held there (#2622).
  const holdings = standing([...(await readStatements(run, unmet)).values()].flat()).flatMap((statement) => (
    statement.venue !== null && asked.has(statement.venue)
      ? [{ work: statement.work, venue: statement.venue, property: statement.property, sitelinks: 0 }]
      : []));
  const before = held.size;
  addHoldings(held, holdings, collection.folds);
  return held.size - before;
}

/**
 * The pool's own works that Wikidata places nowhere and a shelf files at an
 * admitted venue (ADR-0166): the Dead Sea Scrolls, collected by their class,
 * with a find spot and no holder. Placed by the shelf as a fresh object is, and
 * marked. A work nobody can see stays unseen, and one Wikidata places anywhere
 * keeps Wikidata's placement.
 */
async function shelvedPoolWorks(
  run: QueryRunner,
  collection: WorksCollection,
  shelved: ReadonlyMap<string, Set<string>>,
  placed: Readonly<Record<string, string[]>>,
  unseen: Readonly<Record<string, UnseenWork>>,
  isPlace: VenueSideOptions['shelfPlace'],
  place: (statements: RawStatement[]) => string[],
): Promise<Array<{ qid: string; statements: RawStatement[]; venues: string[] }>> {
  const homeless = [...shelved].filter(([qid]) => collection.pool.has(qid) && !unseen[qid]
    && !(placed[qid] ?? []).length && !standing(collection.statements.get(qid) ?? []).length);
  if (!homeless.length) return [];
  // The pool knows a work by the class it was collected under; whether it is a
  // place of the kind is read off every class it carries, as a fresh object's is.
  const details = isPlace ? await readDetails(run, homeless.map(([qid]) => qid)) : new Map<string, WorkDetails>();
  return homeless.flatMap(([qid, shelves]) => {
    const classes = details.get(qid)?.classes;
    if (classes && isPlace?.(classes) === true) return [];
    const shelf: RawStatement[] = [...shelves].map((venue) => ({ work: qid, venue, property: 'P276', rank: 'normal', via: 'wikipedia' }));
    const venues = place(shelf);
    // Wikidata's ended statements stay beside the shelf's, for when the work was elsewhere (#2622).
    const statements = [...(collection.statements.get(qid) ?? []).filter((s) => s.ended), ...shelf];
    return venues.length ? [{ qid, statements, venues }] : [];
  });
}

/**
 * A shelf names its works with no floor, where Wikidata's holdings were asked
 * at the pool's: what a shelf alone brought is held to the same floor once its
 * editions are counted, so no kind writes a work under the floor by this road,
 * and what the kind calls a place is left out (`shelfPlace`, ADR-0166).
 */
function holdShelvesToFloor(
  details: Map<string, WorkDetails>, held: Map<string, Held>, floor: number,
  isPlace: VenueSideOptions['shelfPlace'],
): Map<string, WorkDetails> {
  for (const [qid, row] of details) {
    const entry = held.get(qid);
    const shelfOnly = entry !== undefined && entry.viaWikipedia.size > 0 && entry.venues.size === entry.viaWikipedia.size;
    // And a place a shelf files beside its fragments is no holding, whatever its editions.
    if (shelfOnly && (row.work.sitelinks < floor || isPlace?.(row.classes) === true)) details.delete(qid);
  }
  return details;
}

/** The pool works a shelf alone placed, named in the run's log as the kept objects are. */
function nameShelfPlacements(labels: string[], logPrefix: string): void {
  if (labels.length) console.log(`${logPrefix} Placed by English Wikipedia's shelves alone: ${labels.join(', ')}`);
}

/**
 * The statements a kept work is placed by, and the work as it is placed:
 * Wikidata's statements, or, where none of them holds and English Wikipedia files
 * the work at a venue, that venue as a statement Wikipedia makes (ADR-0166),
 * with the work marked as placed by the shelf. Wikidata's ended statements stay
 * beside the shelf's: placement reads only what stands, and when the work was
 * elsewhere is read off them (#2622).
 */
function placementOf(
  work: PoolWork, wikidata: RawStatement[], held: Held | undefined,
): { statements: RawStatement[]; work: PoolWork } {
  if (standing(wikidata).length || !held?.viaWikipedia.size) return { statements: wikidata, work };
  return {
    statements: [
      ...wikidata.filter((s) => s.ended),
      ...[...held.viaWikipedia].map((venue): RawStatement => ({ work: work.qid, venue, property: 'P276', rank: 'normal', via: 'wikipedia' })),
    ],
    work: { ...work, placedBy: 'shelf' },
  };
}

async function readDetails(run: QueryRunner, qids: string[]): Promise<Map<string, WorkDetails>> {
  const details = new Map<string, WorkDetails>();
  const batches = chunk(qids, OBJECT_BATCH);
  for (let i = 0; i < batches.length; i++) {
    run.phase(`Asking what each object found from the venue's side is (batch ${i + 1}/${batches.length})...`);
    await run.step();
    for (const [qid, row] of await fetchWorksByIds(run, batches[i])) details.set(qid, row);
  }
  return details;
}

/**
 * The facts the keep rule reads: every class the by-id question answered with,
 * and whatever the kind's own `workFacts` adds — the discovery place, for the
 * finds. The kind's hook is asked of the same ids, so a caller that keeps what
 * it read (the archaeology run keeps the find spot for the treasure) sees these
 * objects in the same map as the pool's.
 */
async function readFacts(
  run: QueryRunner,
  details: Map<string, WorkDetails>,
  opts: WorksCollectorOptions,
): Promise<Map<string, WorkFacts>> {
  const facts = new Map<string, WorkFacts>();
  for (const [qid, row] of details) {
    facts.set(qid, { classes: [...row.classes.keys()], discoveryPlace: null });
  }
  if (!opts.workFacts || !details.size) return facts;
  for (const [qid, extra] of await opts.workFacts(run, [...details.keys()])) {
    const base = facts.get(qid);
    if (!base) continue;
    base.classes = unique([...base.classes, ...extra.classes]);
    base.discoveryPlace = extra.discoveryPlace;
  }
  return facts;
}

async function readStatements(
  run: QueryRunner,
  qids: string[],
): Promise<Map<string, RawStatement[]>> {
  const byWork = new Map<string, RawStatement[]>();
  const batches = chunk(qids, OBJECT_BATCH);
  for (let i = 0; i < batches.length; i++) {
    run.phase(`Reading venue statements of the objects kept (batch ${i + 1}/${batches.length})...`);
    await run.step();
    for (const statement of await fetchVenueStatements(run.sparql, batches[i])) {
      const held = byWork.get(statement.work) ?? [];
      held.push(statement);
      byWork.set(statement.work, held);
    }
  }
  return byWork;
}

/**
 * The hand-over of a work, where this read found it held at a place the
 * refusal named (ADR-0102): the read's own venue, never one the other kind
 * merely said. The one exception is a pool work its own statements place at no
 * admitted venue (`handedOverPoolWorks`, ADR-0112).
 */
function handOverAt(
  handOver: HandOver | undefined, at: { venues: Set<string>; heldBy: Set<string> } | undefined,
): HandOver | undefined {
  if (!handOver || !at) return undefined;
  const named = new Set(handOver.heldIn);
  return [...at.venues, ...at.heldBy].some((venue) => named.has(venue)) ? handOver : undefined;
}

/** What a hand-over says on the work it placed: the source that handed it and the line the changeset shows. */
const handedByOf = (handOver: HandOver): NonNullable<PoolWork['handedBy']> =>
  ({ sourceId: handOver.sourceId, words: `${handOver.by}: ${handOver.reason}` });

/**
 * Where the kind keeps some of what its keep refused (`VenueSideOptions.keptAt`,
 * ADR-0229): whether a venue is one of them, a venue folded into one included,
 * and whether a work the pool refused is held at one by this read.
 */
function keptAtVenues(
  collection: WorksCollection,
  held: ReadonlyMap<string, { venues: Set<string>; heldBy: Set<string> }>,
  keptAt: VenueSideOptions['keptAt'],
): { isKeptVenue: (venue: string) => boolean; holdsRefused: (qid: string) => boolean } {
  const isKeptVenue = (venue: string) => keptAt?.venues.has(survivorOf(collection.folds, venue)) ?? false;
  const holdsRefused = (qid: string) => {
    const at = held.get(qid);
    return collection.refusedByKeep.has(qid) && !!at && [...at.venues, ...at.heldBy].some(isKeptVenue);
  };
  return { isKeptVenue, holdsRefused };
}

const keptAtKeeps = (keptAt: VenueSideOptions['keptAt'], work: PoolWork, facts: WorkFacts | undefined): boolean =>
  keptAt?.keep(work, facts) ?? false;

/**
 * What a work kept at some of the kind's venues is placed by: its own
 * statements that name one of them (ADR-0229, where its own statements put
 * it). An owner elsewhere, which placement reads first where owner and
 * location disagree, refused the work by its own rule and does not take it
 * away from the museum it is located in. Any other work is placed by all of
 * them.
 */
const keptAtStatements = (
  statements: RawStatement[], resolve: (qid: string) => string | null, keptAtVenue: ((venue: string) => boolean) | null,
): RawStatement[] => (keptAtVenue
  ? statements.filter((s) => s.venue !== null && keptAtVenue(resolve(s.venue) ?? s.venue))
  : statements);

/**
 * The venues a kept work is placed at. A handed-over work goes only to a place
 * the refusal named (ADR-0102): another admitted venue its statements reach
 * refused it by its own rule, and a venue folded into one the refusal named is
 * that venue (the Galleria Palatina is Palazzo Pitti's). A work kept at some
 * of the kind's venues (`keptAt`, ADR-0229) goes to those venues alone.
 */
function venuesOfKept(
  placedAt: string[],
  named: ReadonlySet<string> | null,
  keptAtVenue: ((venue: string) => boolean) | null,
  folds: WorksCollection['folds'],
): string[] {
  if (named) return placedAt.filter((venue) => named.has(venue) || named.has(survivorOf(folds, venue)));
  return keptAtVenue ? placedAt.filter(keptAtVenue) : placedAt;
}

/**
 * Each object the venues hold: kept by the kind's rule, kept because another
 * kind handed it over here, or refused with its classes and holders named.
 */
function judgeHoldings(
  details: Map<string, WorkDetails>,
  judge: (qid: string, row: WorkDetails) => {
    work: PoolWork; keeps: boolean; handOver: HandOver | undefined; keptAt: boolean; poolRefused: boolean;
  },
  held: Map<string, { heldBy: Set<string> }>,
): { kept: Map<string, PoolWork>; refused: RefusedHolding[]; handedOver: Map<string, string>; keptAt: Set<string> } {
  const kept = new Map<string, PoolWork>();
  const refused: RefusedHolding[] = [];
  const handedOver = new Map<string, string>();
  const keptAt = new Set<string>();
  for (const [qid, row] of details) {
    const { work, keeps, handOver, keptAt: keptHere, poolRefused } = judge(qid, row);
    if (keeps) {
      kept.set(qid, { ...work, placedBy: 'venue_side' });
    } else if (handOver) {
      const handedBy = handedByOf(handOver);
      kept.set(qid, { ...work, handedBy });
      handedOver.set(qid, handedBy.words);
    } else if (keptHere) {
      kept.set(qid, { ...work, placedBy: 'venue_side' });
      keptAt.add(qid);
    } else if (!poolRefused) {
      refused.push({
        qid,
        label: work.label,
        sitelinks: work.sitelinks,
        classes: [...row.classes].map(([cls, label]) => ({ qid: cls, label })),
        heldBy: [...(held.get(qid)?.heldBy ?? [])],
      });
    }
  }
  return { kept, refused, handedOver, keptAt };
}

/**
 * The handed-over works the pool already holds that its own statements place at
 * no venue this kind admits, each with the admitted venues the refusal named
 * (ADR-0102, #1557). The refusal read the work's chain, which can pass through
 * what these statements do not: the Unknown Warrior is part of (P361)
 * Westminster Abbey, and Bamberg Cathedral, where the Bamberg Horseman stands,
 * carries a dissolution (P576, 1081) that is its first building's. A work
 * nobody can see stays unseen. A venue folded into an admitted one is that
 * venue, as everywhere else in the read.
 */
function handedOverPoolWorks(
  collection: WorksCollection,
  handedOver: ReadonlyMap<string, HandOver> | undefined,
  admitted: ReadonlySet<string>,
  placed: Readonly<Record<string, string[]>>,
  unseen: Readonly<Record<string, UnseenWork>>,
): Array<{ qid: string; venues: string[]; handOver: HandOver }> {
  const isAdmitted = (venue: string) => admitted.has(venue) || admitted.has(survivorOf(collection.folds, venue));
  return [...(handedOver ?? [])].flatMap(([qid, handOver]) => {
    if (!collection.pool.has(qid) || unseen[qid] || (placed[qid] ?? []).some(isAdmitted)) return [];
    const venues = handOver.heldIn.filter(isAdmitted);
    return venues.length ? [{ qid, venues, handOver }] : [];
  });
}

/**
 * Read what every admitted venue holds, keep what the kind's rule keeps, and
 * merge it into the collection as if the pool had collected it.
 *
 * `opts` are the collector options the pool was collected with — the same
 * `keep`, `workFacts`, rule and classes — so the venue-side read cannot answer
 * the kind's question differently from the pool. A kind with no `keep` keeps
 * what carries a class the pool asked for (`askedClasses`): the pool's own
 * vocabulary, which is the honest answer until the class list learns
 * (#891) — and every refusal names the classes that would teach it.
 */
export async function readVenueSide(
  run: QueryRunner,
  collection: WorksCollection,
  opts: WorksCollectorOptions,
  venueSide: VenueSideOptions,
): Promise<VenueSideRead> {
  const admitted = new Set(venueSide.admitted);
  const floor = venueSide.floor ?? POOL_MIN_SITELINKS;
  const venues = venuesToRead(collection, admitted);
  const held = await readHoldings(run, venues, floor, collection.folds);
  const byWikidata = held.size;
  const byHandOver = await addHandedUnderFloor(run, held, venues, collection, venueSide.handedOver);
  // A venue admitted by its class or its category and holding no pool work is
  // in no graph yet, and its shelf is named by its article: it is fetched
  // before the shelves are read, so a round never passes it over unread.
  const known = await extendVenueGraph(
    run, collection.graph, venues.filter((qid) => !collection.graph.details.has(qid)), opts.rule,
  );
  const shelved = await addArticleHoldings(run, held, venues, known, collection.folds, venueSide.articleHoldings, opts.logPrefix);

  // The pool's decision stands, kept or refused: what it holds is placed
  // already, and what its keep turned down would only be fetched again, judged
  // the same and named twice. One exception further down: a pool work handed
  // over here that its statements place nowhere admitted (`handedOverPoolWorks`).
  const skip = venueSide.skip ?? new Set<string>();
  const handOverHere = (qid: string) => handOverAt(venueSide.handedOver?.get(qid), held.get(qid));
  const { isKeptVenue: keptAtVenue, holdsRefused: atKeptVenue } = keptAtVenues(collection, held, venueSide.keptAt);
  // A refusal stands, the pool's or an earlier round's, unless the work is
  // handed over at a venue this read finds it at, or the pool refused it and
  // the read finds it at a venue the kind keeps such works at: a round that
  // reads the museum asks about it again.
  const fresh = [...held.keys()].filter(
    (qid) => !collection.pool.has(qid)
      && ((!skip.has(qid) && !collection.refusedByKeep.has(qid)) || handOverHere(qid) !== undefined || atKeptVenue(qid)),
  );
  const details = holdShelvesToFloor(await readDetails(run, fresh), held, floor, venueSide.shelfPlace);
  const facts = await readFacts(run, details, opts);
  const typed = typerOf(opts, collection.askedClasses);
  const keep = opts.keep
    ?? ((_work: PoolWork, workFacts: WorkFacts | undefined) =>
      (workFacts?.classes ?? []).some((cls) => collection.askedClasses.has(cls)));

  const reportFloor = venueSide.reportFloor ?? floor;
  const { kept, refused, handedOver, keptAt } = judgeHoldings(
    details, (qid, row) => {
      const work = typed(row);
      return {
        work,
        keeps: keep(work, facts.get(qid)),
        handOver: handOverHere(qid),
        keptAt: atKeptVenue(qid) && keptAtKeeps(venueSide.keptAt, work, facts.get(qid)),
        poolRefused: collection.refusedByKeep.has(qid),
      };
    }, held,
  );

  const statements = await readStatements(run, [...kept.keys()]);
  // The venues the kept objects name, and the ones they were read at: an
  // admitted venue that entered by its class or category and holds no pool
  // work is in no graph yet, and placing the object needs its facts.
  const seeds = unique([
    ...[...statements.values()].flat().map((s) => s.venue).filter((v): v is string => v !== null),
    ...[...kept.keys()].flatMap((qid) => [...(held.get(qid)?.venues ?? [])]),
  ]);
  const graph = await extendVenueGraph(run, known, seeds, opts.rule);
  const resolver = makeResolver(graph, opts.rule);

  const pool = new Map(collection.pool);
  const allStatements = new Map(collection.statements);
  const placed = { ...collection.placed };
  const unseen: Record<string, UnseenWork> = { ...collection.unseen };
  const arrived: Record<string, string[]> = {};
  for (const [qid, kept0] of kept) {
    const { statements: ownStatements, work } = placementOf(kept0, statements.get(qid) ?? [], held.get(qid));
    const keptHere = keptAt.has(qid) ? keptAtVenue : null;
    const placedAt = placeArtwork(
      keptAtStatements(ownStatements, resolver.resolve, keptHere), resolver.resolve, graph.ancestors, resolver.keptBack, resolver.standsForHouses,
      resolver.standsWithin,
    );
    const named = work.handedBy ? new Set(venueSide.handedOver?.get(qid)?.heldIn ?? []) : null;
    const venuesOfWork = venuesOfKept(placedAt, named, keptHere, collection.folds);
    // The lost tree asked of the object's own classes, since it was never in
    // the gather's pool (`GatheredWorks.lostPool`, which `worksOf` intersects
    // with the kind's share); the label is its own class's.
    const lost = new Map<string, string>();
    for (const [cls, label] of details.get(qid)?.classes ?? []) {
      if (collection.lostClasses.has(cls)) lost.set(qid, label);
    }
    const reason = unseenReason(qid, ownStatements, lost);
    pool.set(qid, work);
    allStatements.set(qid, ownStatements);
    if (reason === null) {
      placed[qid] = venuesOfWork;
      arrived[qid] = venuesOfWork;
    } else {
      placed[qid] = [];
      arrived[qid] = [];
      unseen[qid] = { reason, wouldBe: venuesOfWork };
    }
  }
  const poolHandOvers = handedOverPoolWorks(collection, venueSide.handedOver, admitted, placed, unseen);
  for (const { qid, venues, handOver } of poolHandOvers) {
    // Says so on the venue's changeset, as a work the read kept for a hand-over does (ADR-0102).
    pool.set(qid, { ...pool.get(qid)!, handedBy: handedByOf(handOver) });
    placed[qid] = venues;
    arrived[qid] = venues;
  }
  const poolShelved = await shelvedPoolWorks(
    run, collection, shelved, placed, unseen, venueSide.shelfPlace,
    (statements) => placeArtwork(
      statements, resolver.resolve, graph.ancestors, resolver.keptBack, resolver.standsForHouses, resolver.standsWithin,
    ),
  );
  for (const { qid, statements: byShelf, venues: placedAt } of poolShelved) {
    pool.set(qid, { ...pool.get(qid)!, placedBy: 'shelf' });
    allStatements.set(qid, byShelf);
    placed[qid] = placedAt;
    arrived[qid] = placedAt;
  }
  nameShelfPlacements(poolShelved.map(({ qid }) => pool.get(qid)?.label ?? qid), opts.logPrefix);
  const afterFolds = { ...collection.afterFolds, ...applyFolds(arrived, collection.folds) };

  const reported = refused.filter((refusal) => refusal.sitelinks >= reportFloor);
  const byShelfOnly = held.size - byWikidata - byHandOver;
  // Counted off the set, not by arithmetic: a later round reads venues an
  // earlier one already merged works from, and a difference of totals then
  // drifts, or goes negative.
  const alreadyInPool = [...held].filter(([qid, entry]) => collection.pool.has(qid)
    && entry.venues.size > entry.viaWikipedia.size).length;
  console.log(
    `${opts.logPrefix} Venue-side read: ${venues.length} venues hold ${byWikidata} objects at `
    + `${floor}+ Wikipedia editions by Wikidata's statements, ${byHandOver} under it handed over by another kind, `
    + `${byShelfOnly} more by English Wikipedia's shelves alone; `
    + `${alreadyInPool} already in the pool, ${kept.size} kept as `
    + `${opts.noun.works} (${handedOver.size} handed over by another kind, ${keptAt.size} kept at a venue of their own), `
    + `${poolHandOvers.length} of the pool placed where another kind handed them over, `
    + `${poolShelved.length} of the pool placed where English Wikipedia files them, `
    + `${refused.length} refused (${reported.length} at ${reportFloor}+ Wikipedia editions, named)`,
  );
  return {
    collection: { ...collection, pool, statements: allStatements, graph, resolver, placed, unseen, afterFolds },
    kept,
    refused,
    reported,
    facts,
    heldBy: new Map([...held].map(([qid, entry]) => [qid, [...entry.heldBy]])),
    classes: new Map([...details].map(([qid, row]) => [
      qid, [...row.classes].map(([cls, label]) => ({ qid: cls, label })),
    ])),
    reportFloor,
    counts: { venues: venues.length, held: byWikidata, alreadyInPool },
  };
}

/**
 * The objects the read kept that the kind then wrote nowhere: placed at no
 * venue the kind admits, once its own rules have run over the merged
 * collection (`current`). A kept object is not a written one — its statements
 * can resolve to a venue the kind refuses, or to nothing, and a place of
 * worship's rules can hand it to the museum that owns it — and a kind that
 * only reported what `keep` refused would lose these silently. Named at the
 * same line as the refusals; the reason is the kind's to give.
 */
export function keptElsewhere(
  read: VenueSideRead,
  current: Record<string, string[]>,
): RefusedHolding[] {
  const out: RefusedHolding[] = [];
  for (const [qid, work] of read.kept) {
    if ((current[qid] ?? []).length > 0 || work.sitelinks < read.reportFloor) continue;
    out.push({
      qid,
      label: work.label,
      sitelinks: work.sitelinks,
      classes: read.classes.get(qid) ?? [],
      heldBy: read.heldBy.get(qid) ?? [],
    });
  }
  return out;
}

/** The reason, with which of the run's rows hold the object: their item ids (`heldBy`) and names (`heldByLabels`). */
export function holdingWhy(
  refusal: RefusedHolding,
  reason: AdmissionWhy,
  nameOf: (qid: string) => string,
): AdmissionWhy {
  return { code: reason.code, evidence: { ...reason.evidence, heldBy: refusal.heldBy, heldByLabels: refusal.heldBy.map(nameOf) } };
}

/**
 * What a refusal is reported with: that the object is no work of the kind by its
 * classes (named, with their items), and which of the run's rows hold it. The
 * names are the caller's, since the admitted venues are the kind's rows and the
 * graph need not know them.
 */
export function refusedHoldingWhy(
  refusal: RefusedHolding,
  noun: { work: string },
  nameOf: (qid: string) => string,
): AdmissionWhy {
  return holdingWhy(refusal, why('not-a-museum-class', {
    noun: noun.work, classes: refusal.classes.map((c) => c.label), classItems: refusal.classes.map((c) => c.qid),
  }), nameOf);
}
