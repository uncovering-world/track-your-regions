/**
 * Every Wikidata query the works-first museum import sends, and the parsing of what comes back.
 *
 * Kept apart from `pipeline.ts` so that the composition of the pure modules reads as
 * composition, and so each query shape sits next to the measurement that produced it. All of
 * these were run against the live endpoint on 2026-08-06; the notes are not decoration:
 *
 *   - the statement-level form (`p:`/`ps:`/`wikibase:rank`) does not survive over the whole
 *     pool — it 502s and then times out — so it is batched by the caller;
 *   - `wikibase:rank` must sit *inside* each UNION branch. With it outside, a batch of five
 *     works took over 65 s and was cut off by the gateway; inside, fifty works answer in 79 s
 *     cold and half a second warm;
 *   - the label service needs `mul` in its fallback chain, or the National Gallery of Art comes
 *     back as the bare string `Q214867`;
 *   - `P170` (creator) needs the same blank-node filter the venue bindings get: 51 works in
 *     the pool carry a `.well-known/genid/…` creator today, and every creator is
 *     collected rather than whichever won a race (#720), so the filter is load-bearing.
 *
 * Each exported fetcher sends one query, with one exception: the broad pool is asked in fame
 * bands, and takes the runner so that pacing and cancellation still happen between them. What
 * else to batch is the pipeline's decision, since only it knows how long a run may take.
 */

import {
  applyPreferred, extractQid, foldPreferred, isQid, parseWktPoint, preferredPicture, LABEL_LANGS,
  type PreferredValues, type SparqlBinding,
} from '../wikidataUtils.js';
import { ATTRIBUTION_QUALIFIER_PROPERTIES } from '@tyr/shared/makers';
import {
  ENTITY_PREFIX,
  HINT_PREFIX,
  bandFilter,
  bandLabel,
  failIfTruncated,
  doorOf,
  fetchClassTree,
  inWikipediaEditions,
  type Door,
  standing,
  values,
  type Band,
  type QueryRunner,
  type SparqlFn,
} from '../wikidataQueries.js';
import { readsSubset } from '../subset/reader.js';
import { liveTimeOf } from '../wikidataYears.js';
import { madeDateOf, type StatedDate } from '../statedDate.js';
import { statementTimeOf } from './linkPeriods.js';
import { boundsOfBoth, CIRCA, type InceptionBounds } from '../subset/standing.js';
import type { MadeDate, PlaceDate } from '@tyr/shared/lifetime';
import {
  subsetEntityDetails, subsetEntityEdges, subsetMuseumParts, subsetVenueStatements, subsetWorkPool,
} from '../subset/museum.js';
import { MUSEUM_CLASS_ROOTS } from './venueTest.js';
import { creatorsOfStatements, type CreatorStatement } from './workCreators.js';
import type { StatedValues } from '../heldValues.js';

export { LABEL_LANGS, isQid };

/**
 * A work is worth collecting well below the iconic threshold of 22 sitelinks: the hysteresis
 * that keeps an already-iconic treasure marked until it falls below 18 can only work if works
 * in that band are still fetched, and a museum's contents list is not limited to its famous
 * rooms. Measured: the whole pool at this floor is ~2080 works.
 */
export const POOL_MIN_SITELINKS = 10;

/** No pool query has ever returned this many rows; one that does stops the run. */
export const POOL_LIMIT = 3000;

// =============================================================================
// Classes
// =============================================================================

/**
 * The classes a museum can be, which is what the venue test tests against: the whole `P279*`
 * tree under each of `MUSEUM_CLASS_ROOTS`, `museum` and the house museum classes Wikidata's own
 * tree does not reach. `step`, where given, runs before each root's question: a run's pacing and
 * its cancel (`QueryRunner.step`).
 */
export async function fetchMuseumClasses(sparql: SparqlFn, step?: () => Promise<void>): Promise<Set<string>> {
  const classes = new Set<string>();
  for (const root of MUSEUM_CLASS_ROOTS) {
    await step?.();
    for (const cls of await fetchClassTree(sparql, root, 'museum classes')) classes.add(cls);
  }
  return classes;
}

// =============================================================================
// The artwork pool
// =============================================================================

export interface PoolWork {
  qid: string;
  label: string;
  sitelinks: number;
  imageUrl: string | null;
  /**
   * Every maker the source names, deduped, in the order the answer arrived (#720).
   *
   * A list because the query below already answers with one row per creator; a
   * parse keeping whichever arrived first makes `Morning in a Pine Forest`
   * Savitsky's alone, and `The Feast of the Gods` Titian's.
   *
   * **The order here is storage, not a claim** (ADR-0040). SPARQL exposes no
   * statement order, so what a query answers in is its planner's: measured
   * against a real run's cached answers, the banded pool returns the creators in
   * *reverse* statement order — which is also the whole of run 64's churn, the
   * old parse having kept the first row and so the last statement. Nothing here
   * sorts it either. Who leads is a curator's judgement, recorded by the work
   * edit endpoint and counted by a Catalogue Checks watch until it is made.
   */
  creators: string[];
  /** The names of `creators` held by attribution alone (ADR-0320); absent where nobody is in doubt. */
  attributedCreators?: string[];
  /** When it was made, as precisely as its best-rank inception states it (`madeDateOf`, #2651). */
  made: MadeDate | null;
  /** Every value the item states as equally good as the ones here, by fact (`heldValues.ts`); absent from the live pool, which keeps one. */
  stated?: StatedValues;
  /** The class the work was collected under, as a reader sees it: `painting`, `fresco`, `icon`. */
  type: string;
  /**
   * That class as a QID. Carried because the medium question — is this a thing
   * that exists in one original, or in an edition — is answered against the
   * subclass tree, and a label cannot be asked that.
   */
  typeQid: string | null;
  /**
   * The kind that handed the work over, and its reason, where the venue-side
   * read kept it because another kind refused it as held here (ADR-0102), with
   * that kind's source, which its placement names (`handed_by_source_id`).
   */
  handedBy?: { sourceId: number; words: string };
  /**
   * What placed the work where its own statements did not (the placement's
   * `evidence`, ADR-0225 narrowing ADR-0166 decision 3): `'shelf'` where only
   * English Wikipedia's collection shelf names its venue, `'venue_side'` where
   * the venue's statements about what it holds found it (#890). Absent: the
   * work's own location or collection statement placed it.
   */
  placedBy?: 'shelf' | 'venue_side';
  /**
   * The classes the pool knows the work by, for the one gather of works
   * (`worksGather.ts`, #1821): each kind's share of a pool gathered for several
   * kinds is the works one of whose classes that kind asked for, typed as that
   * kind's own questions would have typed them. On the subset, every best-ranked
   * `P31` of the item in its own order, labelled where a pool question asked it;
   * on the live service, every asked class a row named, in row order, with the
   * row's label. Absent where the work came from no pool question.
   */
  classes?: PoolClass[];
}

/** A class a pool work carries, with its label where a pool question asked it. */
export interface PoolClass {
  qid: string;
  label: string | null;
}

/**
 * How famous a work has to be to appear, sliced into bands.
 *
 * Only the three broad roots are asked this way, and the reason is the failure
 * that motivated it: run 61 died asking for every instance of `painting` — half
 * a million of them — with each one's sitelink count read and the lot sorted.
 * Measured on 2026-08-21 against the live endpoint, that shape cannot be made to
 * fit the sixty seconds the service allows: without the sort it still timed out,
 * and stripped down to two columns it came back 502.
 *
 * What works is asking the *other* question first. `?w wikibase:sitelinks ?sl`
 * with a range hint is an index scan over the entities in the band, and the
 * class is then a probe on what that scan found rather than a scan of its own.
 * Same answer, different order, and the top band went from a gateway error to
 * seven seconds. The bands exist because that scan is proportional to the width
 * of the range: 10–19 took 61 seconds, 10–11 took 33, so the bottom of the range
 * is cut finer than the top, where far fewer entities live per sitelink.
 *
 * Each band is a separate question with its own cache entry, so a run that dies
 * in the fourth band keeps the first three. The bands are open at the top and
 * closed at the bottom, and they tile the range with no gap and no overlap,
 * because a work appearing in two bands would be counted twice by anything
 * downstream that trusts the pool's length.
 */
export const POOL_BANDS: Band[] = [
  { min: 100, max: null },
  { min: 50, max: 100 },
  { min: 30, max: 50 },
  { min: 20, max: 30 },
  { min: 15, max: 20 },
  { min: 12, max: 15 },
  { min: POOL_MIN_SITELINKS, max: 12 },
];

/** The qualifiers that bound an inception, each with the name its time is asked by. */
const INCEPTION_BOUNDS = { P1319: 'inceptionEarliest', P1326: 'inceptionLatest', P580: 'inceptionStart', P582: 'inceptionEnd' } as const;

/** What a pool query selects of an inception: `POOL_DETAILS` binds each. */
export const INCEPTION_COLUMNS = ['?inception ?inceptionPrecision ?inceptionCirca',
  ...Object.values(INCEPTION_BOUNDS).map((name) => `?${name} ?${name}Precision`)].join(' ');

/** What a pool query selects of a creator: `POOL_DETAILS` binds each. */
export const CREATOR_COLUMNS = '?creatorStatement ?creator ?creatorLabel ?creatorNature';

/**
 * Everything about a work that is not why it was collected.
 *
 * Exported for the one other question that asks it of a work — the venue-side
 * read's by-id question (`venueSideQueries.ts`, #890), which answers about an
 * object no class named and has to say the same things about it as a pool row.
 */
export const POOL_DETAILS = `
      OPTIONAL { ?w wdt:P18 ?img }
      # The best-ranked creators, each with what says how sure the statement is (ADR-0320).
      OPTIONAL { ?w p:P170 ?creatorStatement . ?creatorStatement a wikibase:BestRank ; ps:P170 ?creator .
                 FILTER(STRSTARTS(STR(?creator), "${ENTITY_PREFIX}Q"))
                 OPTIONAL { ?creatorStatement ${ATTRIBUTION_QUALIFIER_PROPERTIES.map((property) => `pq:${property}`).join('|')} ?creatorNature } }
      # The best-ranked inception with its precision, so a BC year comes back in the item's own numbering (#2564),
      # and whether it is circa: the made date as precisely as it is stated (#2651), and the dates that bound it,
      # its earliest and latest and its start and end, which the range it reads is made of (ADR-0306).
      OPTIONAL { ?w p:P571 ?inceptionStatement . ?inceptionStatement a wikibase:BestRank ;
                 psv:P571 [ wikibase:timeValue ?inception ; wikibase:timePrecision ?inceptionPrecision ] .
                 OPTIONAL { ?inceptionStatement pq:P1480 ?inceptionCirca . FILTER(?inceptionCirca = wd:${CIRCA}) }
                 ${Object.entries(INCEPTION_BOUNDS).map(([property, name]) => `OPTIONAL { ?inceptionStatement pqv:${property} [
                   wikibase:timeValue ?${name} ; wikibase:timePrecision ?${name}Precision ] }`).join('\n                 ')} }
      SERVICE wikibase:label { bd:serviceParam wikibase:language "${LABEL_LANGS}" }`;

/**
 * The inception a pool row states (`StatedDate`): the service writes a Julian
 * day as the Gregorian day it is, so a time read here is never Julian.
 */
function liveInceptionOf(row: SparqlBinding): (StatedDate & InceptionBounds) | null {
  const time = liveTimeOf(row.inception, row.inceptionPrecision);
  return time && {
    time, julian: false, circa: row.inceptionCirca?.value !== undefined,
    earliest: liveTimeOf(row.inceptionEarliest, row.inceptionEarliestPrecision),
    latest: liveTimeOf(row.inceptionLatest, row.inceptionLatestPrecision),
    start: liveTimeOf(row.inceptionStart, row.inceptionStartPrecision),
    end: liveTimeOf(row.inceptionEnd, row.inceptionEndPrecision),
  };
}

const sameTime = (a: StatedDate['time'], b: StatedDate['time']): boolean =>
  a.year === b.year && a.month === b.month && a.day === b.day && a.precision === b.precision;

/**
 * A later row of a work's first inception: each of the dates that bound it
 * arrives a row of its own, so the ones it is read from are chosen across them
 * (`boundsOfBoth`), never by which row the service sends first.
 */
function addInceptionRow(inception: (StatedDate & InceptionBounds) | null, row: SparqlBinding): void {
  const more = liveInceptionOf(row);
  if (!inception || !more || !sameTime(inception.time, more.time)) return;
  Object.assign(inception, boundsOfBoth(inception, more));
}

/**
 * One band of one broad class.
 *
 * No `ORDER BY`: a band is already a slice of fame, so sorting inside one buys
 * nothing and costs the materialisation of every row. No anchor either — an
 * ownership requirement is unaffordable at this join order, and it costs the
 * catalogue Sunflowers and the Burghers of Calais. A work with nowhere to hang
 * is simply homeless when placement runs, which is a thing the pipeline already
 * counts and reports.
 */
function bandedPoolQuery(rootQid: string, band: Band, limit: number): string {
  return `${HINT_PREFIX}
    SELECT ?w ?wLabel ?sl ?img ${CREATOR_COLUMNS} ${INCEPTION_COLUMNS} WHERE {
      hint:Query hint:optimizer "None" .
      ?w wikibase:sitelinks ?sl .
      hint:Prior hint:rangeSafe true .
      ${bandFilter(band)}
      ?w wdt:P31 wd:${rootQid} .${POOL_DETAILS}
    }
    LIMIT ${limit}`;
}

/**
 * A batch of narrow classes, whole.
 *
 * Left in the shape that has always answered: a class with a few thousand
 * instances is cheap to scan, and the sort over what it finds is cheap too. The
 * band treatment above is for the three roots big enough to need it, and
 * applying it here would turn thirty affordable questions into two hundred.
 */
function classPoolQuery(classQids: string[], limit: number): string {
  return `
    SELECT ?w ?wLabel ?sl ?img ${CREATOR_COLUMNS} ${INCEPTION_COLUMNS} ?cls ?clsLabel WHERE {
      VALUES ?cls { ${values(classQids)} }
      ?w wdt:P31 ?cls ; wikibase:sitelinks ?sl .
      FILTER(?sl >= ${POOL_MIN_SITELINKS})${POOL_DETAILS}
    }
    ORDER BY DESC(?sl)
    LIMIT ${limit}`;
}

/**
 * The name of the class a work was collected under, or the generic one.
 *
 * The label service answers with the bare QID when a class has no label in any of the eight
 * languages, which 46 of the 760 artwork classes do not. That string is not a type a reader can
 * use, and it would beat `painting` on merge precisely because it looks like a narrow name.
 */
function typeOf(row: SparqlBinding, fallbackType: string): string {
  const label = row.clsLabel?.value;
  return label && !isQid(label) ? label : fallbackType;
}

/**
 * The QID of the class a work was collected under.
 *
 * Unbound for the three broad roots, whose banded query names the class literally
 * rather than binding it — the caller passes the root it asked for.
 */
function typeQidOf(row: SparqlBinding, fallbackQid: string | null): string | null {
  const uri = row.cls?.value;
  if (!uri) return fallbackQid;
  const qid = extractQid(uri);
  return isQid(qid) ? qid : fallbackQid;
}

/** The creator statements of one work's rows, in the order they arrived. */
type CreatorRows = Map<string, CreatorStatement & { nature: string[] }>;

/**
 * Add one row's creator statement, what it says of itself gathered across the
 * rows that repeat it: the query answers with a row per combination of creator,
 * image and inception, and a row per value that says how sure a statement is.
 *
 * A row whose `?creator` is unbound still counts if it carries a label: the
 * blank-node filter lives in the query, and a shape that binds only the label
 * has said a name.
 */
function addCreatorRow(into: CreatorRows, row: SparqlBinding): void {
  const label = row.creatorLabel?.value;
  if (!label) return;
  const qid = extractQid(row.creator?.value ?? '');
  const key = row.creatorStatement?.value ?? `${qid} ${label}`;
  const statement = into.get(key) ?? { item: isQid(qid) ? qid : null, label, nature: [] };
  into.set(key, statement);
  const nature = extractQid(row.creatorNature?.value ?? '');
  if (isQid(nature)) statement.nature.push(nature);
}

/** The class a pool row named, once per work, in row order (`PoolWork.classes`). */
function addRowClass(work: PoolWork, row: SparqlBinding, fallbackQid: string | null): void {
  const qid = typeQidOf(row, fallbackQid);
  if (!qid) return;
  const classes = (work.classes ??= []);
  if (classes.some((c) => c.qid === qid)) return;
  const label = row.clsLabel?.value;
  classes.push({ qid, label: label && !isQid(label) ? label : null });
}

/**
 * The works one answer describes, one entry per work.
 *
 * The first row of a work fixes everything single-valued about it but its picture,
 * which every row may offer and `preferredPicture` chooses (#1246), and every row
 * contributes its creator statement, which is the asymmetry worth naming: the other
 * OPTIONALs cross-multiply and any of their rows answers the question asked,
 * while `P170` is the one column where a second row is a second fact rather
 * than a repetition (#720).
 *
 * Exported for the venue-side read's by-id question (`venueSideQueries.ts`),
 * whose answer has the pool's own columns and is parsed by the pool's own rule.
 */
export function parsePool(rows: SparqlBinding[], fallbackType: string, fallbackQid: string | null = null): PoolWork[] {
  const works = new Map<string, PoolWork>();
  const creatorRows = new Map<string, CreatorRows>();
  // The first inception a work's rows state, its made date read once all its bounds are in (`madeDateOf`).
  const inceptions = new Map<string, (StatedDate & InceptionBounds) | null>();
  for (const row of rows) {
    const uri = row.w?.value;
    if (!uri) continue;
    const qid = extractQid(uri);
    if (!isQid(qid)) continue;
    let work = works.get(qid);
    if (!work) {
      work = {
        qid,
        label: row.wLabel?.value || qid,
        sitelinks: parseInt(row.sl?.value || '0', 10),
        imageUrl: row.img?.value || null,
        creators: [],
        made: null,
        type: typeOf(row, fallbackType),
        typeQid: typeQidOf(row, fallbackQid),
      };
      works.set(qid, work);
      creatorRows.set(qid, new Map());
      inceptions.set(qid, liveInceptionOf(row));
    } else {
      // One picture per work whichever query asked (#1246).
      work.imageUrl = preferredPicture(work.imageUrl, row.img?.value || null);
      addInceptionRow(inceptions.get(qid) ?? null, row);
    }
    addCreatorRow(creatorRows.get(qid)!, row);
    addRowClass(work, row, fallbackQid);
  }
  for (const work of works.values()) {
    const inception = inceptions.get(work.qid);
    work.made = inception ? madeDateOf([inception]) : null;
    Object.assign(work, creatorsOfStatements([...creatorRows.get(work.qid)!.values()]));
  }
  return [...works.values()];
}

/**
 * Works of one broad class, band by band, merged into one pool.
 *
 * The runner rather than the bare door, because a band is now a unit of work a
 * person can be told about and can interrupt: seven questions that each take
 * tens of seconds are minutes in which Cancel has to mean something, and a phase
 * message naming the band is the difference between a run that is working and a
 * run that looks hung.
 *
 * Merged by QID rather than concatenated: the bands do not overlap, but the same
 * work can arrive from a later class query, and `parsePool` only dedupes within
 * one answer.
 *
 * A band that fails after its retries fails the run, exactly as the single query
 * did. This is deliberate: the pool decides which museums this source admits
 * (ADR-0024), so a quietly short pool would withdraw real museums and report
 * success — the one failure mode the whole admission axis exists to prevent.
 * What the bands buy is that each question is small enough to answer, and that a
 * retry after a failure starts from the cached bands rather than from nothing.
 */
export async function fetchBroadPool(
  run: QueryRunner,
  root: { qid: string; type: string },
  limit = POOL_LIMIT,
): Promise<PoolWork[]> {
  if (readsSubset(run.sparql)) {
    run.phase(`Reading ${root.type}s from the local subset...`);
    const works = await subsetWorkPool([root.qid], POOL_MIN_SITELINKS, root);
    run.phase(`Counting the Wikipedia editions of ${works.length} ${root.type}s...`);
    return inWikipediaEditions(run.sparql, works, { floor: POOL_MIN_SITELINKS, before: run.step });
  }
  const works = new Map<string, PoolWork>();
  for (let i = 0; i < POOL_BANDS.length; i++) {
    const band = POOL_BANDS[i];
    run.phase(`Fetching ${root.type}s, ${bandLabel(band)} (band ${i + 1}/${POOL_BANDS.length})...`);
    await run.step();
    const rows = await run.sparql(
      bandedPoolQuery(root.qid, band, limit),
      { kind: 'pool', label: `pool: ${root.type}, ${bandLabel(band)}` },
    );
    failIfTruncated(rows, limit, `pool: ${root.type} (${bandLabel(band)})`);
    for (const work of parsePool(rows, root.type, root.qid)) works.set(work.qid, work);
  }
  run.phase(`Counting the Wikipedia editions of ${works.size} ${root.type}s...`);
  return inWikipediaEditions(run.sparql, [...works.values()], { floor: POOL_MIN_SITELINKS, before: run.step });
}

/**
 * Works of the narrow classes the closure found, taken whole — no ownership requirement at all.
 * Losing a work on the way in is worse than deciding later that it has no placeable venue.
 */
export async function fetchClassPool(
  door: Door,
  classQids: string[],
  limit = POOL_LIMIT,
): Promise<PoolWork[]> {
  if (!classQids.length) return [];
  const { sparql, step } = doorOf(door);
  if (readsSubset(sparql)) {
    const works = await subsetWorkPool(classQids, POOL_MIN_SITELINKS, null);
    return inWikipediaEditions(sparql, works, { floor: POOL_MIN_SITELINKS, before: step });
  }
  const rows = await sparql(
    classPoolQuery(classQids, limit),
    { kind: 'pool', label: `pool: ${classQids.length} narrow classes` },
  );
  failIfTruncated(rows, limit, `pool: ${classQids.length} narrow classes`);
  return inWikipediaEditions(sparql, parsePool(rows, 'artwork', null), { floor: POOL_MIN_SITELINKS, before: step });
}

// =============================================================================
// Venue statements
// =============================================================================

export interface RawStatement {
  work: string;
  /**
   * The entity the statement names, or `null` for Wikidata's *unknown value* —
   * a statement that says the work is somewhere nobody can name (#868). The
   * query service spells it as a skolem node under `.well-known/genid/`, the
   * shape the blank-node filter on creators drops; here it is kept, because
   * "location: unknown, preferred since 18 March 1990" is the whole of what
   * Wikidata has to say about *The Concert*, and dropping it left the Gardner
   * standing as the older venue.
   */
  venue: string | null;
  property: 'P195' | 'P276';
  /** Set on a statement Wikipedia's collection categories make where Wikidata makes none (ADR-0166). */
  via?: 'wikipedia';
  rank: 'preferred' | 'normal';
  /**
   * Whether the statement carries an end time (`pq:P582`), an end of unknown
   * value among them: the work has left the venue it names, and placement
   * reads none such (`standing` in `placement.ts`). Absent on a statement
   * Wikipedia makes.
   */
  ended?: boolean;
  /**
   * Set where the statement applies to a part of the work (`pq:P518`): the
   * Uffizi holds the predella of the Barbadori Altarpiece, whose panel hangs
   * in the Louvre's Salon Carré. A preferred room speaks for the work, never
   * for a part placed elsewhere (`placement.ts`, #3168).
   */
  forAPart?: true;
  /** The statement and when it held, for when the work was at a place (`linkPeriods.ts`, #2622). Absent on a statement Wikipedia makes. */
  held?: StatementTime;
}

/** When one venue statement held, as `statementTimeOf` reads its start and end times. */
export interface StatementTime {
  /** The statement's id (`Q1169395$…`). */
  statement: string;
  /** The earliest start time (`P580`) a date can hold, or null. */
  from: PlaceDate | null;
  /** The latest end time (`P582`) a date can hold, or null: none, or one of unknown value. */
  until: PlaceDate | null;
  /** The end causes (`P1534`) it names, sorted. */
  causes: string[];
}

/** The query service's spelling of an unknown value: a skolem node, not an entity. */
const UNKNOWN_VALUE_PREFIX = 'http://www.wikidata.org/.well-known/genid/';

function statementBranch(property: 'P195' | 'P276'): string {
  return `{
      ?w p:${property} ?st .
      ?st ps:${property} ?venue ; wikibase:rank ?rank .
      BIND("${property}" AS ?rel)
    }`;
}

/**
 * The time qualifiers of the statements read: one row per value, an end of
 * unknown value bound as `?ended` alone, an end cause as `?cause`; and the
 * part of the work a statement applies to, as `?part`.
 */
const STATEMENT_TIMES = `
      OPTIONAL { ?st pqv:P580 [ wikibase:timeValue ?from ; wikibase:timePrecision ?fromPrecision ] }
      OPTIONAL { ?st pq:P582 ?ended }
      OPTIONAL { ?st pqv:P582 [ wikibase:timeValue ?until ; wikibase:timePrecision ?untilPrecision ] }
      OPTIONAL { ?st pq:P1534 ?cause }
      OPTIONAL { ?st pq:P518 ?part }`;

/** One statement as its rows answer it, gathered before it is read. */
interface StatementRows {
  statement: RawStatement;
  id: string;
  starts: StatedDate[];
  ends: StatedDate[];
  causes: string[];
}

/** One row's statement, not yet dated, or null for a row that names no venue or is deprecated. */
function statementOfRow(row: SparqlBinding): RawStatement | null {
  const work = extractQid(row.w?.value ?? '');
  const value = row.venue?.value ?? '';
  const unknown = value.startsWith(UNKNOWN_VALUE_PREFIX);
  const venue = extractQid(value);
  const property = row.rel?.value;
  const rank = row.rank?.value ?? '';
  if (!isQid(work) || (!unknown && !isQid(venue))) return null;
  if (property !== 'P195' && property !== 'P276') return null;
  if (rank.endsWith('#DeprecatedRank')) return null;
  return {
    work, venue: unknown ? null : venue, property,
    rank: rank.endsWith('#PreferredRank') ? 'preferred' : 'normal', ended: false,
  };
}

/** A time the service bound as a date: never Julian, since the service writes a Julian day as its Gregorian one. */
const liveDate = (value: SparqlBinding[string] | undefined, precision: SparqlBinding[string] | undefined): StatedDate[] => {
  const time = liveTimeOf(value, precision);
  return time ? [{ time, julian: false, circa: false }] : [];
};

/**
 * Where a batch of works says it is, and was, statement by statement, with the rank Wikidata
 * gives each and when it held (`StatementTime`).
 *
 * A statement carrying `pq:P582` (end time) is a loan that has ended or a transfer already made:
 * it is kept, marked `ended`, for when the work was at a place (#2622), and placement reads none
 * such (`standing` in `placement.ts`). A statement ranked deprecated is dropped in the parser: the two
 * ranks placement understands are `preferred` and `normal`, and a deprecated value is one
 * Wikidata itself marks as wrong — carrying it in as `normal` would give a known-wrong venue the
 * same standing as a correct one. A statement whose value is *unknown* is kept with no venue:
 * it is a fact about the work (`whereaboutsUnknown` in `placement.ts`), not a venue to resolve.
 */
export async function fetchVenueStatements(
  sparql: SparqlFn,
  workQids: string[],
): Promise<RawStatement[]> {
  if (!workQids.length) return [];
  if (readsSubset(sparql)) return subsetVenueStatements(workQids);
  const rows = await sparql(`
    SELECT ?w ?rel ?venue ?rank ?st ?from ?fromPrecision ?ended ?until ?untilPrecision ?cause ?part WHERE {
      VALUES ?w { ${values(workQids)} }
      ${statementBranch('P195')} UNION ${statementBranch('P276')}
      ${STATEMENT_TIMES}
    }`, { kind: 'statements', label: `venue statements for ${workQids.length} works` });

  const byStatement = new Map<string, StatementRows>();
  for (const row of rows) {
    const statement = statementOfRow(row);
    if (!statement) continue;
    // The service names a statement `wds:Q1169395-…`; the item's JSON and the subset write `Q1169395$…`.
    const id = (row.st?.value ?? '').replace(/^.*\/statement\//, '').replace('-', '$');
    // A row that names no statement is one by what it states, so two of them never merge.
    const key = id || `${statement.work}|${statement.venue ?? ''}|${statement.property}|${statement.rank}`;
    const one = byStatement.get(key) ?? { statement, id, starts: [], ends: [], causes: [] };
    if (row.ended) one.statement.ended = true;
    if (row.part) one.statement.forAPart = true;
    one.starts.push(...liveDate(row.from, row.fromPrecision));
    one.ends.push(...liveDate(row.until, row.untilPrecision));
    const cause = extractQid(row.cause?.value ?? '');
    if (isQid(cause)) one.causes.push(cause);
    byStatement.set(key, one);
  }
  return [...byStatement.values()].map((one) => ({
    ...one.statement, held: statementTimeOf(one.id, one.starts, one.ends, one.causes),
  }));
}

// =============================================================================
// Entity facts
// =============================================================================

/** Everything about a candidate venue that is single-valued, in one row per entity. */
export interface EntityDetails {
  qid: string;
  label: string;
  description: string | null;
  lat: number | null;
  lon: number | null;
  imageUrl: string | null;
  /** Every value the item states as equally good as the ones here, by fact (`heldValues.ts`). */
  stated: StatedValues;
  website: string | null;
  articleUrl: string | null;
  sitelinks: number;
}

/** The multi-valued edges, fetched by UNION so classes, parents and locations do not cross-multiply. */
export interface EntityEdges {
  classes: string[];
  /** What it is part of (`P361`): the walk to a venue, and a candidate for its door. */
  parents: string[];
  /** What it is located in (`P276`): the other candidate for its door (#781). */
  locations: string[];
}

export async function fetchEntityDetails(
  door: Door,
  qids: string[],
  { recount = true }: { recount?: boolean } = {},
): Promise<Map<string, EntityDetails>> {
  if (!qids.length) return new Map();
  const { sparql, step } = doorOf(door);
  const out = readsSubset(sparql) ? await subsetEntityDetails(qids) : await liveEntityDetails(sparql, qids);
  // A venue's own fame decides folds and, where it is a row of its own, its
  // line: the same count the works are held to (ADR-0082). A caller that reads
  // no fame — the picture repair — says so and is not asked the second question.
  if (recount) await inWikipediaEditions(sparql, [...out.values()], { before: step });
  return out;
}

async function liveEntityDetails(sparql: SparqlFn, qids: string[]): Promise<Map<string, EntityDetails>> {
  const out = new Map<string, EntityDetails>();
  const rows = await sparql(`
    SELECT ?e ?eLabel ?eDescription ?coord ?img ?site ?article ?sl WHERE {
      VALUES ?e { ${values(qids)} }
      OPTIONAL { ?e wdt:P625 ?coord }
      OPTIONAL { ?e wdt:P18 ?img }
      # An official website that is not the World Heritage Centre's page (#1851).
      OPTIONAL { ?e wdt:P856 ?site FILTER(!REGEX(STR(?site), "^https?://whc\\\\.unesco\\\\.org([/:?#]|$)", "i")) }
      OPTIONAL { ?e wikibase:sitelinks ?sl }
      OPTIONAL { ?article schema:about ?e ; schema:isPartOf <https://en.wikipedia.org/> }
      SERVICE wikibase:label { bd:serviceParam wikibase:language "${LABEL_LANGS}" }
    }`, { kind: 'entities', label: `details for ${qids.length} entities` });

  // The OPTIONALs cross-multiply when an entity carries two images or two
  // coordinates. The picture and the coordinate are folded over every row by the rule every
  // Wikidata reader keeps (`preferredPicture`, `preferredCoordinate`, #1246); the rest is the
  // first row's, since any row answers it.
  const kept = new Map<string, PreferredValues>();
  for (const row of rows) {
    const qid = extractQid(row.e?.value ?? '');
    if (!isQid(qid)) continue;
    const coord = row.coord?.value ? parseWktPoint(row.coord.value) : null;
    kept.set(qid, foldPreferred(kept.get(qid), row.img?.value || null, coord ? row.coord!.value : null));
    if (out.has(qid)) continue;
    out.set(qid, {
      qid,
      label: row.eLabel?.value || qid,
      description: row.eDescription?.value || null,
      // The picture and the point are the item's kept ones, written below.
      lat: null,
      lon: null,
      imageUrl: null,
      stated: {},
      website: row.site?.value || null,
      articleUrl: row.article?.value || null,
      sitelinks: parseInt(row.sl?.value || '0', 10),
    });
  }
  applyPreferred(out, kept);
  return out;
}

export async function fetchEntityEdges(
  sparql: SparqlFn,
  qids: string[],
): Promise<Map<string, EntityEdges>> {
  const out = new Map<string, EntityEdges>();
  if (!qids.length) return out;
  if (readsSubset(sparql)) return subsetEntityEdges(qids);
  for (const qid of qids) out.set(qid, { classes: [], parents: [], locations: [] });

  // A location is read statement by statement (`standing`, the shared kit's phrasing): best-
  // ranked, as the truthy value is, and a statement carrying an end time (pq:P582) dropped on its
  // own. The truthy value alone keeps a normal-ranked, end-dated location: the Bust of
  // Nefertiti's own statements still name the Altes Museum it left in 2009, and a collection
  // recorded that way would be offered a building it has left as its door. Per statement rather
  // than per value, so a container that left a building and came back to it — an ended and a
  // standing statement with the same value — keeps the building, as a work's venue read keeps it
  // (statementBranch). Part-of (P361) is read unfiltered on purpose: it is the walk to a venue,
  // and an ended membership is a question for resolution, not for this query.
  const rows = await sparql(`
    SELECT ?e ?cls ?parent ?loc WHERE {
      VALUES ?e { ${values(qids)} }
      { ?e wdt:P31 ?cls } UNION { ?e wdt:P361 ?parent } UNION {
        ${standing('?e', 'P276', '?loc')}
      }
    }`, { kind: 'edges', label: `class, part-of and location edges for ${qids.length} entities` });

  for (const row of rows) {
    const edges = out.get(extractQid(row.e?.value ?? ''));
    if (!edges) continue;
    pushEntity(edges.classes, row.cls);
    pushEntity(edges.parents, row.parent);
    pushEntity(edges.locations, row.loc);
  }
  return out;
}

/** A part of an entity that is itself a museum, where it stands. */
export interface MuseumPart {
  qid: string;
  lat: number;
  lon: number;
}

/**
 * The museums each entity counts among its parts — what it lists as having
 * (`P527`) and what names it as the whole it is part of (`P361`) — with their
 * coordinates. A museum is an item of a class under `MUSEUM_CLASS_ROOTS`, as the
 * venue test reads it: Windsor Castle, a historic house museum, is the Royal
 * Collection's house 32 km from its coordinate.
 *
 * For the door rule (#798): an entity whose museums stand across a city is an
 * organisation, not a building a visitor walks into. The Staatliche
 * Kunstsammlungen Dresden list fifteen museums, the Grassi Museum in Leipzig
 * among them, 99 km away; Palazzo Pitti lists two, both inside it.
 *
 * Only the parts that stand today (#1617, #2649): a part whose statement has
 * ended, or that closed for good (an end of existence or an official closure
 * that no inception or opening follows, `closedForGood` in the subset's
 * twin), is no house of the whole any more. The Frick
 * Collection listed Frick Madison, its home from 2021 to 2024 while the
 * mansion was rebuilt; read with it, the Frick was an organisation of two
 * houses a mile apart, and a holding rather than the museum it is.
 */
export async function fetchMuseumParts(
  sparql: SparqlFn,
  qids: string[],
): Promise<Map<string, MuseumPart[]>> {
  const out = new Map<string, MuseumPart[]>();
  if (!qids.length) return out;
  if (readsSubset(sparql)) return subsetMuseumParts(qids);
  for (const qid of qids) out.set(qid, []);
  const rows = await sparql(`
    SELECT ?e ?part ?coord WHERE {
      VALUES ?e { ${values(qids)} }
      { ${standing('?e', 'P527', '?part')} } UNION { ${standing('?part', 'P361', '?e')} }
      VALUES ?museum { ${values([...MUSEUM_CLASS_ROOTS])} }
      ?part wdt:P31/wdt:P279* ?museum ; wdt:P625 ?coord .
      FILTER NOT EXISTS {
        ?part wdt:P576|wdt:P3999 ?gone .
        FILTER NOT EXISTS { ?part wdt:P571|wdt:P1619 ?again . FILTER(?again > ?gone) }
      }
    }`, { kind: 'edges', label: `museum parts of ${qids.length} entities` });
  for (const row of rows) {
    const parts = out.get(extractQid(row.e?.value ?? ''));
    const part = extractQid(row.part?.value ?? '');
    const coord = row.coord?.value ? parseWktPoint(row.coord.value) : null;
    if (!parts || !isQid(part) || !coord || parts.some((p) => p.qid === part)) continue;
    parts.push({ qid: part, lat: coord.lat, lon: coord.lon });
  }
  return out;
}

/** Add the entity a binding names, when the binding is present and names one. */
function pushEntity(into: string[], binding: SparqlBinding[string]): void {
  if (!binding) return;
  const qid = extractQid(binding.value);
  if (isQid(qid)) into.push(qid);
}
