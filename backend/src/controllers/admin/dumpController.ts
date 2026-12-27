/**
 * The admin panel's dump page (ADR-0101, #1433): the dumps the catalogue
 * reads, a verify build of one, a build that keeps what is made from it (the
 * local Wikidata subset, #1434), deriving what is kept again without the dump
 * (#1526), cutting a sample of the local copy and trying the build on it
 * (#1527), and stopping any of them. A build is queued for
 * the dump worker and followed through its ledger row (ADR-0106). The URL a
 * build fetches comes from the catalog alone (`services/dumps/catalog.ts`); a
 * caller names a dump by its key, which the route's schema holds to the
 * catalog's list.
 */

import type { z } from 'zod/v4';
import type { DumpBuildCancelled, DumpBuildStarted, Dumps, DumpSchedule } from '../../api/responses/dumps.js';
import { DUMPS } from '../../services/dumps/catalog.js';
import { newestLocalCopy } from '../../services/dumps/localCopies.js';
import { newestSample } from '../../services/dumps/samples.js';
import { buildProgress, cancelBuild, isoDay, startBuild, type DumpBuildProgress } from '../../services/dumps/buildQueue.js';
import { keeperOf, whatTheKeptNeeds, type Kept, type Keeper } from '../../services/dumps/keepers.js';
import { NOT_ASKED, newestDumps, type Newest } from '../../services/dumps/newestOnHost.js';
import {
  closeOrphanedBuilds, recentBuilds, type BuildKind, type BuildRequestRecord, type DumpBuildRow,
} from '../../services/dumps/ledger.js';
import { createError } from '../../middleware/errorHandler.js';
import type { dumpBuildBodySchema, dumpKeyParamSchema, dumpScheduleBodySchema } from '../../types/index.js';

type DumpParams = z.output<typeof dumpKeyParamSchema>;
type DumpBuildBody = z.output<typeof dumpBuildBodySchema>;

/** Whether the worker has asked the host for its newest dump, and whether it answered. */
function checkedOf(newest: Newest): 'not-yet' | 'answered' | 'unreachable' {
  if (newest.askedAt === null) return 'not-yet';
  return newest.answered ? 'answered' : 'unreachable';
}

/**
 * Whether a copy that follows another needs its rebuild because that input
 * moved, every part held and read as it stands meanwhile, rather than because a
 * part is missing (#2415): the card words the two apart.
 */
export function inputsMoved(keeper: Pick<Keeper, 'followsInputs'>, needs: ReturnType<typeof whatTheKeptNeeds>, built: Pick<Kept, 'readable'> | null): boolean {
  return Boolean(keeper.followsInputs) && needs === 'rebuild' && built?.readable === true;
}

/**
 * Whether a copy kept part by part needs its rebuild because the runs cannot
 * read it: a part was never kept, as after a build that was stopped, or a year
 * of readership was folded with no redirects at all (ADR-0334).
 */
export function partMissing(keeper: Pick<Keeper, 'keepsAsItGoes'>, needs: ReturnType<typeof whatTheKeptNeeds>, built: Pick<Kept, 'readable'> | null): boolean {
  return Boolean(keeper.keepsAsItGoes) && needs === 'rebuild' && built?.readable === false;
}

async function keepsOf(key: Dumps['dumps'][number]['key'], newest: Newest): Promise<Dumps['dumps'][number]['keeps']> {
  const keeper = keeperOf(key);
  if (!keeper) return null;
  const built = await keeper.latest();
  const needs = whatTheKeptNeeds(built, newest.date);
  return {
    title: keeper.title,
    feeds: keeper.feeds,
    built: built ? { dumpDate: built.dumpDate, swappedAt: built.swappedAt.toISOString() } : null,
    needs,
    newestDumpDate: newest.date,
    newestChecked: checkedOf(newest),
    newestCheckedAt: newest.askedAt?.toISOString() ?? null,
    writingDumpDate: newest.writing,
    rederives: keeper.rederive?.makes ?? null,
    samples: keeper.samples,
    fromCopy: keeper.fromCopy,
    schedule: { ...await keeper.schedule.read(), defaultEveryDays: keeper.schedule.defaultEveryDays },
    currentTo: Boolean(keeper.update),
    followsInputs: Boolean(keeper.followsInputs),
    inputsMoved: inputsMoved(keeper, needs, built),
    partMissing: partMissing(keeper, needs, built),
    archives: keeper.archives ? await keeper.archives() : [],
  };
}

const wireProgress = (progress: DumpBuildProgress | null): Dumps['dumps'][number]['progress'] => (progress
  ? {
    ...progress, heartbeatAt: progress.heartbeatAt?.toISOString() ?? null, stepStartedAt: progress.stepStartedAt?.toISOString() ?? null,
    retry: progress.retry ? { ...progress.retry, at: progress.retry.at.toISOString() } : null,
  }
  : null);


// A row from before migration 101 asked for nothing: it was a verify or keep build the old code ran.
const kindOf = (build: DumpBuildRow): BuildKind => (build.request as BuildRequestRecord | null)?.kind ?? 'verify';
/** Whether the worker brought a kept copy forward rather than reading a file of the host's (#1437). */
const broughtForward = (build: DumpBuildRow): boolean => (build.request as BuildRequestRecord | null)?.update === true;
/** Who queued a build (ADR-0195): the worker on a schedule, an admin by their id, or neither recorded. */
const queuedBy = (build: DumpBuildRow): 'schedule' | 'admin' | null => {
  if ((build.request as BuildRequestRecord | null)?.scheduled === true) return 'schedule';
  return build.started_by === null ? null : 'admin';
};

export async function listDumps(): Promise<Dumps> {
  // A build that stopped beating shows as the failure it is, not as running.
  await closeOrphanedBuilds();
  const builds = await recentBuilds();
  const newest = await newestDumps();
  // One dump at a time: each asks the database a few things, and asked all at
  // once they took a connection each, enough to exhaust the pool under the API
  // contract lane's concurrent requests.
  const keeps: Array<Awaited<ReturnType<typeof keepsOf>>> = [];
  const progress: Array<Awaited<ReturnType<typeof buildProgress>>> = [];
  for (const dump of DUMPS) {
    keeps.push(await keepsOf(dump.key, newest.get(dump.key) ?? NOT_ASKED));
    progress.push(await buildProgress(dump.key));
  }
  const dir = process.env.DUMPS_DIR?.trim();
  const copies = await Promise.all(DUMPS.map(dump => (dir ? newestLocalCopy(dir, dump.isFileName, dump.datedBy) : null)));
  const samples = await Promise.all(DUMPS.map(dump => (dir && keeperOf(dump.key)?.samples ? newestSample(dir, dump.isFileName) : null)));
  return {
    localCopy: Boolean(process.env.DUMPS_DIR?.trim()),
    dumps: DUMPS.map((dump, index) => ({
      key: dump.key,
      source: dump.source,
      title: dump.title,
      datedBy: dump.datedBy,
      about: dump.about,
      how: dump.how,
      inputOf: dump.inputOf ?? null,
      progress: wireProgress(progress[index]),
      builds: builds.filter(build => build.dump === dump.key && build.status !== 'queued').map(build => ({
        id: build.id,
        kind: kindOf(build),
        fileName: build.file_name,
        dumpDate: build.dump_date === null ? null : isoDay(build.dump_date),
        mode: build.mode,
        bytes: Number(build.bytes),
        lines: Number(build.lines),
        checksumKind: build.checksum_kind,
        // A keeping build that brought a kept copy forward read no file of the host's, and one may have had nothing of its file to read.
        verified: build.status === 'success' && (kindOf(build) === 'verify' || kindOf(build) === 'keep') && !broughtForward(build) && Number(build.bytes) > 0,
        broughtForward: broughtForward(build),
        queuedBy: queuedBy(build),
        status: build.status as Exclude<typeof build.status, 'queued'>,
        error: build.error,
        outcome: build.outcome,
        startedAt: build.started_at.toISOString(),
        finishedAt: build.finished_at?.toISOString() ?? null,
      })),
      keeps: keeps[index],
      localCopy: copies[index],
      sample: samples[index],
    })),
  };
}

export async function startDumpBuild(
  { params: { dump }, body: { from, windowEnd }, caller }: { params: DumpParams; body: DumpBuildBody; caller: Express.User },
): Promise<DumpBuildStarted> {
  try {
    // A verify build takes no year's end; passed on, the queue refuses it rather than this ignoring it.
    return { started: true, progress: wireProgress(await startBuild(dump, { startedBy: caller.id, from, windowEnd }))! };
  } catch (error) {
    throw createError(error instanceof Error ? error.message : 'The build could not start', 409);
  }
}

/** Keep what is built from the dump's newest file or the local copy's, or, for readership, the year ending on the month named (#2230). */
export async function startDumpKeep(
  { params: { dump }, body: { from, windowEnd }, caller }: { params: DumpParams; body: DumpBuildBody; caller: Express.User },
): Promise<DumpBuildStarted> {
  try {
    return { started: true, progress: wireProgress(await startBuild(dump, { startedBy: caller.id, kind: 'keep', from, windowEnd }))! };
  } catch (error) {
    throw createError(error instanceof Error ? error.message : 'The build could not start', 409);
  }
}

export async function startDumpRederive(
  { params: { dump }, caller }: { params: DumpParams; caller: Express.User },
): Promise<DumpBuildStarted> {
  try {
    return { started: true, progress: wireProgress(await startBuild(dump, { startedBy: caller.id, kind: 'rederive' }))! };
  } catch (error) {
    throw createError(error instanceof Error ? error.message : 'The build could not start', 409);
  }
}

/** Cut a sample of the dump's local copy (#1527). */
export async function startDumpSample(
  { params: { dump }, caller }: { params: DumpParams; caller: Express.User },
): Promise<DumpBuildStarted> {
  try {
    return { started: true, progress: wireProgress(await startBuild(dump, { startedBy: caller.id, kind: 'sample' }))! };
  } catch (error) {
    throw createError(error instanceof Error ? error.message : 'The build could not start', 409);
  }
}

/** Try the dump's build on its sample, keeping nothing (#1527). */
export async function startDumpTrial(
  { params: { dump }, caller }: { params: DumpParams; caller: Express.User },
): Promise<DumpBuildStarted> {
  try {
    return { started: true, progress: wireProgress(await startBuild(dump, { startedBy: caller.id, kind: 'trial' }))! };
  } catch (error) {
    throw createError(error instanceof Error ? error.message : 'The build could not start', 409);
  }
}

/** Set how often the dump worker brings the copy built from the dump forward by itself (ADR-0195). */
export async function setDumpSchedule(
  { params: { dump }, body: { everyDays }, caller }: { params: DumpParams; body: z.infer<typeof dumpScheduleBodySchema>; caller: Express.User },
): Promise<DumpSchedule> {
  const schedule = keeperOf(dump)?.schedule;
  if (!schedule) throw createError(`Nothing is built from ${dump}, so it has no schedule`, 409);
  if (schedule.defaultEveryDays === null && everyDays !== null) throw createError(`Only an admin starts a build of ${dump}, so it takes no schedule`, 409);
  return { ...await schedule.set(everyDays, caller.id), defaultEveryDays: schedule.defaultEveryDays };
}

export async function cancelDumpBuild({ params: { dump } }: { params: DumpParams }): Promise<DumpBuildCancelled> {
  return { cancelled: await cancelBuild(dump) };
}
