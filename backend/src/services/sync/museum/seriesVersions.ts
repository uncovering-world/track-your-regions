/**
 * A version the artist made again is a work of its own (ADR-0225 § Its works
 * and decision 26, #1733): a museum that holds one version of a painting
 * series shows that version, with its own name, year, makers and picture, in
 * place of the series. MoMA shows *Dance (I)*, 1909, and the Hermitage *Dance
 * II*, 1910, where both would show one *Dance*, the Hermitage's.
 *
 * The rule:
 *
 * 1. A series is a pool work typed `painting series`. One that is a panel form
 *    too (`PANEL_CLASSES`) is one object split between museums, as the Melun
 *    Diptych is, and one that is an edition too is one work wherever an
 *    impression of it hangs. Neither is touched.
 * 2. It counts only where the run writes it at two venues or more, the ones it
 *    admits and the ones its source holds a record of together.
 * 3. Its versions are the works of the kind it names as parts and the ones that
 *    name it as their whole (`fetchSeriesVersions`), an edition left out.
 * 4. A version is where its own statements place it, by the path a pool work
 *    takes: an ended statement places nothing, and a lost version is nowhere.
 * 5. At each venue of the series that holds a version, its versions replace it.
 *    A venue that holds none keeps the series, and a version anywhere else is
 *    not added.
 * 6. A series at the fame line that stands nowhere itself brings its versions
 *    to the museums that hold them: *The Card Players* is five paintings, and
 *    the Courtauld, the Orsay and the Metropolitan each show their own. Nobody
 *    is asked where such a series is shown, unless its versions stand nowhere
 *    either (ADR-0347 decision 2, `unplacedWorks.ts`).
 *
 * Admission is settled before the swap and reads the series alone: what the
 * world knows is the series, so it is what a museum is admitted for.
 *
 * **A version is as famous as its series**, where that is more than its own
 * editions: the articles about the series are about its versions, and *Dance
 * (I)* has two of its own. Its Iconic badge follows, by the line or by the
 * readership door that opened for the series (`doorOver`).
 */

import { EDITORIAL_OUT } from './artTest.js';
import { placeArtwork } from './placement.js';
import { ICONIC_SITELINKS } from './tier1.js';
import { placedWhateverAdmits } from './unwrittenVenues.js';
import { extendVenueGraph, makeResolver, survivorOf } from './venueGraph.js';
import { fetchSeriesVersions } from './seriesVersionQueries.js';
import { fetchWorksByIds, type WorkDetails } from './venueSideQueries.js';
import { typerOf } from './venueSide.js';
import { collectStatements } from './worksGather.js';
import { unseenReason, type WorksCollection, type WorksCollectorOptions } from './worksCollector.js';
import type { LinkTimes } from './linkPeriods.js';
import type { PoolWork } from './queries.js';
import type { ReadershipDoor } from '../readershipDoor.js';
import { chunk, unique, type QueryRunner } from '../wikidataQueries.js';
import { isQid } from '../wikidataUtils.js';

const PAINTING_SERIES = 'Q15727816';

/** The panel forms: one object, whose panels may hang in different museums. */
const PANEL_CLASSES: ReadonlySet<string> = new Set([
  'Q79218', // triptych
  'Q1278452', // polyptych
  'Q475476', // diptych
  'Q15711026', // altarpiece
  'Q11801536', // winged altarpiece
]);

const BATCH = 50;

/** Where each work is, by the work's id. */
type Placements = Record<string, string[]>;

export interface SwapInput {
  collection: WorksCollection;
  /** Where the run writes each work among the venues it admits. */
  current: Placements;
  /** Where the run places each work, whatever admits the venue (`placedWhateverAdmits`). */
  placedAt: Placements;
  /** The venues the source holds a record of, where the run writes works too (#3236). */
  recorded: ReadonlySet<string>;
  /** The museums the run admits. */
  admitted: ReadonlySet<string>;
}

export interface SeriesSwap extends Pick<WorksCollection, 'pool' | 'statements' | 'resolver' | 'afterFolds'> {
  current: Placements;
  placedAt: Placements;
  /** The versions the pool did not hold, by id. */
  added: ReadonlySet<string>;
  /** Of those, the versions that stand in a series' place (rule 5). */
  inPlace: ReadonlySet<string>;
  /** The series a version stands for at a venue, by the version's id; empty for any other work. */
  versionOf: (work: string, venue: string) => string[];
  /** Whether a version stands for the series at a venue. */
  replacedAt: (series: string, venue: string) => boolean;
  /** The series a version stands for at every venue the run would write them at. */
  replaced: string[];
  /** The series each version stands for, at whichever venue. */
  seriesOf: ReadonlyMap<string, readonly string[]>;
  /** Where the versions of each series that stands nowhere itself are (rule 6), by the series' id. */
  broughtTo: Placements;
}

const carries = (work: PoolWork, classes: ReadonlySet<string>): boolean =>
  (work.classes ?? []).some((cls) => classes.has(cls.qid));

/** Whether a pool work is a series of versions (rule 1). */
const isSeries = (work: PoolWork, collection: WorksCollection): boolean =>
  carries(work, new Set([PAINTING_SERIES])) && !carries(work, PANEL_CLASSES) && !carries(work, collection.editionClasses);

/** The famous series no venue holds as a whole (rule 6). */
function seriesNowhere({ collection }: SwapInput): string[] {
  return [...collection.pool.values()].filter((work) => work.sitelinks >= ICONIC_SITELINKS && isSeries(work, collection)
    && !collection.afterFolds[work.qid]?.length && !collection.unseen[work.qid]).map((work) => work.qid);
}

/** Each series the rule reads, with the venues the run writes it at (rules 1 and 2). */
function seriesInSeveralVenues({ collection, current, placedAt, recorded }: SwapInput): Map<string, string[]> {
  const series = new Map<string, string[]>();
  for (const [qid, work] of collection.pool) {
    if (!isSeries(work, collection)) continue;
    const venues = unique([...current[qid] ?? [], ...(placedAt[qid] ?? []).filter((venue) => recorded.has(venue))]);
    if (venues.length > 1) series.set(qid, venues);
  }
  return series;
}

/** What each version the pool does not hold is, read by id: a named work of the kind, and no edition (rule 3). */
async function readVersions(run: QueryRunner, qids: string[], collection: WorksCollection): Promise<Map<string, WorkDetails>> {
  const read = new Map<string, WorkDetails>();
  for (const batch of chunk(qids, BATCH)) {
    await run.step();
    for (const [qid, details] of await fetchWorksByIds(run, batch)) {
      const classes = [...details.classes.keys()];
      const ofTheKind = classes.some((cls) => collection.askedClasses.has(cls)) && !classes.some((cls) => collection.editionClasses.has(cls));
      if (ofTheKind && !isQid(details.work.label)) read.set(qid, details);
    }
  }
  return read;
}

/** The versions the pool does not hold: each as the kind types it, its statements, and where they place it (rule 4). */
async function placeVersions(
  run: QueryRunner, details: Map<string, WorkDetails>, collection: WorksCollection, opts: WorksCollectorOptions,
): Promise<{ works: Map<string, PoolWork>; statements: WorksCollection['statements']; placed: Placements; resolver: WorksCollection['resolver'] }> {
  const statements = await collectStatements(run, [...details.keys()]);
  const seeds = unique([...statements.values()].flat().map((s) => s.venue).filter((v): v is string => v !== null));
  const graph = await extendVenueGraph(run, collection.graph, seeds, opts.rule);
  const resolver = makeResolver(graph, opts.rule);
  const typed = typerOf(opts, collection.askedClasses);
  const works = new Map<string, PoolWork>();
  const placed: Placements = {};
  for (const [qid, row] of details) {
    const own = statements.get(qid) ?? [];
    const lost = new Map([...row.classes].filter(([cls]) => collection.lostClasses.has(cls)).map(([, label]) => [qid, label]));
    const venues = placeArtwork(
      own, resolver.resolve, graph.ancestors, resolver.keptBack, resolver.standsForHouses, resolver.standsWithin,
    );
    works.set(qid, typed(row));
    placed[qid] = unseenReason(qid, own, lost) === null
      ? unique(venues.map((venue) => survivorOf(collection.folds, venue)))
      : [];
  }
  return { works, statements, placed, resolver };
}

/** At each venue of each series, the versions it holds, where it holds any (rule 5): the series, the venue, the versions. */
function swapsOf(
  series: ReadonlyMap<string, string[]>, versions: ReadonlyMap<string, string[]>, at: (version: string) => readonly string[],
): Array<{ series: string; venue: string; versions: string[] }> {
  return [...series].flatMap(([qid, venues]) => venues.flatMap((venue) => {
    const here = (versions.get(qid) ?? []).filter((version) => at(version).includes(venue));
    return here.length ? [{ series: qid, venue, versions: here }] : [];
  }));
}

/** The placements with each series gone where versions stand for it, and each version the pool did not hold put there. */
function swapped(placements: Placements, swaps: ReturnType<typeof swapsOf>, added: ReadonlySet<string>): Placements {
  const out = { ...placements };
  for (const { series, venue, versions } of swaps) {
    if (!placements[series]?.includes(venue)) continue;
    out[series] = out[series].filter((one) => one !== venue);
    // A version the pool holds is placed there already.
    for (const version of versions) if (added.has(version)) out[version] = unique([...out[version] ?? [], venue]);
  }
  return out;
}

/** The placements with each version the pool did not hold put where it is, of the venues that count. */
function brought(placements: Placements, versions: readonly string[], placed: Placements, counts: (venue: string) => boolean): Placements {
  const out = { ...placements };
  for (const version of versions) {
    const venues = unique([...out[version] ?? [], ...(placed[version] ?? []).filter(counts)]);
    if (venues.length) out[version] = venues;
  }
  return out;
}

/** Put each series' versions in its place at the museums that hold them. Admission is settled before it is called. */
export async function swapSeriesForVersions(
  run: QueryRunner, input: SwapInput, opts: WorksCollectorOptions,
): Promise<SeriesSwap> {
  const { collection, current, placedAt } = input;
  const series = seriesInSeveralVenues(input);
  const nowhere = seriesNowhere(input);
  const asked = [...series.keys(), ...nowhere];
  if (asked.length > 0) run.phase(`Reading the versions of ${asked.length} painting series...`);
  const versions = new Map<string, string[]>();
  for (const batch of chunk(asked, BATCH)) {
    await run.step();
    for (const [qid, found] of await fetchSeriesVersions(run.sparql, batch)) versions.set(qid, found);
  }
  const { pool } = collection;
  const pooled = (qid: string) => pool.get(qid);
  const details = await readVersions(run, unique([...versions.values()].flat()).filter((qid) => !pool.has(qid)), collection);
  const read = await placeVersions(run, details, collection, opts);
  const at = (version: string): readonly string[] => {
    const held = pooled(version);
    if (!held) return read.placed[version] ?? [];
    return carries(held, collection.editionClasses) ? [] : placedAt[version] ?? [];
  };
  const swaps = swapsOf(series, versions, at);

  const carried = nowhere.map((qid) => ({ series: qid, versions: (versions.get(qid) ?? []).filter((version) => at(version).length > 0) }))
    .filter((one) => one.versions.length > 0);

  const seriesOf = new Map<string, string[]>();
  for (const one of [...swaps, ...carried]) {
    for (const version of one.versions) seriesOf.set(version, unique([...seriesOf.get(version) ?? [], one.series]));
  }
  const added = new Set([...seriesOf.keys()].filter((qid) => !pool.has(qid)));
  const outPool = new Map(pool);
  const statements = new Map(collection.statements);
  const afterFolds = { ...collection.afterFolds };
  for (const [version, of] of seriesOf) {
    const work = pooled(version) ?? read.works.get(version)!;
    outPool.set(version, { ...work, sitelinks: Math.max(work.sitelinks, ...of.map((qid) => pool.get(qid)!.sitelinks)) });
    if (!added.has(version)) continue;
    statements.set(version, read.statements.get(version) ?? []);
    afterFolds[version] = read.placed[version];
  }

  const named = (qid: string) => `${outPool.get(qid)?.label ?? qid} (${qid})`;
  const venueName = (qid: string) => collection.graph.details.get(qid)?.label ?? qid;
  console.log(`${opts.logPrefix} Painting series held at several places: ${series.size}, `
    + `${new Set(swaps.map((swap) => swap.series)).size} of them shown by their versions at ${new Set(swaps.map((swap) => swap.venue)).size} museums`);
  for (const swap of swaps) {
    const shown = swap.versions.map(named).join(', ');
    console.log(`${opts.logPrefix}   ${venueName(swap.venue)} shows ${shown} in place of ${named(swap.series)}`);
  }
  console.log(`${opts.logPrefix} Famous painting series that stand nowhere: ${nowhere.length}, ${carried.length} of them with versions that do`);
  for (const { series: qid, versions: held } of carried) {
    const where = held.map((version) => [version, 'at', at(version).map(venueName).join(', ')].join(' '));
    console.log(`${opts.logPrefix}   ${named(qid)}: ${where.join('; ')}`);
  }
  const carriedIn = unique(carried.flatMap((one) => one.versions)).filter((version) => added.has(version));
  const replacedAt = (qid: string, venue: string) => swaps.some((swap) => swap.series === qid && swap.venue === venue);
  return {
    pool: outPool,
    statements,
    resolver: read.resolver,
    afterFolds,
    current: brought(swapped(current, swaps, added), carriedIn, read.placed, (venue) => input.admitted.has(venue)),
    placedAt: brought(swapped(placedAt, swaps, added), carriedIn, placedWhateverAdmits(carriedIn, read.placed, EDITORIAL_OUT), () => true),
    added,
    inPlace: new Set(swaps.flatMap((swap) => swap.versions).filter((version) => added.has(version))),
    versionOf: (work, venue) => swaps.filter((swap) => swap.venue === venue && swap.versions.includes(work)).map((swap) => swap.series),
    replacedAt,
    replaced: [...series].filter(([qid, venues]) => venues.every((venue) => replacedAt(qid, venue))).map(([qid]) => qid),
    seriesOf,
    broughtTo: Object.fromEntries(carried.map((one) => [one.series, unique(one.versions.flatMap((version) => [...at(version)]))])),
  };
}

/** The readership door with each version of a series it opened for opened as the series was. */
export function doorOver(door: ReadershipDoor | null, seriesOf: SeriesSwap['seriesOf']): ReadershipDoor | null {
  if (!door) return null;
  const opened = new Map(door.opened);
  for (const [version, of] of seriesOf) {
    const read = of.map((qid) => door.opened.get(qid)).find((one) => one !== undefined);
    if (read && !opened.has(version)) opened.set(version, read);
  }
  return { ...door, opened };
}

/**
 * The works' times with no departure of a version that stands in a series'
 * place (`inPlace`). It is at a museum only there: where it left, the series stands or another
 * version does, and a *Daubigny's Garden* gone from the Kunstmuseum Basel
 * beside the series the museum still shows would read as two answers. A version
 * of a series that stands nowhere left as any other work does.
 */
export function timesOver(times: LinkTimes, inPlace: ReadonlySet<string>): LinkTimes {
  return { at: times.at, left: (work) => (inPlace.has(work) ? new Map() : times.left(work)) };
}

/**
 * Where the last run left each work, less each series where its versions stand
 * for it now: a swap is no loss, and the placement diff names none.
 */
export function previousLessSwapped(previous: Placements, replacedAt: SeriesSwap['replacedAt']): Placements {
  return Object.fromEntries(Object.entries(previous).flatMap(([work, venues]) => {
    const kept = venues.filter((venue) => !replacedAt(work, venue));
    return kept.length || !venues.length ? [[work, kept]] : [];
  }));
}
