/**
 * What the admin panel's dump page reads and starts (ADR-0101, #1433): each
 * public dump the catalogue reads, its build in flight, and its recent builds
 * from the ledger.
 */

import { z } from 'zod/v4';
import { OperationProgressAnswer } from './operation.js';
import { CHECK_VALUES } from '../../db/schema.generated.js';
import { DUMP_KEYS } from '../../services/dumps/catalog.js';
import { REDERIVES } from '../../services/dumps/keepers.js';

/** A timestamp as the wire carries it: the handler converts the driver's `Date`. */
const timestamp = z.iso.datetime({ offset: true });


const BuildKind = z.enum(['verify', 'keep', 'rederive', 'sample', 'trial']).describe(
  'A verify build reads and counts; a keeping build runs the dump\'s builder and swaps in what it builds; a re-derive derives again from what the kept build holds, reading no file: the subset\'s tables (#1526), or the layer\'s outlines (#3293); a sample build cuts the first part of the local copy, and a trial runs the builder on that sample and keeps nothing (#1527).',
);

export const DumpBuildProgress = z.strictObject({
  dump: z.enum(DUMP_KEYS),
  kind: BuildKind,
  status: z.enum(['queued', 'resolving', 'reading', 'deriving'])
    .describe('Queued for the dump worker, finding its file, reading it (ADR-0106), or deriving again from what the kept build holds, which reads no file (#1526, #3293).'),
  message: z.string(),
  file: z.strictObject({
    fileName: z.string(),
    date: z.string(),
    expectedBytes: z.number().int().nullable(),
  }).nullable(),
  downloaded: z.number().int(),
  read: z.number().int(),
  lines: z.number().int(),
  buildId: z.number().int(),
  heartbeatAt: timestamp.nullable().describe('When the build last said it is alive, every few seconds; null while it waits for the worker.'),
  etaSeconds: z.number().int().nullable()
    .describe('Seconds the step has left at its pace so far, for a step that reads a file (a pass over the dump, the labelling\'s terms spool); null in its first minute and in a step that reads none.'),
  total: z.number().int().nullable()
    .describe('What read is measured against: the dump\'s file in a pass, the terms spool while labelling, the sample\'s size while cutting one; null in a step with no measure (#1519).'),
  stepStartedAt: timestamp.nullable().describe('When the step running now started, so a step with no measure of its own reads as alive; null while queued (#1519).'),
  retry: z.strictObject({
    at: timestamp.describe('When the next attempt starts.'),
    attempt: z.number().int().describe('The attempt that starts then, counted from 1 for the first.'),
    of: z.number().int().describe('How many attempts the build makes in all.'),
    reason: z.string().describe('What cut the last attempt, in words: the host, and how much of which file was read.'),
  }).nullable().describe('A build the network cut, waiting out a pause before it tries again from what its local copies hold (#2419); null while it runs or is queued.'),
  operation: OperationProgressAnswer.describe('The build in the shape every long operation reports (#1356): its step by ordinal and message, with no step count, measured as `read` is against `total`.'),
}).describe('A dump build queued or running, read from its ledger row whatever process runs it.');
export type DumpBuildProgress = z.infer<typeof DumpBuildProgress>;

export const DumpSchedule = z.strictObject({
  everyDays: z.number().int().nullable().describe('The interval in days, 1 to 30, or null where the schedule is off and updates are started by hand.'),
  chosen: z.boolean().describe('Whether an admin chose the interval; otherwise it is the default.'),
  defaultEveryDays: z.number().int().nullable().describe('The interval in force where no admin chose one, or null for a copy only an admin updates, which takes no interval.'),
}).describe('How often the dump worker queues an update of what is kept by itself (ADR-0134 decision 6). A self-queued update waits 30 minutes as a queued build before the worker takes it.');
export type DumpSchedule = z.infer<typeof DumpSchedule>;

export const DumpBuild = z.strictObject({
  id: z.number().int(),
  kind: BuildKind,
  fileName: z.string().nullable().describe('Null for a build that ended before it found its file.'),
  dumpDate: z.string().nullable(),
  mode: z.enum(CHECK_VALUES.dump_builds.mode),
  bytes: z.number().int(),
  lines: z.number().int(),
  checksumKind: z.enum(CHECK_VALUES.dump_builds.checksum_kind).nullable(),
  verified: z.boolean().describe('The published checksum matched, or, where none is published, the size and the end of stream did; never for a re-derive, which reads no file, nor for a sample or a trial, which read no file of the host\'s, nor for a keeping build that brought a kept copy forward (`broughtForward`), nor for one that read nothing of its file, what it keeps being recent enough or read already.'),
  broughtForward: z.boolean().describe('Whether this keeping build brought a kept copy forward from its own source rather than reading a file of the host\'s: the OpenStreetMap layer\'s current planet, by the daily diffs (#1437).'),
  queuedBy: z.enum(['schedule', 'admin']).nullable()
    .describe('Who queued the build: the dump worker on the copy\'s schedule (ADR-0195), or an admin; null for a build from before either was recorded.'),
  status: z.enum(CHECK_VALUES.dump_builds.status).exclude(['queued']),
  error: z.string().nullable(),
  outcome: z.string().nullable().describe('What a build that ended well did, in words: what it kept, how long each step took, an older copy removed (#1527); null otherwise.'),
  startedAt: timestamp,
  finishedAt: timestamp.nullable(),
}).describe('One build of a dump, from the ledger.');

export const Dumps = z.strictObject({
  dumps: z.array(z.strictObject({
    key: z.enum(DUMP_KEYS),
    source: z.string().describe('Who publishes the dump: Wikidata, English Wikipedia, Wikimedia pageviews.'),
    title: z.string(),
    datedBy: z.enum(['day', 'month']).describe("Whether a file's date is the day of its dump or the month its counts cover."),
    about: z.string().describe('What the dump holds, in a plain sentence or two.'),
    how: z.string().describe('How a file of the dump is read and verified, which the panel shows behind an info mark.'),
    inputOf: z.enum(DUMP_KEYS).nullable()
      .describe('The copy whose build reads this dump as one of its inputs, under whose card it is named, where it keeps nothing of its own (#2415); null otherwise.'),
    progress: DumpBuildProgress.nullable(),
    builds: z.array(DumpBuild),
    keeps: z.strictObject({
      title: z.string().describe('The copy, as its card names it.'),
      feeds: z.string().describe('What reads the copy, in one plain sentence (#2415).'),
      built: z.strictObject({ dumpDate: z.string(), swappedAt: timestamp }).nullable()
        .describe('The build now in place: its dump date and when it was swapped in.'),
      needs: z.enum(['nothing', 'recompute', 'newer-dump', 'rebuild'])
        .describe('What the copy needs (#1583): nothing; a re-derive, the code now making its derived tables differently; a build from the newer dump the host lists; or a build from the dump, none being in place, a part of it missing, or the code now keeping or writing it differently.'),
      newestDumpDate: z.string().nullable()
        .describe('The newest complete dump the host lists, YYYY-MM-DD, as the dump worker last learnt it (asked at most once a day); null while not known.'),
      newestChecked: z.enum(['not-yet', 'answered', 'unreachable'])
        .describe('Whether the dump worker has asked the host for its newest dump, and whether it answered the last time.'),
      newestCheckedAt: timestamp.nullable()
        .describe('When the dump worker last asked the host for its newest dump, answered or not (#2716); null while it never has.'),
      writingDumpDate: z.string().nullable()
        .describe('The date, YYYY-MM-DD, of a run newer than the newest complete dump that the host is still writing (#2716), as the dump worker last learnt it; null where none is known.'),
      rederives: z.enum(REDERIVES).nullable().describe('What a re-derive makes again from what is kept, without the dump, which decides whether it is offered and in which words: the Wikidata subset\'s derived tables (`subset`, #1526), or the outlines read from the OpenStreetMap layer in place (`outlines`, #3293); null where nothing can be derived again.'),
      samples: z.boolean().describe('Whether a sample of the local copy can be cut and the build tried on it, which decides whether "Cut a sample" and "Try the build" are offered.'),
      fromCopy: z.boolean().describe('Whether a keeping build may start from the local copy rather than the newest file, which decides whether "Build <date> copy" is offered.'),
      schedule: DumpSchedule.describe('How often the dump worker brings the copy forward by itself (ADR-0195).'),
      currentTo: z.boolean().describe('Whether what is kept is brought forward past its dump (the OpenStreetMap layer, by the planet\'s daily diffs), so `built.dumpDate` is the day it is current to rather than the date of a dump.'),
      followsInputs: z.boolean().describe('Whether the copy is built with another copy as input and is counted again once that copy moves (readership, folded with the edition redirects; `followsInputs`, ADR-0195): its `rebuild` is then the input\'s move, not an update of the app.'),
      inputsMoved: z.boolean().describe('For a copy that follows another: its `rebuild` is that input\'s move, every part being held and read as it stands meanwhile; false where a part is missing, or the copy needs nothing.'),
      partMissing: z.boolean().describe('For a copy kept part by part (readership by month, the articles about houses by Wikipedia edition): its `rebuild` is for a copy the runs cannot read: a part was never kept, as after a build that was stopped, or the whole year of readership was counted before there were any redirects (ADR-0334).'),
      archives: z.array(z.string()).describe('The earlier years kept beside the current one, each by the month it ends on (YYYY-MM), oldest first (readership, #2230): asked for with `windowEnd` on a keeping build, kept through the cleanup, read by no run. Empty for every other keeper.'),
    }).nullable().describe('What a keeping build of this dump makes (the local Wikidata subset, readership), or null where nothing is built from it yet.'),
    localCopy: z.strictObject({
      fileName: z.string(),
      date: z.string().describe('The date in the file name as an ISO day (YYYY-MM-DD): the dump\'s day, or the first of the month its counts cover.'),
      bytes: z.number().int(),
    }).nullable().describe('The newest local copy of the dump in DUMPS_DIR, which a build can read instead of the newest file the host lists (#1456); null without one.'),
    sample: z.strictObject({
      fileName: z.string(),
      of: z.string().describe('The local copy it was cut from.'),
      date: z.string().describe('The dump date of that copy, YYYY-MM-DD.'),
      bytes: z.number().int(),
    }).nullable().describe('The newest sample of the dump in DUMPS_DIR, which a trial builds from and throws away (#1527); null without one.'),
  })),
  localCopy: z.boolean().describe('Whether builds keep a local copy (DUMPS_DIR) or read each file as a stream from its host.'),
}).describe('The public dumps the catalogue reads, with their builds (ADR-0101).');
export type Dumps = z.infer<typeof Dumps>;

export const DumpBuildStarted = z.strictObject({
  started: z.literal(true),
  progress: DumpBuildProgress,
}).describe('A dump build started in the background, followed through the dump list.');
export type DumpBuildStarted = z.infer<typeof DumpBuildStarted>;

export const DumpBuildCancelled = z.strictObject({
  cancelled: z.boolean(),
}).describe('Whether a running build of the dump was asked to stop.');
export type DumpBuildCancelled = z.infer<typeof DumpBuildCancelled>;
