/**
 * The surroundings tier of a place kind, read from Wikidata by ADR-0171's cut
 * (#2178, ADR-0178): the world tier's sources and analysis applied to what
 * lies within 150 km of a place among the places of its own density
 * (ADR-0181), so what a traveller standing there would visit is measured
 * against its own surroundings rather than the whole world or a dense core
 * next door. No
 * Iconic badge, its arrivals held for a curator where the source's gate is on
 * (the step does not ask the gate itself), the same place as the world tier's
 * where both name it.
 *
 * Cheap before dear: the pass reads one surroundings pool — every item of
 * every place kind's classes with a point, and each one's surroundings
 * (`surroundingsPool.ts`) — and the cut runs over it first; only the few it
 * admits are then asked about by id — facts, what holds them, what they
 * depict — and put to the kind's own rule, so a museum's statue or a church's
 * tower is refused there as it is in the pool. A run on the live door reads no
 * surroundings tier: the radius is a question over the whole pool, which the
 * local subset answers and the query service cannot.
 */

import type { AdmissionWhy } from '@tyr/shared/admission';
import { nameOnce, refusedWords, type FilteredEntity } from '../syncContract.js';
import type { WikidataLandmark } from '../types.js';
import type { SparqlFn } from '../wikidataQueries.js';
import type { PoolEntity } from '../publicArt/queries.js';
import type { SubjectRunner } from '../publicArt/subjects.js';
import { gatherPlaces, shareOf, type GatheredPlaces, type KindShare, type PlaceKind } from './gather.js';
import { placeLandmark } from './candidates.js';
import { needsAGuide, SURROUNDINGS_CUT, surroundingsVerdict, yearCut, type Surroundings, type SurroundingsCandidate, type SurroundingsCut } from './surroundingsCut.js';
import type { SurroundingsGroup, SurroundingsPool, SurroundingsPoolRow } from './surroundingsPool.js';
import type { WorldMemory } from './worldBars.js';

/**
 * The kind's verdict on a survivor of the cut. Where the kind's rule answers
 * more than a type — Public art's whether an artwork class answered a
 * building's veto, and the makers it read — the answer travels with the
 * verdict, so a surroundings-tier row carries what a world row of the kind carries and
 * the catalogue checks read the rule's own answer.
 */
export type SurroundingsRuleVerdict =
  | { pass: true; type: string; artwork?: boolean; why?: AdmissionWhy; wikipediaCategories?: string[] }
  | { pass: false; why: AdmissionWhy };

/** A passing verdict, as a builder reads it. */
export type SurroundingsPass = Extract<SurroundingsRuleVerdict, { pass: true }>;

/** How a kind takes part in the surroundings tier. */
export interface SurroundingsKind<Trees, Context = undefined> {
  kind: PlaceKind<Trees>;
  /**
   * The name the kind's neighbourhoods are keyed by, where two sources decide
   * over one gather kind with classes of their own (Public art and Monuments &
   * memorials): without it the pass's two groups would share a key and one
   * would overwrite the other. The gather kind's name when absent.
   */
  group?: string;
  /** The classes whose instances are the kind's surroundings-tier candidates. */
  classesOf(trees: Trees): ReadonlySet<string>;
  /**
   * The items the kind measures beside its classes' instances: what an entrance
   * of the kind named that its verdict decides by the entrance (#2171, the
   * monuments categories' Mount Rushmore, typed a mountain). They join the
   * pass's pool, and the kind's group where groups are read by kind or type.
   */
  named?(share: KindShare<Trees>): ReadonlySet<string>;
  /**
   * The type the kind's own rule files a place of `classes` under, for a cut
   * that measures a place among its type's (`neighbours: 'type'`): the rule's
   * answer, with its precedence (a fountain before a sculpture, a clock before
   * either), never a second filing that could disagree with it.
   */
  typeOf?(classes: readonly string[], trees: Trees): string | null;
  /**
   * What the kind's rule needs beside the share, read once per run (what other
   * kinds offer, say), with the survivors of the cut and the share the gather
   * read of them in hand: a kind whose rule reads a source of its own reads it
   * here, of the survivors alone (Archaeology's map, ADR-0179). `sparql` is the
   * run's door, and `named` the survivors' share of what the kind measures
   * beside its classes (`named`), whose verdict reads its entrance.
   */
  context?(survivors: readonly PoolEntity[], share: KindShare<Trees>, sparql: SparqlFn, named: ReadonlySet<string>): Promise<Context>;
  /** The kind's own verdict on a survivor of the cut, read off what the gather asked about it by id. */
  verdict(entity: PoolEntity, share: KindShare<Trees>, context: Context): SurroundingsRuleVerdict;
  /**
   * The places this tier refused for a loss of the source's data that the run
   * has since made good (Archaeology's kept object, ADR-0359): read at the
   * shares a held place stays at, though the tier holds none of them.
   */
  returning?: ReadonlySet<string>;
  /** Whether the cut reads the cafés, restaurants and bars around its places, a street a traveller walks being lined with them (ADR-0192). */
  venues?: boolean;
  /** The types (`typeOf`) whose places the venue test reads along their lines where the layer keeps them (ADR-0194): a street, never a square. */
  venueLineTypes?: readonly string[];
  logPrefix: string;
}

/** What the cut reads of a kind: whose places it measures, the group and type it measures them among, whether venues decide. */
export type SurroundingsCutKind<Trees> = Pick<SurroundingsKind<Trees, unknown>, 'kind' | 'group' | 'classesOf' | 'typeOf' | 'venues' | 'returning'>;

/** Where the cut leaves one row: in, out, or neither (no surroundings read, and not held); `counted` where it counts as a candidate. */
export interface CutStanding {
  standing: 'in' | 'out' | 'neither';
  why: AdmissionWhy;
  counted: boolean;
}

/** A source's surroundings cut as the pass hands it out, before any rule: what a dry run of a class change reads of it (#3095). */
export interface SurroundingsCutReader {
  /** The classes whose instances the kind measures: its share of the pass's pool. */
  classes(gathered: GatheredPlaces): ReadonlySet<string>;
  /**
   * Where the cut leaves each row of the kind's classes the world tier did not
   * admit (`cutStandings`), at the readers' floor of the pool's year; none
   * where the pool was not read.
   */
  standings(gathered: GatheredPlaces, worldAdmitted: ReadonlySet<string>, pool: SurroundingsPool, held: ReadonlySet<string>,
    memory?: WorldMemory): ReadonlyMap<string, CutStanding>;
}

/** The cut over a kind, for a kind whose rule runs elsewhere (Archaeology's sites, `surroundingsSites.ts`) as for one read here. */
export function cutReader<Trees>(
  surroundings: SurroundingsCutKind<Trees>, cut: SurroundingsCut = SURROUNDINGS_CUT, named: (gathered: GatheredPlaces) => ReadonlySet<string> = () => new Set(),
): SurroundingsCutReader {
  return {
    classes: (gathered) => surroundings.classesOf(shareOf(gathered, surroundings.kind).trees),
    standings: (gathered, worldAdmitted, pool, held, memory) => (pool.unread ? new Map() : cutStandings(
      surroundings, shareOf(gathered, surroundings.kind).trees, worldAdmitted, pool, held, yearCut(cut, pool.minReaders), memory, named(gathered),
    )),
  };
}

export interface SurroundingsArrivals<T = WikidataLandmark> {
  items: T[];
  filtered: FilteredEntity[];
  /** Why nothing was read, when nothing was. */
  skipped?: string;
  /**
   * The tier's refusal of a place of the kind's classes, for a world refusal to
   * keep beside its own (`withNearby`); null where the cut lets it in or holds
   * it, or read nothing of it. Absent where the tier was not read.
   */
  nearby?: (qid: string) => AdmissionWhy | null;
}

/** A row of the kind's own shape from a survivor: the entity, the classes its rule read, the rule's verdict, the cut's reason. */
export type SurroundingsBuilder<T> = (entity: PoolEntity, classes: string[], verdict: SurroundingsPass, why: AdmissionWhy | null) => T;

/**
 * A landmark of the surroundings tier, as the place sources write one, with
 * what the kind's rule answered beside its type, and the rule's own reason
 * (the category that named it, #2171) read into the cut's evidence.
 */
export const surroundingsLandmark: SurroundingsBuilder<WikidataLandmark> = (entity, classes, verdict, why) => ({
  ...placeLandmark(entity, classes, verdict.type as WikidataLandmark['type']),
  ...(verdict.artwork === undefined ? {} : { artwork: verdict.artwork }),
  ...(verdict.wikipediaCategories === undefined ? {} : { wikipediaCategories: verdict.wikipediaCategories }),
  tier: 'surroundings',
  admissionWhy: withRulesWhy(why, verdict.why),
});

/** The surroundings tier as a classifier carries it: the kind's part, with its trees read off the pass's gather. */
export interface SurroundingsReader extends SurroundingsCutReader {
  /** The items it measures beside them (`SurroundingsKind.named`), which join the pass's pool. */
  named(gathered: GatheredPlaces): ReadonlySet<string>;
  /** The classes whose places the pool counts venues around: the kind's own where it reads them (`SurroundingsKind.venues`), none otherwise. */
  venueClasses(gathered: GatheredPlaces): ReadonlySet<string>;
  /** Whether a place of these classes is read along its line (`SurroundingsKind.venueLineTypes`); never for a kind that names no such type. */
  venueLine(gathered: GatheredPlaces): (classes: readonly string[]) => boolean;
  /** The neighbourhoods the cut reads for this kind (`surroundingsGroups`). */
  groups(gathered: GatheredPlaces, cut: SurroundingsCut): SurroundingsGroup[];
  /** `memory` is what the source last read (`worldMemory.ts`), for the guides a run without a usage build cannot read. */
  arrivals(run: SubjectRunner, sparql: SparqlFn, gathered: GatheredPlaces, worldAdmitted: ReadonlySet<string>,
    pool: SurroundingsPool | null, held: ReadonlySet<string>, memory?: WorldMemory): Promise<SurroundingsArrivals>;
}

export function surroundingsReader<Trees, Context = undefined>(surroundings: SurroundingsKind<Trees, Context>, cut: SurroundingsCut = SURROUNDINGS_CUT): SurroundingsReader {
  const named = (gathered: GatheredPlaces) => surroundings.named?.(shareOf(gathered, surroundings.kind)) ?? new Set<string>();
  return {
    ...cutReader(surroundings, cut, named),
    named,
    venueClasses: (gathered) => (surroundings.venues ? surroundings.classesOf(shareOf(gathered, surroundings.kind).trees) : new Set<string>()),
    venueLine: (gathered) => {
      const types = surroundings.venueLineTypes;
      const trees = shareOf(gathered, surroundings.kind).trees;
      return (classes) => types !== undefined && surroundings.typeOf !== undefined && types.includes(surroundings.typeOf(classes, trees) ?? '');
    },
    groups: (gathered, cut) => surroundingsGroups(surroundings, shareOf(gathered, surroundings.kind).trees, cut, named(gathered)),
    arrivals: (run, sparql, gathered, worldAdmitted, pool, held, memory) =>
      surroundingsArrivals(run, sparql, surroundings, shareOf(gathered, surroundings.kind).trees, worldAdmitted, surroundingsLandmark, pool, held, cut, memory,
        named(gathered)),
  };
}

const none = <T>(): SurroundingsArrivals<T> => ({ items: [], filtered: [] });

/**
 * The world tier's decision and the surroundings tier's, as one run's: every
 * admitted row once, and no row both admitted and refused. A row the world
 * classifier refused that the surroundings tier admits is admitted (its refusal
 * dropped), and a refusal both tiers name is listed once — the world's, which
 * a candidate in the pool already carries, unless it only stands and the
 * surroundings tier's is news (`nameOnce`) — so the run never refuses and
 * readmits the same place in one pass.
 *
 * A tier the run did not read leaves its memberships as they stand (ADR-0175
 * decision 6): where the surroundings step was skipped, a refusal the world
 * classifier names of a row the surroundings tier holds (`held`) is dropped, so
 * the place waits for the run that reads its tier.
 */
export function mergeSurroundings<T>(
  items: T[], filtered: FilteredEntity[], surroundings: SurroundingsArrivals<T>, idOf: (item: T) => string,
  held: ReadonlySet<string> = new Set(),
): void {
  const admitted = new Set(surroundings.items.map(idOf));
  const unread = surroundings.skipped ? held : new Set<string>();
  const named = new Map<string, FilteredEntity>();
  const world = filtered.map((entity) => withNearby(entity, surroundings.nearby));
  for (const entity of [...world, ...surroundings.filtered]) {
    if (!admitted.has(entity.externalId) && !unread.has(entity.externalId)) nameOnce(named, entity);
  }
  filtered.splice(0, filtered.length, ...named.values());
  items.push(...surroundings.items);
}

/** The key a kind's neighbourhoods are read under: its own group name, or its gather kind's. */
function groupOf(surroundings: { group?: string; kind: { name: string } }): string {
  return surroundings.group ?? surroundings.kind.name;
}

/** The key of the group a row of `classes` is measured among, under the cut's `neighbours`; null for a row of no type where types decide. */
export function surroundingsGroupKey<Trees>(
  surroundings: SurroundingsCutKind<Trees>, trees: Trees, classes: readonly string[], cut: SurroundingsCut,
): string | null {
  if (cut.neighbours === 'all') return 'all';
  if (cut.neighbours === 'kind') return groupOf(surroundings);
  const type = surroundings.typeOf?.(classes, trees) ?? null;
  return type === null ? null : `${groupOf(surroundings)}:${type}`;
}

/**
 * The neighbourhoods the pool reads for a kind under the cut: the whole pool,
 * the kind's places, or one group per type. What the kind measures beside its
 * classes (`named`) is of the kind's group, and of the type the rule files a
 * place of none of its classes under.
 */
export function surroundingsGroups<Trees>(
  surroundings: SurroundingsKind<Trees, unknown>, trees: Trees, cut: SurroundingsCut, named: ReadonlySet<string> = new Set(),
): SurroundingsGroup[] {
  const items = named.size ? { items: named } : {};
  if (cut.neighbours === 'all') return [{ key: 'all', classes: null }];
  if (cut.neighbours === 'kind') return [{ key: groupOf(surroundings), classes: surroundings.classesOf(trees), ...items }];
  // Each class of the kind goes to the type the rule files a place of that class
  // under, so a type's neighbours are the places of the classes the rule types so.
  const byType = new Map<string, Set<string>>();
  for (const cls of surroundings.classesOf(trees)) {
    const type = surroundings.typeOf?.([cls], trees) ?? null;
    if (type === null) continue;
    if (!byType.has(type)) byType.set(type, new Set());
    byType.get(type)!.add(cls);
  }
  const unclassed = surroundings.typeOf?.([], trees) ?? null;
  return [...byType].map(([type, classes]) => ({ key: `${groupOf(surroundings)}:${type}`, classes, ...(type === unclassed ? items : {}) }));
}

/**
 * A pool row's signals as the cut reads them: its guide editions this run, or,
 * where no usage build is in place, none read, and a place the tier holds by
 * whether a guide used it when last read (ADR-0175 decision 6).
 */
function candidateOf(row: SurroundingsPoolRow, pool: SurroundingsPool, held: boolean, memory?: WorldMemory): SurroundingsCandidate {
  const signals = { editions: row.editions, readers: row.readers };
  if (!pool.unreadGuides) return { ...signals, guideEditions: row.guideEditions };
  return { ...signals, guideEditions: null, ...(held ? { guidedAsLastRead: memory?.guided.get(row.qid) ?? null } : {}) };
}

/** A survivor's guide signals, for the types that need a guide: as the cut read them, or no guide where the pool holds no row. */
function guideOf(qid: string, pool: SurroundingsPool, held: boolean, memory?: WorldMemory): Pick<SurroundingsCandidate, 'guideEditions' | 'guidedAsLastRead'> {
  const row = pool.rows.get(qid);
  return row ? candidateOf(row, pool, held, memory) : { guideEditions: 0 };
}

/**
 * A candidate and its surroundings with its venues as the pool read them, for
 * a kind that reads them (ADR-0192): its count and its area among the kind's
 * places, or no reading where the layer in place keeps no venue, a held
 * place then read by whether it last stood by the venue test.
 */
function withVenues(
  qid: string, candidate: SurroundingsCandidate, near: Surroundings, pool: SurroundingsPool, held: boolean, memory?: WorldMemory,
): { candidate: SurroundingsCandidate; around: Surroundings } {
  const read = pool.venues;
  if (!read || read.unread !== undefined) {
    const asLastRead = held ? { venuedAsLastRead: memory?.venued?.has(qid) === true } : {};
    return { candidate: { ...candidate, venues: null, ...asLastRead }, around: near };
  }
  const area = read.around.get(qid);
  const line = read.along.get(qid);
  const along = line ? { venuesAlong: { metres: Math.round(line.metres) } } : {};
  const artery = read.arteries.has(qid) ? { artery: true } : {};
  return { candidate: { ...candidate, venues: read.counts.get(qid) ?? 0, ...along, ...artery }, around: area ? { ...near, venues: area } : near };
}

/** The run line's clauses where the guides were read from memory, or the venues could not be read. */
function guidesClause(pool: SurroundingsPool, venues: boolean): string {
  const guides = pool.unreadGuides ? '; no Wikivoyage usage is built, so the guides of the places it holds are as last read and no new place enters by a guide' : '';
  const unreadVenues = venues && (!pool.venues || pool.venues.unread !== undefined) ? `; ${pool.venues?.unread ?? 'no venue is read'}` : '';
  return guides + unreadVenues;
}

/**
 * The cut's reason with what the kind's rule read beside it: the rule's evidence
 * joins the cut's under the cut's code, so a place a category named and the cut
 * admitted keeps both (`category` and the doors it entered by). Either alone is
 * itself; none is null.
 */
export function withRulesWhy(cut: AdmissionWhy | null, rule: AdmissionWhy | undefined): AdmissionWhy | null {
  if (!rule) return cut;
  if (!cut) return rule;
  return { code: cut.code, evidence: { ...rule.evidence, ...cut.evidence } };
}

const NO_SURROUNDINGS = { groupSize: 0, topEditions: [], topGuideEditions: [], topReaders: [] };

/**
 * Where the cut's verdict leaves a row: in, out, or neither. A row with no
 * surroundings read and not held (one the source refused) is judged as a
 * newcomer, who without surroundings is no candidate: it never enters by them
 * — the venues around it, say — and is named only where the cut refuses it.
 */
function standingOf(verdict: { in: boolean }, read: boolean): 'in' | 'out' | 'neither' {
  if (!verdict.in) return 'out';
  return read ? 'in' : 'neither';
}

/**
 * Where the cut leaves one row of the kind's classes, and whether it counts as
 * a candidate; null for a row with no surroundings read that the tier neither
 * holds nor holds refused. A row this tier holds, admitted or refused, that has
 * no surroundings any more (under the cut's languages, under the readers a held
 * place stays at, or of no type where types decide) still meets the cut, so it
 * falls with the cut's reason rather than the sweep's generic one. A returning
 * row (`SurroundingsKind.returning`) is read as a held one, at the stay lines.
 */
function judgedRow<Trees>(
  surroundings: SurroundingsCutKind<Trees>, trees: Trees, row: SurroundingsPoolRow, pool: SurroundingsPool,
  cut: SurroundingsCut, holds: { held: boolean; refused: boolean }, memory?: WorldMemory,
): CutStanding | null {
  const key = surroundingsGroupKey(surroundings, trees, row.classes, cut);
  const read = key === null ? undefined : pool.around.get(key)?.get(row.qid);
  const near = read ?? (holds.held || holds.refused ? NO_SURROUNDINGS : undefined);
  if (!near) return null;
  const signals = candidateOf(row, pool, holds.held, memory);
  const { candidate, around } = surroundings.venues ? withVenues(row.qid, signals, near, pool, holds.held, memory) : { candidate: signals, around: near };
  const returning = !holds.held && surroundings.returning?.has(row.qid) === true;
  const stays = surroundingsVerdict(candidate, around, cut, holds.held || returning);
  // What a held place is kept by unread, a returning one is not: it waits outside, as a newcomer.
  const verdict = returning && stays.why.code === 'kept-surroundings-unread' ? surroundingsVerdict(candidate, around, cut, false) : stays;
  const counted = read !== undefined || holds.held || returning;
  return { standing: standingOf(verdict, counted), why: verdict.why, counted };
}

/** The floors a place meets before its surroundings are read: a verdict of these needs none read. */
const FLOOR_CODES: readonly string[] = ['under-surroundings-editions', 'under-surroundings-readers'];

/**
 * The tier's refusals: what a world refusal keeps beside its own. A place the
 * cut lets in, holds or keeps unread is not one, since a world refusal of it
 * then stands for another rule's (`needs-a-guide` on a bridge no guide uses),
 * and its passing doors would read as a place that is in.
 */
const NEARBY_REFUSALS: readonly string[] = ['below-surroundings-cut', 'too-few-neighbours', ...FLOOR_CODES];

/**
 * The cut's refusal of one place of the kind's classes, as the tier read it
 * this run: its surroundings' figures and lines where it was measured, the
 * floor it is under where it was not; null for a place the cut lets in or
 * holds, an item outside the pool or the kind's classes, and an unmeasured
 * place over the floors, whose verdict against no neighbours would read as
 * neighbours counted and found too few.
 */
function nearbyVerdict<Trees>(
  surroundings: SurroundingsKind<Trees, unknown>, trees: Trees, pool: SurroundingsPool, cut: SurroundingsCut,
  held: ReadonlySet<string>, memory: WorldMemory | undefined, named: ReadonlySet<string>, qid: string,
): AdmissionWhy | null {
  const row = pool.rows.get(qid);
  if (!row || !(row.classes.some((c) => surroundings.classesOf(trees).has(c)) || named.has(qid))) return null;
  const holds = { held: held.has(qid), refused: memory?.refused?.surroundings.has(qid) === true };
  const key = surroundingsGroupKey(surroundings, trees, row.classes, cut);
  const measured = key !== null && pool.around.get(key)?.has(qid) === true;
  const judged = judgedRow(surroundings, trees, row, pool, cut, holds, memory);
  const why = judged ? judged.why : surroundingsVerdict(candidateOf(row, pool, holds.held, memory), NO_SURROUNDINGS, cut, holds.held).why;
  const refusals = measured ? NEARBY_REFUSALS : FLOOR_CODES;
  return refusals.includes(why.code) ? why : null;
}

/**
 * A world refusal under every bar with the surroundings tier's refusal of the
 * place beside it (#2179): the tier's code as `nearby`, and its figures and
 * lines, so the card shows both tiers' tests. The world's own figures win
 * where both name one; a refusal of another code, or a place the tier did not
 * refuse, is left as it is.
 */
export function withNearby<E extends FilteredEntity>(entity: E, nearby: SurroundingsArrivals<unknown>['nearby']): E {
  if (entity.why.code !== 'below-world-bars' || !nearby) return entity;
  const near = nearby(entity.externalId);
  if (!near) return entity;
  return { ...entity, why: { code: entity.why.code, evidence: { ...near.evidence, ...entity.why.evidence, nearby: near.code } } };
}

/**
 * Where the cut leaves every row of the kind's classes, and every item it
 * measures beside them, that the world tier did not admit: the one reading of
 * the pool the run's survivors are taken from (`survivorsOf`) and a dry run of
 * a class change compares two pools by (`surroundingsDryRun.ts`, #3095). A row
 * `judgedRow` reads nothing of is not in it. `cut` is the year's
 * (`yearCut`).
 */
export function cutStandings<Trees>(
  surroundings: SurroundingsCutKind<Trees>, trees: Trees, worldAdmitted: ReadonlySet<string>, pool: SurroundingsPool,
  held: ReadonlySet<string>, cut: SurroundingsCut, memory?: WorldMemory, named: ReadonlySet<string> = new Set(),
): Map<string, CutStanding> {
  const classes = surroundings.classesOf(trees);
  // What the source holds refused in this tier is judged as a newcomer, and named
  // when it stays out, so its refusal carries this run's reason (#2650).
  const refused = memory?.refused?.surroundings ?? new Set<string>();
  const standings = new Map<string, CutStanding>();
  for (const row of pool.rows.values()) {
    if (worldAdmitted.has(row.qid) || !(row.classes.some((c) => classes.has(c)) || named.has(row.qid))) continue;
    const judged = judgedRow(surroundings, trees, row, pool, cut, { held: held.has(row.qid), refused: refused.has(row.qid) }, memory);
    if (judged) standings.set(row.qid, judged);
  }
  return standings;
}

/** The candidates of the kind's classes, and the items it measures beside them, the cut admits, with the notes they clear it by. */
function survivorsOf<Trees>(
  surroundings: SurroundingsKind<Trees, unknown>, trees: Trees, worldAdmitted: ReadonlySet<string>, pool: SurroundingsPool,
  held: ReadonlySet<string>, cut: SurroundingsCut, memory?: WorldMemory, named: ReadonlySet<string> = new Set(),
): { survivors: string[]; notes: Map<string, AdmissionWhy>; fell: Map<string, AdmissionWhy>; candidates: number } {
  const survivors: string[] = [];
  const notes = new Map<string, AdmissionWhy>();
  const fell = new Map<string, AdmissionWhy>();
  const refused = memory?.refused?.surroundings ?? new Set<string>();
  let candidates = 0;
  for (const [qid, judged] of cutStandings(surroundings, trees, worldAdmitted, pool, held, cut, memory, named)) {
    if (judged.counted) candidates += 1;
    if (judged.standing === 'in') { survivors.push(qid); notes.set(qid, judged.why); }
    // Out with the cut's own reason, rather than the sweep's generic one.
    else if (judged.standing === 'out' && (held.has(qid) || refused.has(qid))) fell.set(qid, judged.why);
  }
  return { survivors, notes, fell, candidates };
}

/**
 * The places of `passed` a guide says people go to see, where their type needs
 * one, and the refusals of the rest. A tunnel, a dam, a lock or a bridge the cut
 * admits by its readers or editions is still no sight until a guide says people
 * go to see it (ADR-0175, #2324), and without a usage build a held one is read
 * by its guide as last read. A bridge with a heritage designation counts as
 * guided: its designation is read of the few no guide uses, off the subset the
 * tier reads (`subsetStandingFacts`), imported where it is asked so a run that
 * asks nothing loads none of the subset's entity reader.
 */
async function guidedOnly<P extends { qid: string; entity: PoolEntity; verdict: { type: string } }>(
  passed: readonly P[], pool: SurroundingsPool, held: ReadonlySet<string>, cut: SurroundingsCut, memory?: WorldMemory,
): Promise<{ kept: P[]; refused: FilteredEntity[] }> {
  const unguidedOf = (qid: string, type: string, heritage = false) =>
    needsAGuide(type, guideOf(qid, pool, held.has(qid), memory), held.has(qid), cut, heritage);
  const ask = passed.filter(({ qid, verdict }) => cut.heritageForTypes.includes(verdict.type) && unguidedOf(qid, verdict.type));
  const standing = ask.length
    ? await (await import('../subset/standing.js')).subsetStandingFacts(ask.map(({ qid }) => qid))
    : new Map<string, { heritage: boolean }>();
  const kept: P[] = [];
  const refused: FilteredEntity[] = [];
  for (const place of passed) {
    const unguided = unguidedOf(place.qid, place.verdict.type, standing.get(place.qid)?.heritage === true);
    if (unguided) refused.push({ externalId: place.qid, name: place.entity.label, why: unguided });
    else kept.push(place);
  }
  return { kept, refused };
}

/** The refusal of a place out of the cut: one this tier admitted falls, one it held refused stays so, no change for the changeset (#2650). */
function fellRefusal(qid: string, name: string, why: AdmissionWhy, admitted: boolean): FilteredEntity {
  return admitted ? { externalId: qid, name, why } : { externalId: qid, name, why, standing: true };
}

/**
 * The kind's surroundings-tier arrivals this run: every candidate of the kind's classes
 * the cut admits that the world tier did not (`worldAdmitted`), the kind's
 * rule passed, as rows of the surroundings tier with the cut's note for the
 * curator. `pool` is the pass's surroundings pool, or null where the run read the
 * live service and none could be read. `memory` is what the source's runs last
 * read (`worldMemory.ts`): where the pool reads no guide's use, a place the
 * tier holds is read by whether a guide used it when last read (ADR-0175
 * decision 6). `named` is what the kind measures beside its classes
 * (`SurroundingsKind.named`).
 */
export async function surroundingsArrivals<Trees, Context, T>(
  run: SubjectRunner,
  sparql: SparqlFn,
  surroundings: SurroundingsKind<Trees, Context>,
  trees: Trees,
  worldAdmitted: ReadonlySet<string>,
  build: SurroundingsBuilder<T>,
  pool: SurroundingsPool | null,
  held: ReadonlySet<string>,
  cut: SurroundingsCut = SURROUNDINGS_CUT,
  memory?: WorldMemory,
  named: ReadonlySet<string> = new Set(),
): Promise<SurroundingsArrivals<T>> {
  const { logPrefix } = surroundings;
  if (!cut.enabled) {
    const skipped = 'The surroundings tier is switched off (SURROUNDINGS_CUT.enabled)';
    console.log(`${logPrefix} ${skipped}`);
    return { ...none<T>(), skipped };
  }
  if (!pool) {
    const skipped = 'The surroundings tier is read from the local subset alone (ADR-0171); this run read the live service, so none was read';
    console.log(`${logPrefix} ${skipped}`);
    return { ...none<T>(), skipped };
  }
  if (pool.unread) {
    console.log(`${logPrefix} ${pool.unread}`);
    return { ...none<T>(), skipped: pool.unread };
  }
  // The readers' floor is what the pool's year yields at the cut's rank (ADR-0184).
  const yearly = yearCut(cut, pool.minReaders);
  const { survivors, notes, fell, candidates } = survivorsOf(
    surroundings as SurroundingsKind<Trees, unknown>, trees, worldAdmitted, pool, held, yearly, memory, named,
  );
  console.log(`${logPrefix} Surroundings tier: ${candidates.toLocaleString('en')} candidates of the kind's classes at ${yearly.minLanguages}+ editions `
    + `and ${(yearly.stayReadersShare * yearly.minReaders).toLocaleString('en')}+ readers (a floor of ${yearly.minReaders.toLocaleString('en')} this year), `
    + `${survivors.length.toLocaleString('en')} clear the cut within ${yearly.radiusKm} km, ${[...fell.keys()].filter((qid) => held.has(qid)).length} it held fell${guidesClause(pool, surroundings.venues === true)}`);
  const nearby = (qid: string) => nearbyVerdict(surroundings as SurroundingsKind<Trees, unknown>, trees, pool, yearly, held, memory, named, qid);
  if (!survivors.length && !fell.size) return { ...none<T>(), nearby };

  // The survivors asked about by id, with everything the kind's rule reads of a
  // candidate: a kind with no pool question of its own, so the gather reads them
  // alone. Its editions add no candidate here, but still read what the rule needs
  // past a candidate's own statements: who made a sculpture garden (#2037),
  // without which Parikkala Sculpture Park, Veijo Rönkkönen's, is refused as a garden.
  const editions = surroundings.kind.editions && { ...surroundings.kind.editions, enter: async () => [] };
  const byId: PlaceKind<Trees> = { ...surroundings.kind, poolClasses: () => ({ broad: [], narrow: [] }), admissionPool: undefined, entrances: undefined, editions };
  run.phase(`Asking about the ${survivors.length} places the surroundings cut admits...`);
  const gathered = await gatherPlaces(run, [{ kind: byId, admitted: new Set([...survivors, ...fell.keys()]) }]);
  const share = shareOf(gathered, byId);
  const asked = survivors.flatMap((qid) => share.pool.get(qid) ?? []);
  const namedSurvivors = new Set(survivors.filter((qid) => named.has(qid)));
  const context = (surroundings.context ? await surroundings.context(asked, share, sparql, namedSurvivors) : undefined) as Context;
  const items: T[] = [];
  const filtered: FilteredEntity[] = [];
  const passed: { qid: string; entity: PoolEntity; verdict: Extract<ReturnType<typeof surroundings.verdict>, { pass: true }> }[] = [];
  for (const qid of survivors) {
    const entity = share.pool.get(qid);
    if (!entity) continue;
    const verdict = surroundings.verdict(entity, share, context);
    if (!verdict.pass) {
      filtered.push({ externalId: qid, name: entity.label, why: verdict.why });
      continue;
    }
    passed.push({ qid, entity, verdict });
  }
  const { kept, refused } = await guidedOnly(passed, pool, held, yearly, memory);
  filtered.push(...refused);
  for (const { qid, entity, verdict } of kept) items.push(build(entity, share.facts.get(qid)?.classes ?? [], verdict, notes.get(qid) ?? null));
  for (const [qid, why] of fell) filtered.push(fellRefusal(qid, share.pool.get(qid)?.label ?? qid, why, held.has(qid)));
  console.log(`${logPrefix} Surroundings tier: ${items.length} admitted by the kind's rule, ${refusedWords(filtered)}`);
  return { items, filtered, nearby };
}
