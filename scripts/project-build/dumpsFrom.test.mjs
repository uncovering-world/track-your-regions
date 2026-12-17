import { describe, expect, it } from 'vitest';
import { ApiError } from './api.mjs';
import { ctxOf, fakeApi, sequence } from './fakeApi.mjs';
import { afterRun, holdSchedules, keepDump, keepFrom, keptAsAsked } from './runs.mjs';

/** The after-run stage as the build runs it: its schedules held first (`HOLDS` in `build-project.mjs`). */
async function afterRunStage(ctx) {
  await holdSchedules(ctx);
  return afterRun(ctx);
}

/**
 * The dump builds from the copies on disk (`BUILD_DUMPS_FROM=local`, #2129):
 * what each copy is kept from, which taken build counts, a copy kept in place,
 * and the schedules turned off, against the admin API stood in.
 */

/** A dump's entry as the backend lists it, for a build from the copies on disk (#2129). */
const listed = (key, keeps, localCopy = null, progress = null, builds = []) => ({
  key, progress, builds, localCopy,
  keeps: {
    title: key, fromCopy: false, currentTo: false, needs: 'rebuild', built: null, newestChecked: 'answered', newestDumpDate: null,
    schedule: { everyDays: 7, chosen: false, defaultEveryDays: 7 }, ...keeps,
  },
});
const SUBSET_COPY = { fileName: 'wikidata-20261207-all.json.gz', date: '2026-12-07', bytes: 147e9 };
const REDIRECTS_COPY = { fileName: 'enwiki-20261201-redirect.sql.gz', date: '2026-12-01', bytes: 2e8 };

describe('keepFrom (#2129)', () => {
  it('reads the newest file whatever is on disk unless the build reads the copies on disk', () => {
    expect(keepFrom(listed('wikidata-entities', { fromCopy: true }, SUBSET_COPY), 'newest')).toEqual({ from: 'newest' });
  });

  it('keeps the subset from its copy on disk though the host lists a newer dump', () => {
    const subset = listed('wikidata-entities', { fromCopy: true, newestDumpDate: '2026-12-14' }, SUBSET_COPY);
    expect(keepFrom(subset, 'local')).toEqual({ from: 'local' });
  });

  it('keeps the layer from the current planet, and refuses a weekly planet on disk, which the keep would bring forward with every diff since', () => {
    const layer = (copy) => listed('osm-planet', { fromCopy: true, currentTo: true, title: 'OpenStreetMap layer' }, copy);
    expect(keepFrom(layer(null), 'local')).toEqual({ from: 'local' });
    expect(() => keepFrom(layer({ fileName: 'planet-261207.osm.pbf', date: '2026-12-07', bytes: 8e10 }), 'local'))
      .toThrow(/planet-261207\.osm\.pbf is on disk, .* downloading every daily diff since/);
  });

  it('reads the newest file of a dump whose newest the host answered is the copy on disk, which the keep then finds whole', () => {
    const readership = listed('pageviews-user', { newestDumpDate: '2026-11-01' }, { fileName: 'pageviews-202611-user.bz2', date: '2026-11-01', bytes: 6e9 });
    expect(keepFrom(readership, 'local')).toEqual({ from: 'newest' });
  });

  it('keeps the copy in place of a dump the host published anew since the copy on disk, rather than download it', () => {
    const redirects = listed('wikipedia-redirects', {
      title: 'Edition redirects', newestDumpDate: '2026-12-20', needs: 'newer-dump', built: { dumpDate: '2026-12-01', swappedAt: '2026-12-15T00:00:00Z' },
    }, REDIRECTS_COPY);
    expect(keepFrom(redirects, 'local')).toEqual({
      dumpDate: '2026-12-01',
      inPlace: expect.stringMatching(/Edition redirects \(wikipedia-redirects\) was not built, since the host lists the dump of 2026-12-20, newer than the copy on disk, of 2026-12-01, and BUILD_DUMPS_FROM=local downloads nothing: the copy in place, built from 2026-12-01, is kept as current/),
    });
  });

  it.each([
    ['the host lists a newer dump', { newestDumpDate: '2026-12-20' }, REDIRECTS_COPY, /the host lists the dump of 2026-12-20, newer than the copy on disk, of 2026-12-01/],
    ['the host answered with an older dump than the copy on disk', { newestDumpDate: '2026-11-01' }, REDIRECTS_COPY,
      /the host answered with the dump of 2026-11-01, older than the copy on disk, of 2026-12-01, which a keep would download/],
    ['no copy is on disk', { newestDumpDate: '2026-12-01' }, null, /no copy of its dump is on disk/],
    ['the host did not answer', { newestChecked: 'unreachable', newestDumpDate: '2026-12-01' }, REDIRECTS_COPY, /did not answer for its newest dump/],
  ])('stops where %s and no copy is in place for the runs to read, naming the way out', (_, keeps, copy, why) => {
    const redirects = listed('wikipedia-redirects', { title: 'Edition redirects', ...keeps }, copy);
    expect(() => keepFrom(redirects, 'local')).toThrow(why);
    expect(() => keepFrom(redirects, 'local')).toThrow(/no copy is in place for the runs to read\. .*BUILD_DUMPS_FROM=newest/);
  });
});

describe('keptAsAsked', () => {
  const subset = (built, needs, copy = SUBSET_COPY) => ({
    keeps: { needs, built: built && { dumpDate: built }, newestChecked: 'answered', newestDumpDate: '2026-12-14' }, localCopy: copy,
  });

  it('takes a copy built from the copy on disk for a keep from it, though the host lists a newer dump', () => {
    expect(keptAsAsked(subset('2026-12-07', 'newer-dump'), 'local')).toBe(true);
    expect(keptAsAsked(subset('2026-12-07', 'newer-dump'), 'newest')).toBe(false);
  });

  it('refuses a copy built from another dump, one the code needs built again, and one with no copy on disk to compare', () => {
    expect(keptAsAsked(subset('2026-11-30', 'newer-dump'), 'local')).toBe(false);
    expect(keptAsAsked(subset('2026-12-07', 'rebuild'), 'local')).toBe(false);
    expect(keptAsAsked(subset('2026-12-07', 'nothing', null), 'local')).toBe(false);
  });

  it('takes a copy built from the newest dump for a keep from it', () => {
    expect(keptAsAsked(subset('2026-12-14', 'nothing'), 'newest')).toBe(true);
  });
});

describe('keepDump from the copies on disk (#2129)', () => {
  const local = { dumpsFrom: 'local' };

  it('queues the subset from its copy on disk and records it, so a rerun takes it the same way', async () => {
    const api = fakeApi({
      keepDump: () => ({ progress: { buildId: 41 } }),
      dumps: sequence(
        () => ({ dumps: [listed('wikidata-entities', { fromCopy: true, newestDumpDate: '2026-12-14' }, SUBSET_COPY)] }),
        () => ({ dumps: [listed('wikidata-entities', { fromCopy: true }, SUBSET_COPY, null, [{ id: 41, status: 'success', dumpDate: '2026-12-07' }])] }),
      ),
    });
    const ctx = ctxOf(api, local);
    expect(await keepDump(ctx, 'wikidata-entities', '1:wikidata-entities')).toMatchObject({ buildId: 41, status: 'success', dumpDate: '2026-12-07' });
    expect(api.calls.find(([name]) => name === 'keepDump')[2]).toEqual({ from: 'local' });
  });

  it("waits for the dump worker to ask the host for a dump's newest before it judges whether a keep downloads", async () => {
    const copy = { fileName: 'pageviews-202611-user.bz2', date: '2026-11-01', bytes: 6e9 };
    const api = fakeApi({
      keepDump: () => ({ progress: { buildId: 42 } }),
      dumps: sequence(
        () => ({ dumps: [listed('pageviews-user', { newestChecked: 'not-yet' }, copy)] }),
        () => ({ dumps: [listed('pageviews-user', { newestDumpDate: '2026-11-01' }, copy)] }),
        () => ({ dumps: [listed('pageviews-user', {}, copy, null, [{ id: 42, status: 'success', dumpDate: '2026-11-01' }])] }),
      ),
    });
    await keepDump(ctxOf(api, local), 'pageviews-user', 'k');
    expect(api.calls.filter(([name]) => name === 'dumps')).toHaveLength(3);
    expect(api.calls.find(([name]) => name === 'keepDump')[2]).toEqual({ from: 'newest' });
  });

  it('starts no build of a dump the host published anew, records the copy in place, and plans it again on a rerun', async () => {
    const redirects = listed('wikipedia-redirects', {
      title: 'Edition redirects', newestDumpDate: '2026-12-20', built: { dumpDate: '2026-12-01', swappedAt: '2026-12-15T00:00:00Z' },
    }, REDIRECTS_COPY);
    const api = fakeApi({ dumps: () => ({ dumps: [redirects] }) });
    const ctx = ctxOf(api, local);
    expect(await keepDump(ctx, 'wikipedia-redirects', 'k')).toEqual({ dump: 'wikipedia-redirects', status: 'in-place', dumpDate: '2026-12-01' });
    expect(api.calls.some(([name]) => name === 'keepDump')).toBe(false);
    expect(ctx.notes[0]).toMatch(/was not built, since the host lists the dump of 2026-12-20/);
    await keepDump(ctx, 'wikipedia-redirects', 'k');
    expect(api.calls.filter(([name]) => name === 'dumps')).toHaveLength(2);
  });

  it('takes a keep from the copy on disk already under way, which left the copy built from that copy', async () => {
    const api = fakeApi({
      keepDump: () => { throw new ApiError(409, 'already'); },
      dumps: sequence(
        () => ({ dumps: [listed('wikidata-entities', { fromCopy: true }, SUBSET_COPY)] }),
        () => ({ dumps: [listed('wikidata-entities', { fromCopy: true }, SUBSET_COPY, { buildId: 40, kind: 'keep', status: 'reading', message: 'Pass 1 of 2' })] }),
        () => ({ dumps: [listed('wikidata-entities', {
          fromCopy: true, needs: 'newer-dump', newestDumpDate: '2026-12-14', built: { dumpDate: '2026-12-07' },
        }, SUBSET_COPY, null, [{ id: 40, status: 'success', dumpDate: '2026-12-07' }])] }),
      ),
    });
    const ctx = ctxOf(api, local);
    expect(await keepDump(ctx, 'wikidata-entities', 'k')).toMatchObject({ buildId: 40, status: 'success' });
    expect(api.calls.filter(([name]) => name === 'keepDump')).toHaveLength(1);
  });
});

describe('afterRun from the copies on disk (#2129)', () => {
  it('turns off every schedule that would download, then cuts the current planet as it stands', async () => {
    const layer = listed('osm-planet', { title: 'OpenStreetMap layer', fromCopy: true, currentTo: true });
    const schedules = { 'osm-planet': 7, 'wikidata-entities': 30, 'enwiki-page': null };
    const api = fakeApi({
      setSchedule: ({ params, body }) => { schedules[params.dump] = body.everyDays; return {}; },
      keepDump: () => ({ progress: { buildId: 30 } }),
      dumps: () => ({
        dumps: [
          { ...layer, keeps: { ...layer.keeps, schedule: { everyDays: schedules['osm-planet'] } }, builds: [{ id: 30, status: 'success', dumpDate: '2026-12-14' }] },
          listed('wikidata-entities', { title: 'Wikidata copy', fromCopy: true, schedule: { everyDays: schedules['wikidata-entities'] } }),
          listed('enwiki-page', { title: "English Wikipedia's structure", schedule: { everyDays: schedules['enwiki-page'] } }),
          { key: 'enwiki-page-props', progress: null, builds: [], keeps: null, localCopy: null },
        ],
      }),
      sources: () => [],
    });
    // From the newest, the schedules stay as they are and the layer is brought forward.
    await afterRunStage(ctxOf(api));
    expect(api.calls.some(([name]) => name === 'setSchedule')).toBe(false);
    expect(api.calls.find(([name]) => name === 'keepDump')[2]).toEqual({ from: 'newest' });
    api.calls.length = 0;
    const ctx = ctxOf(api, { dumpsFrom: 'local' });
    expect(await afterRunStage(ctx)).toMatch(/cut again \(build 30, 2026-12-14\)/);
    expect(schedules).toEqual({ 'osm-planet': null, 'wikidata-entities': null, 'enwiki-page': null });
    expect(api.calls.filter(([name]) => name === 'setSchedule')).toHaveLength(2);
    expect(ctx.notes[0]).toMatch(/schedules turned off, .*: OpenStreetMap layer, Wikidata copy; the run gives them back when it ends/);
    // The interval each had is held for the end of the build; a schedule already off is held by no one.
    expect(ctx.held).toEqual({
      'osm-planet': { everyDays: 7, title: 'OpenStreetMap layer' },
      'wikidata-entities': { everyDays: 30, title: 'Wikidata copy' },
    });
    expect(api.calls.find(([name]) => name === 'keepDump')[2]).toEqual({ from: 'local' });
    // Asked again, every schedule is off already, and nothing is set twice.
    await afterRunStage(ctxOf(api, { dumpsFrom: 'local' }));
    expect(api.calls.filter(([name]) => name === 'setSchedule')).toHaveLength(2);
  });

  it('turns the schedule off, then cancels a keep it queued before the stage, waits for it to stop, and leaves a build already running', async () => {
    const queued = { buildId: 51, kind: 'keep', status: 'queued', message: 'Queued by the schedule' };
    const running = { buildId: 52, kind: 'keep', status: 'reading', message: 'Reading' };
    const cancelled = [];
    const off = new Set();
    // The worker claimed it a moment before the cancel, and stops it at its next step.
    let stopping = 1;
    const enwiki = () => {
      if (!cancelled.includes('enwiki-page')) return queued;
      return stopping-- > 0 ? { ...queued, status: 'reading', message: 'Stopping' } : null;
    };
    const layer = listed('osm-planet', { title: 'OpenStreetMap layer', fromCopy: true, currentTo: true, schedule: { everyDays: null } });
    const api = fakeApi({
      cancelDump: ({ params }) => { cancelled.push(params.dump); return { cancelled: true }; },
      setSchedule: ({ params }) => { off.add(params.dump); return { everyDays: null }; },
      keepDump: () => ({ progress: { buildId: 30 } }),
      dumps: () => ({
        dumps: [
          { ...layer, builds: [{ id: 30, status: 'success', dumpDate: '2026-12-14' }] },
          listed('enwiki-page', { title: 'English Wikipedia structure', schedule: { everyDays: off.has('enwiki-page') ? null : 7 } }, null, enwiki()),
          listed('wikivoyage-usage', { schedule: { everyDays: null } }, null, running),
        ],
      }),
      sources: () => [],
    });
    await afterRunStage(ctxOf(api));
    expect(cancelled).toEqual([]);
    const ctx = ctxOf(api, { dumpsFrom: 'local' });
    const logged = [];
    ctx.log = (line) => logged.push(line);
    await afterRunStage(ctx);
    expect(cancelled).toEqual(['enwiki-page']);
    expect(ctx.notes[0]).toMatch(/build 51 of enwiki-page, queued before the stage, was cancelled/);
    expect(logged).toContainEqual(expect.stringMatching(/enwiki-page's build under way: keep reading: Stopping/));
    // Off first: while the cancelled build stops, the schedule could otherwise queue the next one.
    const at = (name) => api.calls.findIndex(([called, params]) => called === name && params?.dump === 'enwiki-page');
    expect(at('setSchedule')).toBeGreaterThan(-1);
    expect(at('setSchedule')).toBeLessThan(at('cancelDump'));
  });

  it("stops a keep the schedule queued that is under way before a resumed run's stage reads, and leaves one an admin queued (#3097)", async () => {
    const cancelled = [];
    let stopping = 1;
    const subset = () => {
      const progress = { buildId: 61, kind: 'keep', status: 'reading', message: 'Reading' };
      if (!cancelled.includes('wikidata-entities')) return progress;
      return stopping-- > 0 ? { ...progress, message: 'Stopping' } : null;
    };
    const api = fakeApi({
      cancelDump: ({ params }) => { cancelled.push(params.dump); return { cancelled: true }; },
      setSchedule: () => ({}),
      dumps: () => ({
        dumps: [
          listed('wikidata-entities', { title: 'Wikidata copy', schedule: { everyDays: null } }, null, subset(),
            [{ id: 61, status: 'running', queuedBy: 'schedule' }]),
          listed('enwiki-page', { title: "English Wikipedia's structure", schedule: { everyDays: null } }, null,
            { buildId: 62, kind: 'keep', status: 'reading', message: 'Reading' }, [{ id: 62, status: 'running', queuedBy: 'admin' }]),
        ],
      }),
    });
    const ctx = ctxOf(api, { dumpsFrom: 'local' });

    await holdSchedules(ctx);
    expect(cancelled).toEqual(['wikidata-entities']);
    expect(ctx.notes[0]).toMatch(/build 61 of wikidata-entities, queued by the schedule and under way, was cancelled/);
    // Waited for: the stage starts only once the cancelled build has stopped.
    expect(api.calls.filter(([name]) => name === 'dumps').length).toBeGreaterThan(2);
  });
});
