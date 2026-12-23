import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Running one queued build in the dump worker (ADR-0106): its outcome closes
 * its row, what it did on the way stays in the message, an admin's cancel
 * reaches it through its heartbeat, and a stopping worker says to start it
 * again. The ledger, the catalog and the read are mocked.
 */

const ledger = vi.hoisted(() => ({
  beat: vi.fn(async (_id: number, _progress: { etaSeconds: number | null }) => ({ cancelRequested: false })),
  closeBuild: vi.fn(async () => undefined),
  recordFile: vi.fn(async () => undefined),
  recordUpdate: vi.fn(async () => undefined),
  BEAT_EVERY_MS: 5_000,
}));
vi.mock('./ledger.js', () => ledger);
const FILE = {
  key: 'enwiki-page-props', fileName: 'enwiki-20261012-page_props.sql.gz', url: 'https://dumps.wikimedia.org/x',
  date: '2026-10-12', checksum: { kind: 'sha1', value: 'a'.repeat(40) }, expectedBytes: 1, compression: 'gzip',
};
vi.mock('./catalog.js', () => ({
  dumpNamed: (key: string) => ({
    key, datedBy: key === 'pageviews-user' ? 'month' : 'day', resolve: async () => FILE, ...(key === 'osm-planet' ? { retriesACut: false } : {}),
    ...(key === 'gadm' ? { checksumRecorded: true } : {}),
  }),
}));
const recorded = vi.hoisted(() => ({ withRecordedChecksum: vi.fn(async (file: unknown) => file) }));
vi.mock('./recordedChecksums.js', () => recorded);
const keepers = vi.hoisted(() => ({
  rederive: vi.fn(async (_options: { buildId: number; signal: AbortSignal; onNote?: (note: string) => void; onPhase: (m: string) => void }): Promise<string | void> => undefined),
  build: vi.fn(),
  update: vi.fn(),
  canUpdate: vi.fn(async () => true),
  latest: vi.fn(async () => ({ dumpDate: '2026-10-05', swappedAt: new Date(), needs: 'nothing' })),
  schedule: { read: vi.fn(async (): Promise<{ everyDays: number | null; chosen: boolean }> => ({ everyDays: 7, chosen: false })) },
}));
vi.mock('./keepers.js', () => ({
  keeperOf: (key: string) => {
    if (key === 'wikidata-entities') return { rederive: { makes: 'subset', run: keepers.rederive }, build: keepers.build, latest: keepers.latest, schedule: keepers.schedule };
    if (key === 'osm-planet') {
      return { build: keepers.build, update: keepers.update, canUpdate: keepers.canUpdate, rederive: { makes: 'outlines', run: keepers.rederive }, schedule: keepers.schedule };
    }
    if (key === 'pageviews-user') return { build: keepers.build, latest: keepers.latest, keepsAsItGoes: true };
    return null;
  },
}));
const SAMPLE = { fileName: 'sample-4gb-wikidata-20261005-all.json.gz', of: 'wikidata-20261005-all.json.gz', date: '2026-10-05', bytes: 400 };
const SAMPLE_FILE = { key: 'wikidata-entities', fileName: SAMPLE.fileName, url: '', date: SAMPLE.date, checksum: null, expectedBytes: 400, compression: 'gzip' };
const samples = vi.hoisted(() => ({ cutSample: vi.fn(), sampleIn: vi.fn() }));
vi.mock('./samples.js', () => ({
  cutSample: samples.cutSample, sampleIn: samples.sampleIn, sampleFile: () => SAMPLE_FILE, SAMPLE_JSON_BYTES: 4 * 1024 ** 3,
}));
const read = vi.hoisted(() => ({ readDump: vi.fn() }));
vi.mock('./read.js', async (original) => ({ ...await original<typeof import('./read.js')>(), readDump: read.readDump, countLines: () => ({}) }));

/** The host's hold (#3285): granted at once unless a case makes the start wait. */
const host = vi.hoisted(() => {
  const hold = { letGo: vi.fn(async () => undefined), retake: vi.fn(async () => undefined), release: vi.fn(async () => undefined) };
  return { hold, start: vi.fn(async (_job: unknown, _options: { signal: AbortSignal; floor: number; onWait: (wait: unknown) => void }) => hold) };
});
const copies = vi.hoisted(() => ({ refuseWhileCopiesStand: vi.fn(async () => undefined) }));
vi.mock('./databaseCopies.js', () => copies);
vi.mock('./heavyJobs.js', async (original) => ({ ...await original<typeof import('./heavyJobs.js')>(), startWhenHostIsFree: host.start }));

const { runBuild, waitForRuns } = await import('./buildRun.js');
const { CutDownload } = await import('./read.js');

const claimed = { id: 9, dump: 'enwiki-page-props', request: { kind: 'verify' as const } };
/** A read that runs until its signal aborts. */
const untilAborted = async (_file: unknown, _consumer: unknown, options: { signal: AbortSignal }) => {
  await new Promise((_resolve, reject) => options.signal.addEventListener('abort', () => reject(options.signal.reason)));
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('DUMPS_DIR', '/dumps');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('a build in the dump worker (ADR-0106)', () => {
  it('closes a verified build as a success, with the file recorded', async () => {
    read.readDump.mockResolvedValue({ bytes: 1, lines: 3, checksumActual: 'a'.repeat(40) });
    await runBuild(claimed, new AbortController().signal);
    // A verify names its steps itself, so its row says when the one running started (#1519).
    expect(ledger.beat).toHaveBeenCalledWith(9, expect.objectContaining({ stepStartedAt: expect.any(String) }));
    expect(ledger.recordFile).toHaveBeenCalledWith(9, FILE);
    expect(ledger.closeBuild).toHaveBeenCalledWith(9, expect.objectContaining({ status: 'success', lines: 3 }));
  });

  it('holds a file whose host publishes no checksum to the sha256 its first download recorded (#2075)', async () => {
    const held = { ...FILE, key: 'gadm', checksum: { kind: 'sha256', value: 'b'.repeat(64) } };
    recorded.withRecordedChecksum.mockResolvedValueOnce(held);
    read.readDump.mockResolvedValue({ bytes: 1, lines: 3, checksumActual: 'b'.repeat(64) });
    await runBuild({ id: 9, dump: 'gadm', request: { kind: 'verify' } }, new AbortController().signal);
    expect(recorded.withRecordedChecksum).toHaveBeenCalledWith(FILE);
    expect(ledger.recordFile).toHaveBeenCalledWith(9, held);
    expect(read.readDump).toHaveBeenCalledWith(held, expect.anything(), expect.anything());
    expect(ledger.closeBuild).toHaveBeenCalledWith(9, expect.objectContaining({
      status: 'success', outcome: expect.stringMatching(/sha256 matches the one recorded on its first download/),
    }));
  });

  it('brings a kept copy forward without finding, recording or verifying a file of the host\'s (#1437)', async () => {
    keepers.update.mockResolvedValue({ bytes: 40, lines: 0, checksumActual: null, summary: 'kept 3 OpenStreetMap objects' });
    await runBuild({ id: 9, dump: 'osm-planet', request: { kind: 'keep' } }, new AbortController().signal);
    expect(keepers.update).toHaveBeenCalledWith(expect.objectContaining({ buildId: 9 }));
    expect(keepers.build).not.toHaveBeenCalled();
    expect(ledger.recordFile).not.toHaveBeenCalled();
    expect(ledger.recordUpdate).toHaveBeenCalledWith(9);
    expect(ledger.closeBuild).toHaveBeenCalledWith(9, expect.objectContaining({
      status: 'success', checksumActual: null, outcome: expect.stringMatching(/^brought forward and swapped in; kept 3 OpenStreetMap objects/),
    }));
  });

  it('downloads nothing for a scheduled update when what is kept can no longer be brought forward (#1437)', async () => {
    keepers.canUpdate.mockResolvedValueOnce(false);
    await runBuild({ id: 9, dump: 'osm-planet', request: { kind: 'keep', scheduled: true, notBefore: '2026-10-30T09:30:00.000Z' } }, new AbortController().signal);
    expect(keepers.update).not.toHaveBeenCalled();
    expect(keepers.build).not.toHaveBeenCalled();
    expect(ledger.recordFile).not.toHaveBeenCalled();
    expect(ledger.closeBuild).toHaveBeenCalledWith(9, expect.objectContaining({
      status: 'failed', error: expect.stringMatching(/a scheduled update downloads nothing/),
    }));
  });

  it('builds a keep from the local copy from what is kept as it stands, finding no file of the host\'s (#2129)', async () => {
    keepers.update.mockResolvedValue({ bytes: 0, lines: 0, checksumActual: null, summary: 'kept 3 OpenStreetMap objects' });
    await runBuild({ id: 9, dump: 'osm-planet', request: { kind: 'keep', asKept: true } }, new AbortController().signal);
    expect(keepers.update).toHaveBeenCalledWith(expect.objectContaining({ buildId: 9, asKept: true }));
    expect(ledger.recordFile).not.toHaveBeenCalled();
    expect(ledger.closeBuild).toHaveBeenCalledWith(9, expect.objectContaining({
      status: 'success', outcome: expect.stringMatching(/^built from what is kept, brought forward by nothing, and swapped in; kept 3/),
    }));
  });

  it('downloads nothing for a keep from the local copy when no current planet is kept any more (#2129)', async () => {
    keepers.canUpdate.mockResolvedValueOnce(false);
    await runBuild({ id: 9, dump: 'osm-planet', request: { kind: 'keep', asKept: true } }, new AbortController().signal);
    expect(keepers.update).not.toHaveBeenCalled();
    expect(keepers.build).not.toHaveBeenCalled();
    expect(ledger.recordFile).not.toHaveBeenCalled();
    expect(ledger.closeBuild).toHaveBeenCalledWith(9, expect.objectContaining({
      status: 'failed', error: expect.stringMatching(/a keep from the local copy downloads nothing/),
    }));
  });

  it.each([
    ['a copy\'s keep, which would read the host\'s newest', 'wikidata-entities'],
    ['the layer\'s update, which would download the daily diffs', 'osm-planet'],
  ])('does not run %s, queued on a schedule turned off since (#2129)', async (_, dump) => {
    keepers.schedule.read.mockResolvedValueOnce({ everyDays: null, chosen: true });
    await runBuild({ id: 9, dump, request: { kind: 'keep', scheduled: true, notBefore: '2026-12-14T09:30:00.000Z' } }, new AbortController().signal);
    expect(keepers.update).not.toHaveBeenCalled();
    expect(keepers.build).not.toHaveBeenCalled();
    expect(ledger.recordFile).not.toHaveBeenCalled();
    expect(ledger.closeBuild).toHaveBeenCalledWith(9, expect.objectContaining({
      status: 'failed', error: expect.stringMatching(/schedule was turned off after the build was queued, so it does not run/),
    }));
  });

  it('never brings a copy back on a scheduled build, though the same date may be rebuilt (#2415)', async () => {
    // The host's newest status file could not be read, so the resolver answered with an older complete dump.
    keepers.latest.mockResolvedValueOnce({ dumpDate: '2026-10-26', swappedAt: new Date(), needs: 'nothing' });
    await runBuild({ id: 9, dump: 'wikidata-entities', request: { kind: 'keep', scheduled: true, notBefore: '2026-11-10T09:30:00.000Z' } }, new AbortController().signal);
    expect(keepers.build).not.toHaveBeenCalled();
    expect(ledger.recordFile).not.toHaveBeenCalled();
    expect(ledger.closeBuild).toHaveBeenCalledWith(9, expect.objectContaining({
      status: 'failed', error: expect.stringMatching(/^The host answered with the dump of 12 Oct 2026, older than the copy in place, built from the dump of 26 Oct 2026\. .*Update asks the host again now/),
    }));

    // A follower's refold of the dump it was built from is the same date, and goes ahead.
    vi.clearAllMocks();
    keepers.latest.mockResolvedValueOnce({ dumpDate: '2026-10-12', swappedAt: new Date(), needs: 'rebuild' });
    keepers.build.mockResolvedValueOnce({ bytes: 1, lines: 3, checksumActual: null });
    await runBuild({ id: 9, dump: 'wikidata-entities', request: { kind: 'keep', scheduled: true, notBefore: '2026-11-10T09:30:00.000Z' } }, new AbortController().signal);
    expect(keepers.build).toHaveBeenCalledTimes(1);
  });

  it('builds from the local copy named, not from what is kept, when the admin asks for that copy (#1437)', async () => {
    keepers.build.mockResolvedValue({ bytes: 1, lines: 0, checksumActual: 'c'.repeat(32), summary: 'kept 3 OpenStreetMap objects' });
    await runBuild({ id: 9, dump: 'osm-planet', request: { kind: 'keep', only: 'planet-261012.osm.pbf' } }, new AbortController().signal);
    expect(keepers.update).not.toHaveBeenCalled();
    expect(ledger.recordUpdate).not.toHaveBeenCalled();
    expect(keepers.build).toHaveBeenCalled();
    expect(ledger.recordFile).toHaveBeenCalled();
  });

  it('hands the builder the month the year ends on, with that month\'s file found by name (#2230)', async () => {
    keepers.build.mockResolvedValue({ bytes: 1, lines: 0, checksumActual: null, summary: 'kept the year ending 2025-09 beside the current one' });
    await runBuild({ id: 9, dump: 'osm-planet', request: { kind: 'keep', only: 'pageviews-202509-user.bz2', windowEnd: '2025-09' } }, new AbortController().signal);
    expect(keepers.update).not.toHaveBeenCalled();
    expect(keepers.build).toHaveBeenCalledWith(FILE, expect.objectContaining({ buildId: 9, windowEnd: '2025-09' }));
    expect(ledger.closeBuild).toHaveBeenCalledWith(9, expect.objectContaining({ status: 'success', outcome: expect.stringMatching(/year ending 2025-09/) }));
  });

  it('claims no file verified where the build read nothing of its own', async () => {
    keepers.build.mockResolvedValue({ bytes: 0, lines: 0, checksumActual: null, ownUnread: true, summary: 'nothing to read' });
    await runBuild({ id: 9, dump: 'osm-planet', request: { kind: 'keep', only: 'pageviews-202509-user.bz2', windowEnd: '2025-09' } }, new AbortController().signal);
    expect(ledger.closeBuild).toHaveBeenCalledWith(9, expect.objectContaining({ status: 'success', outcome: expect.stringMatching(/^nothing to read/) }));
    expect(ledger.closeBuild).not.toHaveBeenCalledWith(9, expect.objectContaining({ outcome: expect.stringMatching(/verified|swapped in/) }));
  });

  it('derives again without finding or reading a file, and closes as a success (#1526)', async () => {
    await runBuild({ id: 9, dump: 'wikidata-entities', request: { kind: 'rederive' } }, new AbortController().signal);
    expect(keepers.rederive).toHaveBeenCalledWith(expect.objectContaining({ buildId: 9 }));
    expect(read.readDump).not.toHaveBeenCalled();
    expect(ledger.recordFile).not.toHaveBeenCalled();
    expect(ledger.beat).toHaveBeenCalledWith(9, expect.objectContaining({ phase: 'deriving' }));
    expect(ledger.closeBuild).toHaveBeenCalledWith(9, {
      status: 'success', bytes: 0, lines: 0, checksumActual: null, error: null, outcome: 'derived again and swapped in',
    });
  });

  it('says how long each step took in the row of a build that ended well (#1527)', async () => {
    vi.useFakeTimers({ now: 0 });
    keepers.rederive.mockImplementation(async ({ onPhase }) => {
      onPhase('Deriving the claims, labels and sitelinks...');
      vi.setSystemTime(65_000);
      onPhase('Indexing...');
      vi.setSystemTime(70_000);
    });
    await runBuild({ id: 9, dump: 'wikidata-entities', request: { kind: 'rederive' } }, new AbortController().signal);
    expect(ledger.closeBuild).toHaveBeenCalledWith(9, expect.objectContaining({
      outcome: 'derived again and swapped in; steps: Deriving the claims, labels and sitelinks 1 min 5 s, Indexing 5 s',
    }));
  });

  it('starts each step with its time and nothing measured, and measures what the step reads (#1519)', async () => {
    vi.useFakeTimers({ now: Date.parse('2026-10-15T15:00:00Z') });
    const beats: Array<Record<string, unknown>> = [];
    ledger.beat.mockImplementation(async (_id: number, progress: object) => {
      beats.push({ ...progress });
      return { cancelRequested: false };
    });
    read.readDump.mockResolvedValue({ bytes: 1, lines: 3, checksumActual: 'a'.repeat(40) });
    keepers.build.mockImplementation(async (_file: unknown, options: {
      onPhase: (m: string) => void; onMeasure: (read: number, total: number) => void;
    }) => {
      options.onPhase('Labelling the entities the kept items name...');
      options.onMeasure(2_000, 8_000);
      await vi.advanceTimersByTimeAsync(5_000);
      vi.setSystemTime(Date.parse('2026-10-15T15:10:00Z'));
      options.onPhase('Indexing...');
      options.onPhase('Indexing: 0 of 6 indexes built; building idx_wikidata_claims_subject...');
      await vi.advanceTimersByTimeAsync(5_000);
      return { bytes: 1, lines: 3, checksumActual: 'a'.repeat(40) };
    });
    await runBuild({ id: 9, dump: 'wikidata-entities', request: { kind: 'keep' } }, new AbortController().signal);
    const labelling = beats.find(beat => String(beat.message).startsWith('Labelling'));
    expect(labelling).toMatchObject({ read: 2_000, total: 8_000, stepStartedAt: '2026-10-15T15:00:00.000Z' });
    // Each step started is counted, a message of the same step not (#1356).
    expect(beats.at(-1)!.step).toBe((labelling!.step as number) + 1);
    expect(beats.at(-1)).toMatchObject({
      message: 'Indexing: 0 of 6 indexes built; building idx_wikidata_claims_subject...', read: 0, total: null, stepStartedAt: '2026-10-15T15:10:00.000Z',
    });
  });

  it('records what it read of its file when it fails in a later step, not that step\'s measure (#1519)', async () => {
    keepers.build.mockImplementation(async (_file: unknown, options: {
      onPhase: (m: string) => void; onMeasure: (read: number, total: number) => void; onProgress: (p: object) => void;
    }) => {
      options.onPhase('Pass 2 of 2: writing 9 items...');
      options.onProgress({ downloaded: 0, read: 500, lines: 7 });
      options.onPhase('Labelling the entities the kept items name...');
      options.onMeasure(80, 90);
      options.onPhase('Deriving the claims, labels and sitelinks...');
      throw new Error('the database went away');
    });
    await runBuild({ id: 9, dump: 'wikidata-entities', request: { kind: 'keep' } }, new AbortController().signal);
    expect(ledger.closeBuild).toHaveBeenCalledWith(9, expect.objectContaining({ status: 'failed', bytes: 500, lines: 7 }));
  });

  it('records what was read of its own file where the step is measured over several read at once', async () => {
    keepers.build.mockImplementation(async (_file: unknown, options: {
      onPhase: (m: string) => void; onMeasure: (read: number, total: number) => void; onOwnFile: (read: number, lines: number) => void;
    }) => {
      options.onPhase('Reading the search index of enwiki, 50 of its 50 files...');
      options.onOwnFile(500, 7);
      options.onMeasure(1_900, 90_000);
      throw new Error('the database went away');
    });
    await runBuild({ id: 9, dump: 'wikidata-entities', request: { kind: 'keep' } }, new AbortController().signal);
    expect(ledger.closeBuild).toHaveBeenCalledWith(9, expect.objectContaining({ status: 'failed', bytes: 500, lines: 7 }));
  });

  it('cuts a sample of the local copy named, records it as the file, and says what it cut (#1527)', async () => {
    samples.cutSample.mockResolvedValue({ sample: SAMPLE, lines: 1200, read: 300 * 1024 ** 2 });
    await runBuild({ id: 9, dump: 'wikidata-entities', request: { kind: 'sample', only: SAMPLE.of } }, new AbortController().signal);
    expect(samples.cutSample).toHaveBeenCalledWith('/dumps', SAMPLE.of, expect.objectContaining({ signal: expect.any(AbortSignal) }));
    expect(read.readDump).not.toHaveBeenCalled();
    expect(ledger.recordFile).toHaveBeenCalledWith(9, SAMPLE_FILE);
    expect(ledger.closeBuild).toHaveBeenCalledWith(9, expect.objectContaining({
      status: 'success', lines: 1200, outcome: expect.stringMatching(/^cut sample-4gb-wikidata-20261005-all\.json\.gz \(0\.0 GB, 1,200 lines\) from the first 0\.3 GB/),
    }));
  });

  it('tries the build on the sample, read from disk only, and swaps nothing in (#1527)', async () => {
    samples.sampleIn.mockResolvedValue(SAMPLE);
    keepers.build.mockResolvedValue({ bytes: 400, lines: 1200, checksumActual: null, summary: 'kept 10 of 1,200 items' });
    await runBuild({ id: 9, dump: 'wikidata-entities', request: { kind: 'trial', only: SAMPLE.fileName } }, new AbortController().signal);
    expect(samples.sampleIn).toHaveBeenCalledWith('/dumps', SAMPLE.fileName);
    expect(keepers.build).toHaveBeenCalledWith(SAMPLE_FILE, expect.objectContaining({ trial: true, held: true, buildId: 9 }));
    expect(ledger.closeBuild).toHaveBeenCalledWith(9, expect.objectContaining({
      status: 'success', outcome: `tried the build on ${SAMPLE.fileName}; kept 10 of 1,200 items; nothing was swapped in`,
    }));
  });

  it('refuses a sample or a trial where no local copy is kept (#1527)', async () => {
    vi.stubEnv('DUMPS_DIR', '');
    await runBuild({ id: 9, dump: 'wikidata-entities', request: { kind: 'trial', only: SAMPLE.fileName } }, new AbortController().signal);
    expect(keepers.build).not.toHaveBeenCalled();
    expect(ledger.closeBuild).toHaveBeenCalledWith(9, expect.objectContaining({ status: 'failed', error: expect.stringMatching(/DUMPS_DIR is not set/) }));
  });

  it('fails a kind of build it does not know rather than reading the file as a verify (#1526)', async () => {
    await runBuild({ id: 9, dump: 'wikidata-entities', request: { kind: 'compact' as never } }, new AbortController().signal);
    expect(read.readDump).not.toHaveBeenCalled();
    expect(ledger.recordFile).not.toHaveBeenCalled();
    expect(ledger.closeBuild).toHaveBeenCalledWith(9, expect.objectContaining({ status: 'failed', error: expect.stringMatching(/does not know a compact build/) }));
  });

  it('fails a keep build of a dump it has no builder for, before finding or reading the file (#1670)', async () => {
    await runBuild({ id: 9, dump: 'enwiki-page', request: { kind: 'keep' } }, new AbortController().signal);
    expect(ledger.recordFile).not.toHaveBeenCalled();
    expect(read.readDump).not.toHaveBeenCalled();
    expect(ledger.closeBuild).toHaveBeenCalledWith(9, expect.objectContaining({
      status: 'failed', error: expect.stringMatching(/has no builder for enwiki-page; restart it/),
    }));
  });

  it('says to restart the worker for a re-derive or a trial of a dump it has no builder for (#1670)', async () => {
    for (const kind of ['rederive', 'trial'] as const) {
      vi.clearAllMocks();
      await runBuild({ id: 9, dump: 'enwiki-page', request: { kind, only: SAMPLE.fileName } }, new AbortController().signal);
      expect(ledger.closeBuild).toHaveBeenCalledWith(9, expect.objectContaining({
        status: 'failed', error: expect.stringMatching(/has no builder for enwiki-page; restart it/),
      }));
    }
  });

  it('closes a re-derive that failed with what it noted on the way (#1526)', async () => {
    keepers.rederive.mockImplementation(async ({ onNote }) => {
      onNote?.('the database\'s disk was not checked: DB_DISK_DIR names no path on it');
      throw new Error('There is no subset in place to derive again: build it from the dump first');
    });
    await runBuild({ id: 9, dump: 'wikidata-entities', request: { kind: 'rederive' } }, new AbortController().signal);
    expect(ledger.closeBuild).toHaveBeenCalledWith(9, expect.objectContaining({
      status: 'failed',
      error: 'There is no subset in place to derive again: build it from the dump first; the database\'s disk was not checked: DB_DISK_DIR names no path on it',
    }));
  });

  it('keeps what a failed build did on the way in the failure', async () => {
    read.readDump.mockImplementation(async (_file: unknown, _consumer: unknown, options: { onNote?: (note: string) => void }) => {
      options.onNote?.('removed enwiki-20261005-page_props.sql.gz first');
      throw new Error('the host cut the download');
    });
    await runBuild(claimed, new AbortController().signal);
    expect(ledger.closeBuild).toHaveBeenCalledWith(9, expect.objectContaining({
      status: 'failed', error: 'the host cut the download; removed enwiki-20261005-page_props.sql.gz first',
    }));
  });

  it('stops at the heartbeat after an admin asked it to, and closes as cancelled', async () => {
    vi.useFakeTimers();
    read.readDump.mockImplementation(untilAborted);
    ledger.beat.mockResolvedValueOnce({ cancelRequested: false }).mockResolvedValue({ cancelRequested: true });
    const done = runBuild(claimed, new AbortController().signal);
    await vi.advanceTimersByTimeAsync(5_000);
    await done;
    expect(ledger.closeBuild).toHaveBeenCalledWith(9, expect.objectContaining({ status: 'cancelled', error: 'Cancelled.' }));
  });

  it('says to start the build again when the worker stops under it', async () => {
    read.readDump.mockImplementation(untilAborted);
    const stop = new AbortController();
    const done = runBuild(claimed, stop.signal);
    await vi.waitFor(() => expect(read.readDump).toHaveBeenCalled());
    stop.abort();
    await done;
    expect(ledger.closeBuild).toHaveBeenCalledWith(9, expect.objectContaining({
      status: 'failed', error: 'The dump worker stopped; start the build again.',
    }));
  });

  it('starts the time left again when the download ends and the read begins (#1474)', async () => {
    vi.useFakeTimers({ now: 0 });
    const etas: Array<number | null> = [];
    ledger.beat.mockImplementation(async (_id: number, progress: { etaSeconds: number | null }) => {
      etas.push(progress.etaSeconds);
      return { cancelRequested: false };
    });
    read.readDump.mockImplementation(async (_file: unknown, _consumer: unknown, options: { onProgress: (p: object) => void }) => {
      vi.setSystemTime(0);
      options.onProgress({ downloaded: 0, read: 0, lines: 0 });
      vi.setSystemTime(120_000);
      options.onProgress({ downloaded: 1, read: 0, lines: 0 });
      // The read starts at 0 with the whole file downloaded: a new pass, with no estimate in its first minute.
      vi.setSystemTime(130_000);
      options.onProgress({ downloaded: 1, read: 0.1, lines: 1 });
      await vi.advanceTimersByTimeAsync(5_000);
      return { bytes: 1, lines: 3, checksumActual: 'a'.repeat(40) };
    });
    await runBuild(claimed, new AbortController().signal);
    expect(etas.at(-1)).toBeNull();
  });
});

describe('a build the network cut (#2419)', () => {
  const cut = (held: number) => new CutDownload('closed', { ...FILE, expectedBytes: 3_865_470_566 } as never, held, true,
    new TypeError('terminated'));
  const keep = { id: 9, dump: 'wikidata-entities', request: { kind: 'keep' as const } };

  it('tries again after its pause, says it waits, and ends verified from what is on disk', async () => {
    keepers.build.mockRejectedValueOnce(cut(907_018_240)).mockResolvedValueOnce({ bytes: 1, lines: 3, checksumActual: null });
    // The row's progress is one object the build keeps writing: each beat is read as it was sent.
    const sent: unknown[] = [];
    ledger.beat.mockImplementation(async (_id, progress) => { sent.push(structuredClone(progress)); return { cancelRequested: false }; });
    await runBuild(keep, new AbortController().signal, [0, 0, 0]);
    expect(keepers.build).toHaveBeenCalledTimes(2);
    // The row said it waits for its second attempt, why, and that the copy in place stands: a retry, not a failure.
    expect(sent).toContainEqual(expect.objectContaining({
      retry: expect.objectContaining({ attempt: 2, of: 4, reason: expect.stringMatching(/closed after 865 MB of 3\.6 GB/) }),
      message: expect.stringMatching(/Trying again from what is on disk \(attempt 2 of 4\); the copy in place stands/),
    }));
    expect(ledger.closeBuild).toHaveBeenCalledWith(9, expect.objectContaining({ status: 'success' }));
    ledger.beat.mockImplementation(async () => ({ cancelRequested: false }));
  });

  it('fails after its last attempt, saying what happened, what the next build resumes from and that the copy in place stands', async () => {
    keepers.build.mockRejectedValue(cut(2_362_232_012));
    await runBuild(keep, new AbortController().signal, [0, 0, 0]);
    expect(keepers.build).toHaveBeenCalledTimes(4);
    expect(ledger.closeBuild).toHaveBeenCalledWith(9, expect.objectContaining({
      status: 'failed',
      error: 'The connection to dumps.wikimedia.org was closed after 2.2 GB of 3.6 GB of enwiki-20261012-page_props.sql.gz. '
        + 'It was tried 4 times. The next build resumes from the 2.2 GB of enwiki-20261012-page_props.sql.gz on disk. '
        + 'The copy in place, built from the dump of 5 Oct 2026, is unchanged and still read.',
    }));
    keepers.build.mockReset();
  });

  it('never tries again a file that is not the host\'s', async () => {
    const damaged = Object.assign(new Error('enwiki-20261012-page_props.sql.gz: sha1 1 is not the published 2'), { code: 'Z_DATA_ERROR' });
    keepers.build.mockRejectedValueOnce(damaged);
    await runBuild(keep, new AbortController().signal, [0, 0, 0]);
    expect(keepers.build).toHaveBeenCalledTimes(1);
    expect(ledger.closeBuild).toHaveBeenCalledWith(9, expect.objectContaining({ status: 'failed', error: expect.stringMatching(/^enwiki-20261012.*is not the published 2\. The copy in place/) }));
  });

  it('stops waiting when the worker stops, and says to start the build again', async () => {
    keepers.build.mockRejectedValueOnce(cut(1));
    ledger.beat.mockResolvedValueOnce({ cancelRequested: false });
    const stop = new AbortController();
    const running = runBuild(keep, stop.signal, [60_000]);
    await vi.waitFor(() => expect(ledger.beat).toHaveBeenCalledWith(9, expect.objectContaining({ retry: expect.anything() })));
    stop.abort();
    await running;
    expect(keepers.build).toHaveBeenCalledTimes(1);
    expect(ledger.closeBuild).toHaveBeenCalledWith(9, expect.objectContaining({ status: 'failed', error: expect.stringMatching(/^The dump worker stopped/) }));
  });

  it('ends the wait at once for a stop that came while the row was being written', async () => {
    keepers.build.mockRejectedValueOnce(cut(1));
    const stop = new AbortController();
    ledger.beat.mockImplementationOnce(async () => {
      stop.abort();
      return { cancelRequested: false };
    });
    // A wait of an hour would outlast the spec's timeout; the stop ends it.
    await runBuild(keep, stop.signal, [3_600_000]);
    expect(ledger.closeBuild).toHaveBeenCalledWith(9, expect.objectContaining({ status: 'failed', error: expect.stringMatching(/^The dump worker stopped/) }));
  });

  it("never tries the planet again: a failed update waits for the next one (ADR-0134 decision 1)", async () => {
    keepers.update.mockRejectedValueOnce(cut(1));
    await runBuild({ id: 9, dump: 'osm-planet', request: { kind: 'keep' } }, new AbortController().signal, [0, 0, 0]);
    expect(keepers.update).toHaveBeenCalledTimes(1);
    expect(ledger.closeBuild).toHaveBeenCalledWith(9, expect.objectContaining({ status: 'failed' }));
  });

  it('says of readership, which keeps month by month, that what it kept stays and the rest is unchanged', async () => {
    keepers.build.mockRejectedValueOnce(new Error('pageviews-202606-user.bz2: read 1 bytes of the host\'s 2'));
    keepers.latest.mockResolvedValueOnce({ dumpDate: '2026-09-01', swappedAt: new Date(), needs: 'nothing' });
    await runBuild({ id: 9, dump: 'pageviews-user', request: { kind: 'keep' } }, new AbortController().signal, [0]);
    expect(ledger.closeBuild).toHaveBeenCalledWith(9, expect.objectContaining({
      error: "pageviews-202606-user.bz2: read 1 bytes of the host's 2. "
        + 'What this build kept before it failed stays kept, and the rest of the copy in place, up to Sept 2026, is unchanged and still read.',
    }));
  });

  it('says the next build resumes from what is on disk where a listing, not a file, was cut', async () => {
    const { RequestFailed } = await import('./fetch.js');
    keepers.build.mockRejectedValue(new RequestFailed('https://dumps.wikimedia.org/dewiki/20261101/dumpstatus.json', 'unreachable', new Error('x')));
    await runBuild(keep, new AbortController().signal, [0]);
    expect(ledger.closeBuild).toHaveBeenCalledWith(9, expect.objectContaining({
      error: expect.stringMatching(/^dumps\.wikimedia\.org could not be reached\. It was tried 2 times\. The next build resumes from what is on disk\. /),
    }));
    keepers.build.mockReset();
  });

  it("never tries again a build whose own writes lost the database, though the codes match a host's", async () => {
    keepers.build.mockRejectedValueOnce(Object.assign(new Error('Connection terminated unexpectedly'), { code: 'ECONNRESET' }));
    await runBuild(keep, new AbortController().signal, [0, 0, 0]);
    expect(keepers.build).toHaveBeenCalledTimes(1);
    expect(ledger.closeBuild).toHaveBeenCalledWith(9, expect.objectContaining({
      error: 'Connection terminated unexpectedly. The copy in place, built from the dump of 5 Oct 2026, is unchanged and still read.',
    }));
  });

  it('counts the attempts afresh once a cut came after the build moved on (#2440)', async () => {
    // Readership's February was cut three times and finished; March's first cut followed.
    const month = (fileName: string, held: number) => new CutDownload('closed', { ...FILE, fileName, expectedBytes: 4_800_000_000 } as never, held, true,
      new TypeError('terminated'));
    keepers.build
      .mockRejectedValueOnce(month('pageviews-202602-user.bz2', 356_000_000))
      .mockRejectedValueOnce(month('pageviews-202602-user.bz2', 927_000_000))
      .mockRejectedValueOnce(month('pageviews-202602-user.bz2', 3_700_000_000))
      .mockRejectedValueOnce(month('pageviews-202603-user.bz2', 472_000_000))
      .mockResolvedValueOnce({ bytes: 1, lines: 3, checksumActual: null });
    await runBuild(keep, new AbortController().signal, [0, 0, 0]);
    expect(keepers.build).toHaveBeenCalledTimes(5);
    expect(ledger.closeBuild).toHaveBeenCalledWith(9, expect.objectContaining({ status: 'success' }));
  });

  it('still fails after four cuts with nothing gained between', async () => {
    keepers.build.mockRejectedValue(cut(1_000_000));
    await runBuild(keep, new AbortController().signal, [0, 0, 0]);
    expect(keepers.build).toHaveBeenCalledTimes(4);
    expect(ledger.closeBuild).toHaveBeenCalledWith(9, expect.objectContaining({ status: 'failed' }));
    keepers.build.mockReset();
  });

  it('is not kept trying by cuts that fall now on one, now on another of the files read at once', async () => {
    const of = (fileName: string) => new CutDownload('closed', { ...FILE, fileName, expectedBytes: 700_000_000 } as never, 1_000_000, true, new TypeError('terminated'));
    for (let i = 0; i < 6; i += 1) keepers.build.mockRejectedValueOnce(of('enwiki_content-0')).mockRejectedValueOnce(of('enwiki_content-1'));
    await runBuild(keep, new AbortController().signal, [0, 0, 0]);
    // The second file's first cut starts the count again, and nothing after it does.
    expect(keepers.build).toHaveBeenCalledTimes(5);
    expect(ledger.closeBuild).toHaveBeenCalledWith(9, expect.objectContaining({ status: 'failed' }));
    keepers.build.mockReset();
  });

  it('measures a cut against the most of its file ever held, so a shorter copy does not reset the count', async () => {
    const local = (held: number) => new CutDownload('closed', { ...FILE, expectedBytes: 4_800_000_000 } as never, held, true,
      new TypeError('terminated'));
    keepers.build.mockRejectedValueOnce(local(900)).mockRejectedValueOnce(local(300))
      .mockRejectedValueOnce(local(600)).mockRejectedValueOnce(local(600)).mockResolvedValueOnce({ bytes: 1, lines: 3, checksumActual: null });
    await runBuild(keep, new AbortController().signal, [0, 0, 0]);
    expect(keepers.build).toHaveBeenCalledTimes(4);
    expect(ledger.closeBuild).toHaveBeenCalledWith(9, expect.objectContaining({ status: 'failed' }));
    keepers.build.mockReset();
  });

  it('reads more bytes streamed with no local copy as no progress, so the count is not reset', async () => {
    const streamed = (held: number) => new CutDownload('closed', { ...FILE, expectedBytes: 4_800_000_000 } as never, held, false,
      new TypeError('terminated'));
    keepers.build.mockRejectedValueOnce(streamed(100)).mockRejectedValueOnce(streamed(200))
      .mockRejectedValueOnce(streamed(300)).mockRejectedValueOnce(streamed(400)).mockResolvedValueOnce({ bytes: 1, lines: 3, checksumActual: null });
    await runBuild(keep, new AbortController().signal, [0, 0, 0]);
    expect(keepers.build).toHaveBeenCalledTimes(4);
    expect(ledger.closeBuild).toHaveBeenCalledWith(9, expect.objectContaining({ status: 'failed' }));
    keepers.build.mockReset();
  });
});

describe('a swap waiting for the runs that read the copy (#2415)', () => {
  const progress = () => ({ phase: 'reading', message: 'Reading...', downloaded: 0, read: 0, lines: 0, etaSeconds: 40 }) as never;
  const RUN = { logId: 859, source: 'Squares & streets', dryRun: true };

  it('says which run it waits for, then that it swaps in once the run has ended', async () => {
    const shown = progress() as { message: string; waitsFor?: unknown; etaSeconds: number | null };
    await waitForRuns(shown as never, { runs: [RUN] });
    expect(shown.message).toBe('Waiting to swap in until the run of Squares & streets (a dry run) ends: a run reads the copy as it started');
    expect(shown.waitsFor).toEqual([RUN]);
    expect(shown.etaSeconds).toBeNull();

    await waitForRuns(shown as never, null);
    expect(shown.message).toBe('Swapping the new copy in...');
    expect(shown.waitsFor).toBeNull();
  });

  it('leaves the message of a build that never waited', async () => {
    const shown = progress() as { message: string };
    await waitForRuns(shown as never, null);
    expect(shown.message).toBe('Reading...');
  });
});

describe('a build waits for the host (#3285)', () => {
  const keep = { id: 9, dump: 'osm-planet', request: { kind: 'keep' as const, only: 'planet-261012.osm.pbf' } };

  const readership = { id: 9, dump: 'pageviews-user', request: { kind: 'keep' as const } };

  it("starts only once the host is free, at its kind's floor, and lets the host go at its end", async () => {
    keepers.build.mockResolvedValueOnce({ bytes: 1, lines: 3, checksumActual: null });
    await runBuild(readership, new AbortController().signal);
    expect(host.start).toHaveBeenCalledWith({ kind: 'build', id: 9 }, expect.objectContaining({ floor: 6 * 1024 ** 3 }));
    expect(host.start.mock.invocationCallOrder[0]).toBeLessThan(keepers.build.mock.invocationCallOrder[0]);
    expect(host.hold.release).toHaveBeenCalledTimes(1);

    keepers.build.mockResolvedValueOnce({ bytes: 1, lines: 3, checksumActual: null });
    await runBuild(keep, new AbortController().signal);
    expect(host.start).toHaveBeenLastCalledWith({ kind: 'build', id: 9 }, expect.objectContaining({ floor: 12 * 1024 ** 3 }));
  });

  it('is refused while a copy of the database stands, before it waits for anything; a verify, which swaps nothing in, is not (#3459)', async () => {
    host.start.mockClear();
    copies.refuseWhileCopiesStand.mockRejectedValue(new Error('track_regions_base would keep the blocks'));
    await runBuild(readership, new AbortController().signal);
    await runBuild({ id: 9, dump: 'osm-planet', request: { kind: 'rederive' } }, new AbortController().signal);
    expect(host.start).not.toHaveBeenCalled();
    expect(ledger.closeBuild).toHaveBeenCalledTimes(2);
    expect(ledger.closeBuild).toHaveBeenCalledWith(9, expect.objectContaining({ status: 'failed', error: expect.stringContaining('track_regions_base') }));

    copies.refuseWhileCopiesStand.mockClear();
    await runBuild(claimed, new AbortController().signal);
    expect(copies.refuseWhileCopiesStand).not.toHaveBeenCalled();
    copies.refuseWhileCopiesStand.mockResolvedValue(undefined);
  });

  it('stops where a copy was made while it waited for the host, before it reads anything (#3459)', async () => {
    host.start.mockClear();
    ledger.closeBuild.mockClear();
    keepers.rederive.mockClear();
    copies.refuseWhileCopiesStand.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('track_regions_copy_3365 stands'));
    await runBuild({ id: 9, dump: 'osm-planet', request: { kind: 'rederive' } }, new AbortController().signal);
    expect(host.start).toHaveBeenCalledTimes(1);
    expect(keepers.rederive).not.toHaveBeenCalled();
    expect(ledger.closeBuild).toHaveBeenCalledWith(9, expect.objectContaining({ status: 'failed', error: expect.stringContaining('track_regions_copy_3365') }));
  });

  it("reads the layer's outlines again once the host is free, at a computation's floor, closing with what the read said (#3293)", async () => {
    keepers.rederive.mockImplementationOnce(async ({ onPhase }) => {
      onPhase('Reading the outlines of the World Heritage sites and the squares...');
      return '12 World Heritage sites and squares hold an outline, and 1 outlines changed';
    });
    await runBuild({ id: 9, dump: 'osm-planet', request: { kind: 'rederive' } }, new AbortController().signal);

    expect(host.start).toHaveBeenLastCalledWith({ kind: 'build', id: 9 }, expect.objectContaining({ floor: 4 * 1024 ** 3 }));
    expect(host.start.mock.invocationCallOrder.at(-1)).toBeLessThan(keepers.rederive.mock.invocationCallOrder.at(-1)!);
    expect(keepers.build).not.toHaveBeenCalled();
    expect(keepers.update).not.toHaveBeenCalled();
    expect(read.readDump).not.toHaveBeenCalled();
    expect(ledger.closeBuild).toHaveBeenCalledWith(9, expect.objectContaining({
      status: 'success', outcome: expect.stringMatching(/^12 World Heritage sites and squares hold an outline/),
    }));
    expect(host.hold.release).toHaveBeenCalled();
  });

  it("does not read the outlines while the host waits, and ends as cancelled when an admin cancels the wait (#3293)", async () => {
    host.start.mockImplementationOnce(async (_job, options) => {
      await new Promise((_resolve, reject) => options.signal.addEventListener('abort', () => reject(options.signal.reason)));
      return host.hold;
    });
    ledger.beat.mockResolvedValueOnce({ cancelRequested: true });
    vi.useFakeTimers();
    const running = runBuild({ id: 9, dump: 'osm-planet', request: { kind: 'rederive' } }, new AbortController().signal);
    await vi.advanceTimersByTimeAsync(5_000);
    await running;
    expect(keepers.rederive).not.toHaveBeenCalled();
    expect(ledger.closeBuild).toHaveBeenCalledWith(9, expect.objectContaining({ status: 'cancelled' }));
  });

  it('says on its row what it waits for, and ends as cancelled when an admin cancels the wait', async () => {
    host.start.mockImplementationOnce(async (_job, options) => {
      options.onWait({ runs: [{ logId: 169, source: 'Monuments & memorials', dryRun: false }] });
      await new Promise((_resolve, reject) => options.signal.addEventListener('abort', () => reject(options.signal.reason)));
      return host.hold;
    });
    ledger.beat.mockResolvedValueOnce({ cancelRequested: true });
    vi.useFakeTimers();
    const running = runBuild(readership, new AbortController().signal);
    await vi.advanceTimersByTimeAsync(5_000);
    await running;
    expect(ledger.beat).toHaveBeenCalledWith(9, expect.objectContaining({ message: 'Waiting to start until the run of Monuments & memorials ends' }));
    expect(keepers.build).not.toHaveBeenCalled();
    expect(ledger.closeBuild).toHaveBeenCalledWith(9, expect.objectContaining({ status: 'cancelled' }));
    expect(host.hold.release).not.toHaveBeenCalled();
  });

  it('reads and checksums a verify at once, holding nothing: it loads nothing into the database', async () => {
    read.readDump.mockResolvedValue({ bytes: 1, lines: 3, checksumActual: 'a'.repeat(40) });
    await runBuild(claimed, new AbortController().signal);
    expect(host.start).not.toHaveBeenCalled();
    expect(read.readDump).toHaveBeenCalled();
    expect(ledger.closeBuild).toHaveBeenCalledWith(9, expect.objectContaining({ status: 'success' }));
  });

  it('lets the host go while its swap waits for a run, and takes it again as it swaps', async () => {
    keepers.build.mockImplementationOnce(async (_file: unknown, options: { onWaitForRuns: (wait: unknown) => Promise<void> }) => {
      await options.onWaitForRuns({ runs: [] });
      expect(host.hold.letGo).toHaveBeenCalledTimes(1);
      expect(host.hold.retake).not.toHaveBeenCalled();
      await options.onWaitForRuns(null);
      expect(host.hold.retake).toHaveBeenCalledTimes(1);
      return { bytes: 1, lines: 3, checksumActual: null };
    });
    await runBuild(keep, new AbortController().signal);
    expect(ledger.closeBuild).toHaveBeenCalledWith(9, expect.objectContaining({ status: 'success' }));
  });
});
