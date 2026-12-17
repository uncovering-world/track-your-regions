/**
 * The dry run of a class change in the surroundings pool (#3095, ADR-0175
 * decision 5, `docs/tech/filling-a-kind.md` § 11.3): the pass's pool built
 * twice, without the change and with it, and the places of the other kinds
 * whose standing in the surroundings cut moves between the two.
 *
 * Every step is the place pass's own, never a copy of it: the gather of
 * places over the pass's kinds (`gatherPlaces`), the pool's members
 * (`surroundingsPoolMembers`) and its build (`poolOf`, `readSurroundingsPool`),
 * and each source's cut over the pool (`PassKind.cuts`, `cutStandings`), with
 * what the catalogue holds as the run would read it: the rows the world tier
 * admits, the rows the surroundings tier holds and what the source last read
 * (`readWorldMemory`). It writes nothing: a run of it on the development
 * database connects as a role refused every write (`scripts/surroundingsDryRun.ts`).
 *
 * "Without the change" is one of two pools: this checkout's members without a
 * kind's classes (adding a kind), or the members another checkout saved
 * (changing a kind's classes, saved on the base by `savedMembersOf`). Either
 * is built by this checkout's code, so the two pools differ by their members alone.
 */

import { pool } from '../../../db/index.js';
import { holdCopiesForReading } from '../../dumps/swapGuard.js';
import { kindRecordSql, MEMBERSHIPS } from '../../../db/membership.js';
import type { SourceRecordsRow } from '../../../db/schema.generated.js';
import { admittedExternalIds } from '../admission.js';
import { subsetOnlyDoor } from '../subset/reader.js';
import { latestSubset } from '../../dumps/wikidata/subsetTables.js';
import { termsOf } from '../subset/entities.js';
import type { SparqlFn } from '../wikidataQueries.js';
import type { SubjectRunner } from '../publicArt/subjects.js';
import { gatherPlaces, kindClasses, shareOf, walkTrees, type GatheredPlaces, type GatherRequest } from './gather.js';
import { poolOf } from './keptGather.js';
import { passKinds, surroundingsPoolMembers } from './placePass.js';
import { readSurroundingsPool, type PoolMembers, type SurroundingsGroup } from './surroundingsPool.js';
import { SURROUNDINGS_CUT } from './surroundingsCut.js';
import type { CutStanding } from './surroundingsTier.js';
import { readWorldMemory } from './worldMemory.js';
import type { WorldMemory } from './worldBars.js';
import { cutFlips, dryRunReport, type DryRunFlip, type DryRunRecord } from './surroundingsDryRunTable.js';

/**
 * A pool's members as one checkout saves them for another to build its pool
 * from: what the members are, as data, and the subset dump they were read
 * from, since members read from another dump would report the dump's changes
 * as the class change's.
 */
export interface SavedMembers {
  dumpDate: string;
  classes: string[];
  items: string[];
  venues: string[];
}

/**
 * The change the dry run measures: the pool without the classes only one
 * source's kind asks (`without`), or the members another checkout saved
 * (`before`), the places of the sources `changed` names left out of the table.
 */
export type PoolChange =
  | { without: number }
  | { before: SavedMembers; changed: readonly number[] };

/** What the dry run reports as it goes, one phase at a time. */
export type DryRunLog = (message: string) => void;

/** The pass's gather, read once through the subset door, as the pass reads it. */
interface PassGather {
  dumpDate: string;
  gathered: GatheredPlaces;
  sparql: SparqlFn;
  run: SubjectRunner;
}

/** A pool built, read by every cut, then let go: its size and year, and each source's standings. */
interface PoolReading {
  size: number;
  year?: string;
  standings: Map<number, ReadonlyMap<string, CutStanding>>;
}

/** What each source's cut is read against: the rows its world tier admits, the rows its surroundings tier holds, what it last read. */
type Catalogue = Map<number, { world: ReadonlySet<string>; held: ReadonlySet<string>; memory: WorldMemory }>;

/** The pass's gather of places, through the subset door and nothing else: no live question is asked. */
async function readPassGather(log: DryRunLog): Promise<PassGather> {
  const built = await latestSubset();
  if (!built) throw new Error('No Wikidata subset is built, and the surroundings pool is read from it alone: build it under Public Dumps first');
  log(`Reading Wikidata from the local subset of the ${built.dumpDate} dump`);
  const sparql = subsetOnlyDoor();
  const run: SubjectRunner = { sparql, phase: log, step: async () => undefined, cancelled: () => false };
  const requests: GatherRequest[] = [];
  for (const { share } of passKinds()) if (share) requests.push({ kind: share.kind, admitted: await share.admitted() });
  const gathered = await gatherPlaces(run, requests, await walkTrees(run, requests));
  return { dumpDate: built.dumpDate, gathered, sparql, run };
}

/** This checkout's pool members without the classes of `sourceId`'s kind: every other kind's classes, as the gather reads them. */
async function membersWithout(read: PassGather, sourceId: number): Promise<{ members: PoolMembers; groups: SurroundingsGroup[] }> {
  const kinds = passKinds();
  const changed = kinds.find((kind) => kind.sourceIds.includes(sourceId));
  if (!changed?.share) throw new Error(`Source ${sourceId} fills no place kind of the pass`);
  if (changed.sourceIds.length > 1) {
    throw new Error(`Sources ${changed.sourceIds.join(' and ')} share one gather of classes: leave them out together by saving the base's members`);
  }
  const others = kinds.filter((kind) => kind !== changed);
  const classes = new Set(others.flatMap(({ share }) => (share ? [...kindClasses(share.kind, shareOf(read.gathered, share.kind).trees)] : [])));
  return surroundingsPoolMembers({ ...read.gathered, classes }, read.sparql, read.run, others.flatMap((kind) => kind.surroundings()));
}

/**
 * Run `work` holding the copies it reads as the place pass holds them
 * (`holdCopiesForReading`, `syncPass.ts`): no swap of the subset or the
 * readership year lands between the two pools, which would read a new year as
 * the change's doing.
 */
async function holdingCopies<T>(work: () => Promise<T>): Promise<T> {
  const release = await holdCopiesForReading();
  try {
    return await work();
  } finally {
    await release();
  }
}

/** This checkout's pool members, as data for another checkout to build its pool from. */
export async function savedMembersOf(log: DryRunLog): Promise<SavedMembers> {
  return holdingCopies(async () => {
    const read = await readPassGather(log);
    const { members } = await surroundingsPoolMembers(read.gathered, read.sparql, read.run);
    return { dumpDate: read.dumpDate, classes: [...members.classes].sort(), items: [...(members.items ?? [])].sort(), venues: [...(members.venues ?? [])].sort() };
  });
}

/** What every source's cut reads of the catalogue, read once for both pools. */
async function catalogueOf(sourceIds: readonly number[]): Promise<Catalogue> {
  const catalogue: Catalogue = new Map();
  for (const sourceId of sourceIds) {
    catalogue.set(sourceId, {
      world: await admittedExternalIds(sourceId, undefined, 'world'),
      held: await admittedExternalIds(sourceId, undefined, 'surroundings'),
      memory: await readWorldMemory(sourceId),
    });
  }
  return catalogue;
}

/** Build one pool as the pass builds it, read every source's cut over it, and keep only the standings. */
async function readPool(
  read: PassGather, built: { members: PoolMembers; groups: SurroundingsGroup[] }, catalogue: Catalogue, log: DryRunLog,
): Promise<PoolReading> {
  const made = await poolOf({ key: null, read: false, note: {} }, built.members, SURROUNDINGS_CUT, built.groups, read.run, readSurroundingsPool);
  // An unread pool cuts nothing, and two of them would report that the change moves nothing.
  if (made.unread) throw new Error(`The surroundings pool was not read, so the change cannot be measured: ${made.unread}`);
  log(`Pool of ${made.rows.size.toLocaleString('en')} items read in ${made.seconds} s`);
  const cuts = passKinds().flatMap((kind) => kind.cuts()).filter(({ sourceId }) => catalogue.has(sourceId));
  const standings = new Map<number, ReadonlyMap<string, CutStanding>>();
  for (const { sourceId, cut } of cuts) {
    const holds = catalogue.get(sourceId)!;
    standings.set(sourceId, cut.standings(read.gathered, holds.world, made, holds.held, holds.memory));
  }
  return { size: made.rows.size, ...(made.year ? { year: made.year } : {}), standings };
}

/** What the catalogue holds of each moved place in its source: its record's admission, tier, code and name. */
async function recordsOf(sourceId: number, qids: readonly string[]): Promise<Map<string, DryRunRecord>> {
  if (!qids.length) return new Map();
  const result = await pool.query<Pick<SourceRecordsRow, 'external_id' | 'admission' | 'tier' | 'admission_code'> & { name: string }>(
    `SELECT m.external_id, e.name, m.admission, m.tier, m.admission_code
       FROM ${MEMBERSHIPS} m JOIN experiences e ON e.id = m.experience_id
      WHERE m.source_id = $1 AND ${kindRecordSql('m')} AND m.external_id = ANY($2::text[])`,
    [sourceId, qids],
  );
  return new Map(result.rows.map((row) => [row.external_id, { name: row.name, admission: row.admission, tier: row.tier, code: row.admission_code }]));
}

/** The sources' names, for the table. */
async function sourceNames(): Promise<Map<number, string>> {
  const result = await pool.query<{ id: number; name: string }>('SELECT id, name FROM experience_sources');
  return new Map(result.rows.map((row) => [row.id, row.name]));
}

/** The pool's line of the report: its size and the year its readers were read over. */
function poolLine(label: string, reading: PoolReading): string {
  const year = reading.year ? `, readers over ${reading.year}` : '';
  return `${label}: ${reading.size.toLocaleString('en')} items${year}`;
}

/**
 * The dry run itself: both pools built in turn, one held in memory at a time,
 * every other source's cut read over each, and the report of what moved.
 */
export async function surroundingsDryRun(change: PoolChange, log: DryRunLog): Promise<string[]> {
  if (!SURROUNDINGS_CUT.enabled) throw new Error('The surroundings tier is switched off in the register, so there is no pool to compare');
  return holdingCopies(() => compared(change, log));
}

/** The two pools read under the copies' hold, and the report of what moved between them. */
async function compared(change: PoolChange, log: DryRunLog): Promise<string[]> {
  const read = await readPassGather(log);
  if ('before' in change && change.before.dumpDate !== read.dumpDate) {
    throw new Error(`The base's members were read from the ${change.before.dumpDate ?? 'unnamed'} subset and this checkout reads the ${read.dumpDate} one. Save them again on the base.`);
  }
  const after = await surroundingsPoolMembers(read.gathered, read.sparql, read.run);
  const changed = 'without' in change ? passKinds().find((kind) => kind.sourceIds.includes(change.without))?.sourceIds ?? [] : change.changed;
  const before = 'without' in change ? await membersWithout(read, change.without) : {
    members: { classes: new Set(change.before.classes), items: new Set(change.before.items), venues: new Set(change.before.venues), venueLine: after.members.venueLine },
    groups: after.groups,
  };
  const sources = passKinds().flatMap((kind) => kind.cuts()).map(({ sourceId }) => sourceId).filter((id) => !changed.includes(id));
  const catalogue = await catalogueOf(sources);
  const added = [...after.members.classes].filter((cls) => !before.members.classes.has(cls)).length;
  const dropped = [...before.members.classes].filter((cls) => !after.members.classes.has(cls)).length;
  log(`The change adds ${added} classes and drops ${dropped}. Building the pool without it`);
  const without = await readPool(read, before, catalogue, log);
  log('Building the pool with the change');
  const withChange = await readPool(read, after, catalogue, log);

  const flips: DryRunFlip[] = [];
  for (const sourceId of sources) {
    const moved = cutFlips(sourceId, without.standings.get(sourceId) ?? new Map(), withChange.standings.get(sourceId) ?? new Map());
    const records = await recordsOf(sourceId, moved.map((flip) => flip.qid));
    flips.push(...moved.map((flip) => ({ ...flip, record: records.get(flip.qid) ?? null })));
  }
  const names = await termsOf([...new Set(flips.filter((flip) => !flip.record).map((flip) => flip.qid))]);
  const kinds = await sourceNames();
  return [
    poolLine('Pool without the change', without),
    poolLine('Pool with the change', withChange),
    `Classes the change adds: ${added}. Classes it drops: ${dropped}. Kinds read: ${sources.map((id) => kinds.get(id) ?? id).join(', ')}.`,
    '',
    ...dryRunReport(flips, (id) => kinds.get(id) ?? `source ${id}`, (qid) => names.get(qid)?.label ?? qid),
  ];
}
