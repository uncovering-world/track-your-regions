import { describe, expect, it } from 'vitest';
import { ApiError } from './api.mjs';
import { ctxOf, fakeApi, sequence } from './fakeApi.mjs';
import { DUMP_ORDER, afterRun, keepDump, runOrder, syncs } from './runs.mjs';
import { gadm, geometry, readers, worldView } from './steps.mjs';

const source = (id, name, extra = {}) => ({
  id, name, display_priority: id, requires_curation: false, pass: [], subsetReady: false, wikidataReader: 'live', repairsPictures: false, findsComponentItems: false, ...extra,
});
const PASS = [4, 2];
const SOURCES = [
  source(1, 'UNESCO World Heritage Sites', { repairsPictures: true, findsComponentItems: true }),
  source(2, 'Art Museums', { pass: PASS, subsetReady: true }),
  source(4, 'Places of worship', { pass: PASS, requires_curation: true, subsetReady: true }),
];

/** Sync statuses: each source idle at log `before` until started, then running for one poll, then closed at a newer log. */
function syncWorld(ends = {}) {
  const state = { 1: { log: 10, polls: null }, 2: { log: 20, polls: null }, 4: { log: 40, polls: null } };
  const gates = { 4: true };
  const handlers = {
    sources: () => SOURCES.map((item) => ({ ...item, requires_curation: gates[item.id] ?? false })),
    setGate: ({ params, body }) => { gates[params.sourceId] = body.requiresCuration; return {}; },
    startSync: ({ params }) => {
      const members = SOURCES.find((item) => item.id === params.sourceId).pass;
      for (const id of members.length ? members : [params.sourceId]) state[id].polls = 0;
      return { started: true };
    },
    syncStatus: ({ params }) => {
      const run = state[params.sourceId];
      if (run.polls === null) return { running: false, lastRun: { logId: run.log, status: 'success' } };
      if (run.polls++ < 1) return { running: true, status: 'processing', statusMessage: 'Reading' };
      return { running: false, status: ends[params.sourceId] ?? 'complete', logId: run.log + 1, created: 3, updated: 1, held: 0, errors: 0 };
    },
  };
  return { handlers, gates };
}

describe('runOrder', () => {
  it('runs each source that runs alone first, then each pass once, through its first source', () => {
    expect(runOrder(SOURCES)).toEqual([[1], PASS]);
  });
});

describe('syncs', () => {
  it('clears each gate for the runs, runs World Heritage before the pass, waits for a newer log of every source, and sets the gates back', async () => {
    const { handlers, gates } = syncWorld();
    const api = fakeApi(handlers);
    const ctx = ctxOf(api);
    const outcome = await syncs(ctx);
    const order = api.calls.map(([name, params, body]) => (name === 'syncStatus' ? null : `${name} ${params?.sourceId ?? ''} ${JSON.stringify(body ?? '')}`)).filter(Boolean);
    expect(order).toEqual([
      'sources  ""',
      'setGate 4 {"requiresCuration":false}',
      'startSync 1 {}',
      'startSync 4 {}',
      'setGate 4 {"requiresCuration":true}',
    ]);
    expect(gates[4]).toBe(true);
    expect(outcome).toMatch(/UNESCO World Heritage Sites success \(log 11/);
    expect(outcome).toMatch(/Art Museums success \(log 21/);
    expect(ctx.steps.gates).toEqual({ cleared: [{ id: 4, name: 'Places of worship' }], restored: true });
    expect(ctx.notes[0]).toMatch(/curation gate cleared .* no curator, and set back after them: Places of worship/);
  });

  it("keeps a deployment's gates as configured", async () => {
    const { handlers } = syncWorld();
    const api = fakeApi(handlers);
    const ctx = ctxOf(api, { gate: 'keep' });
    await syncs(ctx);
    expect(api.calls.some(([name]) => name === 'setGate')).toBe(false);
    expect(ctx.notes[0]).toMatch(/kept as configured/);
  });

  it('sets the gates back when a run fails, and fails the stage naming it', async () => {
    const { handlers, gates } = syncWorld({ 1: 'failed' });
    const api = fakeApi(handlers);
    await expect(syncs(ctxOf(api))).rejects.toThrow(/UNESCO World Heritage Sites \(log 11\) ended failed/);
    expect(gates[4]).toBe(true);
    expect(api.calls.some(([name, params]) => name === 'startSync' && params.sourceId === 4)).toBe(false);
  });

  it('starts again a run whose saved end is a failure, rather than read the failure back', async () => {
    const { handlers } = syncWorld();
    const api = fakeApi(handlers);
    const ctx = ctxOf(api);
    ctx.steps['run:1'] = { before: { 1: 9 }, started: true, ended: { 1: { log: 10, ended: 'failed' } } };
    await syncs(ctx);
    expect(api.calls.filter(([name]) => name === 'startSync').map(([, params]) => params.sourceId)).toEqual([1, 4]);
    expect(ctx.steps['run:1'].ended[1]).toMatchObject({ log: 11, ended: 'success' });
  });

  it('takes the run going when it asked for one, though that run closes at the log it was already reading', async () => {
    const statusOf = sequence(
      () => ({ running: true, kind: 'sync', status: 'processing', logId: 50 }),
      () => ({ running: true, kind: 'sync', status: 'processing', logId: 50 }),
      () => ({ running: false, kind: 'sync', status: 'complete', logId: 50, operation: { elapsedSeconds: 4 } }),
    );
    const api = fakeApi({
      sources: () => [SOURCES[0]],
      startSync: () => { throw new ApiError(409, 'A run is going'); },
      syncStatus: statusOf,
    });
    const ctx = ctxOf(api);
    expect(await syncs(ctx)).toMatch(/UNESCO World Heritage Sites success \(log 50/);
    expect(ctx.notes.some((note) => /already going; the build waited for it/.test(note))).toBe(true);
  });

  it('fails the stage, and sets the gates back, when the pass stops before a member runs and leaves it no log', async () => {
    const { handlers, gates } = syncWorld();
    // The backend holds the member's status once the pass has stopped, which is after the build started it.
    let passStarted = false;
    const api = fakeApi({
      ...handlers,
      startSync: (request) => {
        passStarted ||= request.params.sourceId === 4;
        return handlers.startSync(request);
      },
      syncStatus: ({ params }) => (params.sourceId === 4 && passStarted
        ? { running: false, kind: 'sync', status: 'cancelled', statusMessage: 'Cancelled before its turn in the pass.' }
        : handlers.syncStatus({ params })),
    });
    await expect(syncs(ctxOf(api))).rejects.toThrow(/Places of worship \(no log\) ended cancelled/);
    expect(gates[4]).toBe(true);
  });

  it.each([
    ['preview', { running: true, kind: 'sync', dryRun: true, status: 'processing', logId: 70 }],
    ['repair', { running: true, kind: 'repair', status: 'processing', logId: null }],
  ])('lets a %s holding the source finish, then starts a real run after it, rather than take it for one', async (what, holding) => {
    const api = fakeApi({
      sources: () => [SOURCES[0]],
      startSync: () => ({ started: true }),
      syncStatus: sequence(
        () => holding,
        () => holding,
        () => ({ running: false, lastRun: { logId: 70, status: 'success' } }),
        () => ({ running: false, lastRun: { logId: 70, status: 'success' } }),
        () => ({ running: true, kind: 'sync', status: 'processing', logId: 71 }),
        () => ({ running: false, kind: 'sync', status: 'complete', logId: 71, operation: { elapsedSeconds: 4 } }),
      ),
    });
    const ctx = ctxOf(api);
    expect(await syncs(ctx)).toMatch(/UNESCO World Heritage Sites success \(log 71/);
    expect(ctx.notes.some((note) => note.startsWith(`a ${what} of UNESCO World Heritage Sites held the source`))).toBe(true);
    expect(ctx.steps['run:1'].before).toEqual({ 1: 70 });
  });

  it('takes a member a restart left with no log and no entry for a run that never came, once the pass is over', async () => {
    const { handlers, gates } = syncWorld();
    const api = fakeApi({
      ...handlers,
      // After a restart: the startup cleanup closed the member that was running as failed, and the one not reached is idle at its baseline.
      syncStatus: ({ params }) => {
        if (params.sourceId === 4) return { running: false, lastRun: { logId: 41, status: 'failed' } };
        if (params.sourceId === 2) return { running: false, lastRun: { logId: 20, status: 'success' } };
        return handlers.syncStatus({ params });
      },
    });
    const ctx = ctxOf(api);
    ctx.steps['run:1'] = { before: { 1: 10 }, started: true, ended: { 1: { log: 11, ended: 'success' } } };
    ctx.steps['run:4,2'] = { before: { 4: 40, 2: 20 }, started: true };
    await expect(syncs(ctx)).rejects.toThrow(/Places of worship \(log 41\) ended failed, Art Museums \(no log\) ended cancelled/);
    expect(ctx.notes.some((note) => /Art Museums closed no run/.test(note))).toBe(true);
    expect(gates[4]).toBe(true);
  });

  it('on a resumed group, takes a newer preview for no run of its own, and fails the group once nothing runs', async () => {
    const api = fakeApi({
      sources: () => [SOURCES[0]],
      syncStatus: () => ({ running: false, lastRun: { logId: 11, status: 'success', dryRun: true } }),
    });
    const ctx = ctxOf(api);
    ctx.steps['run:1'] = { before: { 1: 10 }, started: true };
    await expect(syncs(ctx)).rejects.toThrow(/UNESCO World Heritage Sites \(no log\) ended cancelled/);
  });

  it('lets a pass someone else started finish rather than take it, since a member it has not reached names no log', async () => {
    const { handlers } = syncWorld();
    // The other pass's first member writes log 40 and its second runs none before the pass ends at 20 and 40.
    const passRunning = {
      4: { running: true, kind: 'sync', status: 'processing', logId: 40 },
      2: { running: true, kind: 'sync', status: 'waiting', logId: null },
    };
    let polls = 0;
    const api = fakeApi({
      ...handlers,
      syncStatus: ({ params }) => {
        if (params.sourceId in passRunning && polls++ < 4) return passRunning[params.sourceId];
        return handlers.syncStatus({ params });
      },
    });
    const ctx = ctxOf(api);
    ctx.steps['run:1'] = { before: { 1: 10 }, started: true, ended: { 1: { log: 11, ended: 'success' } } };
    await syncs(ctx);
    expect(ctx.notes.some((note) => /a pass of .* held the source; the build let it finish before its run/.test(note))).toBe(true);
    expect(ctx.steps['run:4,2'].before).toEqual({ 4: 40, 2: 20 });
    expect(ctx.steps['run:4,2'].ended).toMatchObject({ 4: { log: 41, ended: 'success' }, 2: { log: 21, ended: 'success' } });
  });

  it("reads no baseline from a pass member's status held after a pass stopped before it, which names no log", async () => {
    const api = fakeApi({
      sources: () => [SOURCES[0]],
      startSync: () => ({ started: true }),
      syncStatus: sequence(
        () => ({ running: false, kind: 'sync', status: 'cancelled', logId: null }),
        () => ({ running: false, kind: 'sync', status: 'cancelled', logId: null }),
        () => ({ running: false, lastRun: { logId: 70, status: 'success' } }),
        () => ({ running: false, lastRun: { logId: 70, status: 'success' } }),
        () => ({ running: false, kind: 'sync', status: 'complete', logId: 71, operation: { elapsedSeconds: 4 } }),
      ),
    });
    const ctx = ctxOf(api);
    expect(await syncs(ctx)).toMatch(/UNESCO World Heritage Sites success \(log 71/);
    expect(ctx.steps['run:1'].before).toEqual({ 1: 70 });
  });

  it("reads no baseline from a repair's status held a moment after its end, which names no log", async () => {
    const api = fakeApi({
      sources: () => [SOURCES[0]],
      startSync: () => ({ started: true }),
      syncStatus: sequence(
        () => ({ running: false, kind: 'repair', status: 'complete', logId: null }),
        () => ({ running: false, kind: 'repair', status: 'complete', logId: null }),
        () => ({ running: false, lastRun: { logId: 70, status: 'success' } }),
        () => ({ running: false, lastRun: { logId: 70, status: 'success' } }),
        () => ({ running: false, kind: 'sync', status: 'complete', logId: 71, operation: { elapsedSeconds: 4 } }),
      ),
    });
    const ctx = ctxOf(api);
    expect(await syncs(ctx)).toMatch(/UNESCO World Heritage Sites success \(log 71/);
    expect(ctx.steps['run:1'].before).toEqual({ 1: 70 });
  });

  it('waits for the steps the backend runs after a run, which start a moment after the run closes', async () => {
    const api = fakeApi({
      sources: () => [SOURCES[0]],
      startSync: () => ({ started: true }),
      syncStatus: sequence(
        () => ({ running: false, lastRun: { logId: 70, status: 'success' } }),
        () => ({ running: false, kind: 'sync', status: 'complete', logId: 71 }),
        () => ({ running: false, kind: 'sync', status: 'complete', logId: 71 }),
        () => ({ running: true, kind: 'sync', status: 'processing', logId: 71, operation: { elapsedSeconds: 1 } }),
        () => ({ running: false, kind: 'sync', status: 'complete', logId: 71, operation: { elapsedSeconds: 9 } }),
      ),
    });
    const ctx = ctxOf(api);
    expect(await syncs(ctx)).toMatch(/UNESCO World Heritage Sites success \(log 71/);
    expect(api.calls.filter(([name]) => name === 'syncStatus')).toHaveLength(5);
  });

  it('takes a group as lost when no member runs and none closed a run for a few polls', async () => {
    const api = fakeApi({
      sources: () => [SOURCES[0]],
      syncStatus: () => ({ running: false, lastRun: { logId: 10, status: 'success' } }),
    });
    const ctx = ctxOf(api);
    ctx.steps['run:1'] = { before: { 1: 10 }, started: true };
    await expect(syncs(ctx)).rejects.toThrow(/UNESCO World Heritage Sites \(no log\) ended cancelled/);
    expect(api.calls.filter(([name]) => name === 'syncStatus')).toHaveLength(3);
  });

  it("sets back, before any run, gates an earlier attempt cleared, though this one keeps a deployment's gates", async () => {
    const { handlers, gates } = syncWorld();
    gates[4] = false;
    const api = fakeApi(handlers);
    const ctx = ctxOf(api, { gate: 'keep' });
    ctx.steps.gates = { cleared: [{ id: 4, name: 'Places of worship' }], restored: false };
    await syncs(ctx);
    const names = api.calls.map(([name]) => name).filter((name) => name !== 'syncStatus');
    expect(names.indexOf('setGate')).toBeLessThan(names.indexOf('startSync'));
    expect(gates[4]).toBe(true);
    expect(ctx.steps.gates.restored).toBe(true);
  });

  it('sets back the gates it cleared when clearing the next one fails', async () => {
    const { handlers, gates } = syncWorld();
    gates[2] = true;
    let refusals = 0;
    const api = fakeApi({
      ...handlers,
      setGate: (request) => {
        if (request.params.sourceId === 4 && !request.body.requiresCuration && refusals++ === 0) throw new ApiError(500, 'down');
        return handlers.setGate(request);
      },
    });
    await expect(syncs(ctxOf(api))).rejects.toThrow(/down/);
    expect(gates).toMatchObject({ 2: true, 4: true });
  });

  it('on a rerun, takes a run that ended for the step it saved and starts only what did not run', async () => {
    const { handlers } = syncWorld();
    const api = fakeApi(handlers);
    const ctx = ctxOf(api);
    ctx.steps['run:1'] = { before: { 1: 10 }, started: true, ended: { 1: { log: 11, ended: 'success' } } };
    await syncs(ctx);
    expect(api.calls.filter(([name]) => name === 'startSync').map(([, params]) => params.sourceId)).toEqual([4]);
  });
});

describe('keepDump', () => {
  const entry = (progress, builds = [], needs = 'nothing', built = '2026-11-30') => ({ dumps: [{
    key: 'pageviews-user', progress, builds,
    keeps: { needs, newestChecked: 'answered', newestDumpDate: '2026-11-30', built: { dumpDate: built, swappedAt: '2026-12-01T00:00:00Z' } },
  }] });

  it('cancels a build the schedule queued and queues its own, then waits for it to succeed', async () => {
    const api = fakeApi({
      keepDump: sequence(() => { throw new ApiError(409, 'already'); }, () => ({ progress: { buildId: 8 } })),
      cancelDump: () => ({ cancelled: true }),
      dumps: sequence(
        () => entry({ buildId: 7, kind: 'keep', status: 'queued' }),
        () => entry({ buildId: 8, kind: 'keep', status: 'reading', message: 'Reading', etaSeconds: 600 }),
        () => entry(null, [{ id: 8, status: 'success', dumpDate: '2026-11-30' }]),
      ),
    });
    const ctx = ctxOf(api);
    expect(await keepDump(ctx, 'pageviews-user', '4:pageviews-user')).toMatchObject({ buildId: 8, status: 'success', dumpDate: '2026-11-30' });
    expect(api.calls.map(([name]) => name)).toContain('cancelDump');
    expect(ctx.notes[0]).toMatch(/build 7 .* was cancelled for it/);
  });

  it('waits for a queued build it cancelled that the worker had claimed to stop, rather than take it for its own', async () => {
    // The worker answers 409 while any build of the dump is under way, as the claimed one is until it stops.
    let underWay = true;
    const answers = sequence(
      () => entry({ buildId: 7, kind: 'keep', status: 'queued' }),
      () => entry({ buildId: 7, kind: 'keep', status: 'reading', message: 'Stopping' }),
      () => entry(null, [{ id: 7, status: 'cancelled' }]),
      () => entry(null, [{ id: 7, status: 'cancelled' }, { id: 8, status: 'success', dumpDate: '2026-11-30' }]),
    );
    const api = fakeApi({
      keepDump: () => {
        if (underWay) throw new ApiError(409, 'already');
        return { progress: { buildId: 8 } };
      },
      cancelDump: () => ({ cancelled: true }),
      dumps: () => {
        const answer = answers();
        underWay = Boolean(answer.dumps[0].progress);
        return answer;
      },
    });
    const ctx = ctxOf(api);
    expect(await keepDump(ctx, 'pageviews-user', 'k')).toMatchObject({ buildId: 8, status: 'success' });
    expect(ctx.notes).toHaveLength(1);
  });

  it('looks again for a build that closed between the two reads of one answer, rather than call it lost', async () => {
    const api = fakeApi({
      keepDump: () => ({ progress: { buildId: 8 } }),
      dumps: sequence(
        () => entry({ buildId: 8, kind: 'keep', status: 'reading', message: 'Reading' }),
        () => entry(null, []),
        () => entry(null, [{ id: 8, status: 'success', dumpDate: '2026-11-30' }]),
      ),
    });
    expect(await keepDump(ctxOf(api), 'pageviews-user', 'k')).toMatchObject({ buildId: 8, status: 'success' });
  });

  it('waits for a build already running rather than queue a second', async () => {
    const api = fakeApi({
      keepDump: () => { throw new ApiError(409, 'already'); },
      dumps: sequence(
        () => entry({ buildId: 5, kind: 'keep', status: 'reading', message: 'Reading' }),
        () => entry({ buildId: 5, kind: 'keep', status: 'reading', message: 'Reading' }),
        () => entry(null, [{ id: 5, status: 'success', dumpDate: '2026-12-01' }]),
      ),
    });
    const ctx = ctxOf(api);
    expect((await keepDump(ctx, 'pageviews-user', 'k')).buildId).toBe(5);
    expect(ctx.notes[0]).toMatch(/already under way/);
  });

  it("queues its own build after one it took that left the copy needing a build, as a past year's readership does", async () => {
    const api = fakeApi({
      keepDump: sequence(() => { throw new ApiError(409, 'already'); }, () => ({ progress: { buildId: 6 } })),
      dumps: sequence(
        () => entry({ buildId: 5, kind: 'keep', status: 'reading', message: 'Reading' }),
        () => entry(null, [{ id: 5, status: 'success', dumpDate: '2025-11-30' }], 'rebuild'),
        () => entry(null, [{ id: 5, status: 'success', dumpDate: '2025-11-30' }], 'rebuild'),
        () => entry(null, [{ id: 6, status: 'success', dumpDate: '2026-11-30' }]),
      ),
    });
    const ctx = ctxOf(api);
    expect(await keepDump(ctx, 'pageviews-user', 'k')).toMatchObject({ buildId: 6, status: 'success', dumpDate: '2026-11-30' });
    expect(api.calls.filter(([name]) => name === 'keepDump')).toHaveLength(2);
    expect(ctx.notes[1]).toMatch(/build 5 of pageviews-user, which the build took rather than queued, did not leave the copy built from the host's newest dump/);
  });

  it("queues its own build after one it took that built an older dump than the host's newest, though the copy needs nothing", async () => {
    const api = fakeApi({
      keepDump: sequence(() => { throw new ApiError(409, 'already'); }, () => ({ progress: { buildId: 6 } })),
      dumps: sequence(
        () => entry({ buildId: 5, kind: 'keep', status: 'reading', message: 'Reading' }),
        () => entry(null, [{ id: 5, status: 'success', dumpDate: '2026-10-31' }], 'nothing', '2026-10-31'),
        () => entry(null, [{ id: 5, status: 'success', dumpDate: '2026-10-31' }], 'nothing', '2026-10-31'),
        () => entry(null, [{ id: 6, status: 'success', dumpDate: '2026-11-30' }]),
      ),
    });
    const ctx = ctxOf(api);
    expect(await keepDump(ctx, 'pageviews-user', 'k')).toMatchObject({ buildId: 6, dumpDate: '2026-11-30' });
  });

  it('lets a verify build under way finish, then queues its own keeping build, rather than take a build that keeps nothing', async () => {
    const api = fakeApi({
      keepDump: sequence(() => { throw new ApiError(409, 'already'); }, () => ({ progress: { buildId: 12 } })),
      dumps: sequence(
        () => entry({ buildId: 11, kind: 'verify', status: 'reading', message: 'Reading' }),
        () => entry({ buildId: 11, kind: 'verify', status: 'reading', message: 'Reading' }),
        () => entry(null, [{ id: 11, kind: 'verify', status: 'success' }]),
        () => entry(null, [{ id: 12, kind: 'keep', status: 'success', dumpDate: '2026-12-01' }]),
      ),
    });
    const ctx = ctxOf(api);
    expect(await keepDump(ctx, 'pageviews-user', 'k')).toMatchObject({ buildId: 12, status: 'success' });
    expect(api.calls.filter(([name]) => name === 'keepDump')).toHaveLength(2);
    expect(ctx.notes[0]).toMatch(/a verify build of pageviews-user \(11\) was under way/);
  });

  it('queues a build again for a step whose build failed, and throws when that one fails too', async () => {
    const api = fakeApi({
      keepDump: () => ({ progress: { buildId: 9 } }),
      dumps: () => entry(null, [{ id: 3, status: 'failed' }, { id: 9, status: 'failed', error: 'checksum differs' }]),
    });
    const ctx = ctxOf(api);
    ctx.steps.k = { dump: 'pageviews-user', buildId: 3 };
    await expect(keepDump(ctx, 'pageviews-user', 'k')).rejects.toThrow(/Build 9 of pageviews-user ended failed: checksum differs/);
    expect(ctx.steps.k.buildId).toBe(9);
  });

  it('takes a step that succeeded without asking for anything', async () => {
    const api = fakeApi({});
    const ctx = ctxOf(api);
    ctx.steps.k = { buildId: 2, status: 'success' };
    await keepDump(ctx, 'pageviews-user', 'k');
    expect(api.calls).toEqual([]);
  });
});

describe('DUMP_ORDER', () => {
  it('builds the subset first, readership once, after the redirects it folds with, and the layer last', () => {
    const keys = DUMP_ORDER.map((item) => item.dump);
    expect(keys[0]).toBe('wikidata-entities');
    expect(keys).toContain('wikipedia-redirects');
    expect(keys.indexOf('pageviews-user')).toBeGreaterThan(keys.indexOf('wikipedia-redirects'));
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys.at(-1)).toBe('osm-planet');
  });
});

const SEARCHED = '12 of 870 components without an item have a candidate; 474 hints of where 425 roughly placed components may stand';
const CLOSING = { repair: 'Repaired', components: SEARCHED };

/**
 * A source's status beside its runs: each job started holds it running for
 * one poll, then closed as `ends` names for its kind, `complete` otherwise,
 * with its closing sentence. No job started reads as a source at rest.
 */
function besideWorld(ends = {}) {
  let held = null;
  const start = (kind) => () => {
    held = { kind, polls: 0 };
    return { started: true };
  };
  return {
    fixImages: start('repair'),
    findComponentItems: start('components'),
    syncStatus: () => {
      if (!held) return { running: false };
      if (held.polls++ === 0) return { running: true, kind: held.kind, status: 'processing', statusMessage: 'Working' };
      const status = ends[held.kind] ?? 'complete';
      return { running: false, kind: held.kind, status, statusMessage: status === 'complete' ? CLOSING[held.kind] : 'Wikidata did not answer' };
    },
  };
}

/** A stage's context past the cut, and past the search where `searched`, as a stopped build's record holds them. */
function pastTheCut(api, { searched = false } = {}) {
  const ctx = ctxOf(api);
  ctx.steps.layer = { buildId: 30, status: 'success', dumpDate: '2026-12-13' };
  if (searched) ctx.steps['components:1'] = { started: true, ended: 'success', sentence: SEARCHED };
  return ctx;
}

describe('afterRun', () => {
  it('cuts the layer again, then searches the components of each source that searches them, then repairs the pictures', async () => {
    const api = fakeApi({
      keepDump: () => ({ progress: { buildId: 30 } }),
      dumps: () => ({ dumps: [{ key: 'osm-planet', progress: null, builds: [{ id: 30, status: 'success', dumpDate: '2026-12-13' }] }] }),
      sources: () => SOURCES,
      ...besideWorld(),
    });
    expect(await afterRun(ctxOf(api))).toBe('OpenStreetMap layer cut again (build 30, 2026-12-13); '
      + `component items: UNESCO World Heritage Sites success (${SEARCHED}); pictures: UNESCO World Heritage Sites success`);
    const started = api.calls.map(([name, params]) => name !== 'syncStatus' && name !== 'dumps' && `${name} ${params?.sourceId ?? ''}`.trim()).filter(Boolean);
    expect(started).toEqual(['keepDump', 'sources', 'findComponentItems 1', 'fixImages 1']);
  });

  it('does not start a search again for a step that recorded starting one, and waits for it to end', async () => {
    const world = besideWorld();
    world.findComponentItems();
    const api = fakeApi({ sources: () => SOURCES, ...world, findComponentItems: () => { throw new Error('started twice'); } });
    const ctx = pastTheCut(api);
    ctx.steps['components:1'] = { started: true };
    expect(await afterRun(ctx)).toMatch(/component items: UNESCO World Heritage Sites success \(12 of 870/);
    expect(ctx.steps['components:1']).toEqual({ started: true, ended: 'success', sentence: SEARCHED });
  });

  it('takes a finished search from the record without asking again', async () => {
    const api = fakeApi({ sources: () => SOURCES, ...besideWorld() });
    const ctx = pastTheCut(api, { searched: true });
    expect(await afterRun(ctx)).toMatch(/component items: UNESCO World Heritage Sites success \(12 of 870.*pictures: UNESCO World Heritage Sites success$/);
    expect(api.calls.some(([name]) => name === 'findComponentItems')).toBe(false);
  });

  it.each(['failed', 'cancelled'])('fails the stage on a search that ended %s, before any picture repair, and starts it again on a rerun', async (end) => {
    const api = fakeApi({ sources: () => SOURCES, ...besideWorld({ components: end }) });
    const ctx = pastTheCut(api);
    await expect(afterRun(ctx)).rejects.toThrow(`The component-items search of UNESCO World Heritage Sites ended ${end}: Wikidata did not answer`);
    expect(ctx.steps['components:1'].ended).toBe(end);
    expect(api.calls.some(([name]) => name === 'fixImages')).toBe(false);

    const again = fakeApi({ sources: () => SOURCES, ...besideWorld() });
    ctx.api = again;
    await afterRun(ctx);
    expect(again.calls.filter(([name]) => name === 'findComponentItems')).toHaveLength(1);
    expect(ctx.steps['components:1'].ended).toBe('success');
  });

  it('lets a search it did not start finish, since its status does not say for which sites, then starts its own', async () => {
    const api = fakeApi({
      sources: () => SOURCES,
      findComponentItems: sequence(() => { throw new ApiError(409, 'Sync already in progress for this source'); }, () => ({ started: true })),
      syncStatus: sequence(
        () => ({ running: true, kind: 'components', status: 'fetching' }),
        () => ({ running: false, kind: 'components', status: 'complete', statusMessage: 'Cathedral and Churches of Echmiatsin and the Archaeological Site of Zvartnots: 2 of 4 components without an item have a candidate' }),
        () => ({ running: false, kind: 'components', status: 'complete', statusMessage: SEARCHED }),
      ),
    });
    const ctx = pastTheCut(api);
    ctx.steps['pictures:1'] = { started: true, ended: 'success' };
    expect(await afterRun(ctx)).toMatch(`component items: UNESCO World Heritage Sites success (${SEARCHED})`);
    expect(api.calls.filter(([name]) => name === 'findComponentItems')).toHaveLength(2);
    expect(ctx.notes[0]).toMatch(/a component-items search of UNESCO World Heritage Sites was already running, for every site or for one.*started its own/);
  });

  it("lets a cut already under way finish rather than take it, since it read the catalogue before the runs, and names the lines its own cut left", async () => {
    let underWay = true;
    const outcome = "Kept the layer. the lines of the bridges, tunnels and dams were not read from this layer, and their places keep the last build's";
    const answers = sequence(
      () => ({ dumps: [{ key: 'osm-planet', progress: { buildId: 29, kind: 'keep', status: 'reading', message: 'Cutting' }, builds: [] }] }),
      () => ({ dumps: [{ key: 'osm-planet', progress: null, builds: [{ id: 29, status: 'success', dumpDate: '2026-12-12' }] }] }),
      () => ({ dumps: [{ key: 'osm-planet', progress: null, builds: [{ id: 30, status: 'success', dumpDate: '2026-12-13', outcome }] }] }),
    );
    const api = fakeApi({
      keepDump: () => {
        if (underWay) throw new ApiError(409, 'A build is under way');
        return { progress: { buildId: 30 } };
      },
      dumps: () => {
        const answer = answers();
        underWay = Boolean(answer.dumps[0].progress);
        return answer;
      },
      sources: () => [],
    });
    const ctx = ctxOf(api);
    expect(await afterRun(ctx)).toMatch(/cut again \(build 30, 2026-12-13\)/);
    expect(ctx.notes[0]).toMatch(/a keep build of osm-planet \(29\) was under way; the build let it finish/);
    expect(ctx.notes[1]).toMatch(/the layer's build 30 left part of its work to the next one: .*were not read from this layer/);
  });

  it('waits for a picture repair a stopped build left running rather than fail on its 409', async () => {
    const api = fakeApi({
      sources: () => SOURCES,
      fixImages: () => { throw new ApiError(409, 'A repair is already running'); },
      syncStatus: sequence(() => ({ running: true, kind: 'repair', status: 'processing' }), () => ({ running: false, kind: 'repair', status: 'complete' })),
    });
    const ctx = pastTheCut(api, { searched: true });
    expect(await afterRun(ctx)).toMatch(/pictures: UNESCO World Heritage Sites success$/);
    expect(ctx.notes).toContain('a picture repair of UNESCO World Heritage Sites was already running; the build waited for it');
  });

  it('starts again a picture repair whose saved end is a failure', async () => {
    const api = fakeApi({
      sources: () => SOURCES,
      fixImages: () => ({ started: true }),
      syncStatus: () => ({ running: false, kind: 'repair', status: 'complete' }),
    });
    const ctx = pastTheCut(api, { searched: true });
    ctx.steps['pictures:1'] = { started: true, ended: 'failed' };
    await afterRun(ctx);
    expect(api.calls.filter(([name]) => name === 'fixImages')).toHaveLength(1);
    expect(ctx.steps['pictures:1'].ended).toBe('success');
  });

  it('lets a run that holds the source finish, then starts the repair, rather than take the run for one', async () => {
    const api = fakeApi({
      sources: () => SOURCES,
      fixImages: sequence(() => { throw new ApiError(409, 'A run is going'); }, () => ({ started: true })),
      syncStatus: sequence(
        () => ({ running: true, kind: 'sync', status: 'processing' }),
        () => ({ running: false, kind: 'sync', status: 'complete', logId: 12 }),
        () => ({ running: false, kind: 'repair', status: 'complete' }),
      ),
    });
    const ctx = pastTheCut(api, { searched: true });
    await afterRun(ctx);
    expect(api.calls.filter(([name]) => name === 'fixImages')).toHaveLength(2);
    expect(ctx.notes[0]).toMatch(/a sync of UNESCO World Heritage Sites held the source/);
  });

  it('starts again a repair whose end the status no longer holds', async () => {
    const api = fakeApi({
      sources: () => SOURCES,
      fixImages: () => ({ started: true }),
      syncStatus: sequence(() => ({ running: false }), () => ({ running: false, kind: 'repair', status: 'complete' })),
    });
    const ctx = pastTheCut(api, { searched: true });
    ctx.steps['pictures:1'] = { started: true };
    await afterRun(ctx);
    expect(api.calls.filter(([name]) => name === 'fixImages')).toHaveLength(1);
    expect(ctx.steps['pictures:1'].ended).toBe('success');
    expect(ctx.notes[0]).toMatch(/left no end to read: it is started again/);
  });

  it('does not start a picture repair again for a step that recorded starting one', async () => {
    const api = fakeApi({
      sources: () => SOURCES,
      syncStatus: () => ({ running: false, kind: 'repair', status: 'complete' }),
    });
    const ctx = pastTheCut(api, { searched: true });
    ctx.steps['pictures:1'] = { started: true };
    await afterRun(ctx);
    expect(api.calls.some(([name]) => name === 'fixImages')).toBe(false);
  });
});

describe('readers', () => {
  it('refuses to switch any source before the subset is built', async () => {
    const api = fakeApi({ dumps: () => ({ dumps: [{ key: 'wikidata-entities', keeps: { built: null } }] }) });
    await expect(readers(ctxOf(api))).rejects.toThrow(/No local Wikidata subset/);
  });

  it('switches each source the subset answers that still reads the live service', async () => {
    const api = fakeApi({
      dumps: () => ({ dumps: [{ key: 'wikidata-entities', keeps: { built: { dumpDate: '2026-11-23' } } }] }),
      sources: () => [...SOURCES.slice(0, 2), { ...SOURCES[2], wikidataReader: 'subset' }],
      setReader: () => ({}),
    });
    expect(await readers(ctxOf(api))).toBe('switched to the subset of 2026-11-23: Art Museums');
    expect(api.calls.filter(([name]) => name === 'setReader')).toEqual([['setReader', { sourceId: 2 }, { reader: 'subset' }, undefined]]);
  });
});

describe('worldView', () => {
  it('refuses a base-layer view it did not record importing, rather than import a second', async () => {
    const api = fakeApi({ importStatus: () => ({ running: false, importedWorldViews: [{ id: 5, name: 'Administrative', sourceType: 'base_layer_done' }] }) });
    await expect(worldView(ctxOf(api))).rejects.toThrow(/World view 5 \(Administrative\) is a base-layer view/);
  });

  it('imports to depth 2 under the loaded sample, waits, and records the view', async () => {
    const api = fakeApi({
      importStatus: sequence(
        () => ({ running: false, importedWorldViews: [] }),
        () => ({ running: true, operationId: 'wv-import-1', status: 'matching', importedWorldViews: [] }),
        () => ({ running: false, operationId: 'wv-import-1', status: 'complete', worldViewId: 9, createdRegions: 40, matchedRegions: 40, totalRegions: 40, importedWorldViews: [{ id: 9, name: 'Administrative', sourceType: 'base_layer' }] }),
      ),
      baseLayerImport: () => ({ started: true, operationId: 'wv-import-1' }),
    });
    const ctx = ctxOf(api, { continent: 'Oceania' });
    expect(await worldView(ctx)).toBe('world view 9 (Administrative): 40 regions, 40 matched');
    expect(api.calls.find(([name]) => name === 'baseLayerImport')[2]).toEqual({ name: 'Administrative', providerLabel: 'GADM 4.1, Oceania only', maxDepth: 2 });
    expect(ctx.steps.import).toEqual({ operationId: 'wv-import-1', worldViewId: 9 });
  });

  it('forgets an import that ended failed, so a rerun after the view is deleted imports again', async () => {
    const api = fakeApi({
      importStatus: () => ({ running: false, operationId: 'wv-import-3', status: 'failed', statusMessage: 'matching stopped', importedWorldViews: [] }),
    });
    const ctx = ctxOf(api);
    ctx.steps.import = { operationId: 'wv-import-3' };
    await expect(worldView(ctx)).rejects.toThrow(/ended failed: matching stopped/);
    expect(ctx.steps.import).toBeNull();
  });

  it('refuses the view of an import that took its id after a backend restart, and forgets the id', async () => {
    const api = fakeApi({
      importStatus: () => ({ running: false, operationId: 'wv-import-1', status: 'complete', worldViewId: 4, importedWorldViews: [{ id: 4, name: 'Wikivoyage', sourceType: 'imported' }] }),
    });
    const ctx = ctxOf(api);
    ctx.steps.import = { operationId: 'wv-import-1' };
    await expect(worldView(ctx)).rejects.toThrow(/reports world view 4, and the base-layer views are none/);
    expect(ctx.steps.import).toBeNull();
  });

  it('refuses a second base-layer import that took its id after a restart, which left its own view unfinished beside it', async () => {
    const api = fakeApi({
      importStatus: () => ({
        running: false, operationId: 'wv-import-1', status: 'complete', worldViewId: 6,
        importedWorldViews: [{ id: 5, name: 'Administrative', sourceType: 'base_layer' }, { id: 6, name: 'Administrative', sourceType: 'base_layer' }],
      }),
    });
    const ctx = ctxOf(api);
    ctx.steps.import = { operationId: 'wv-import-1' };
    await expect(worldView(ctx)).rejects.toThrow(/reports world view 6, and the base-layer views are 5, 6/);
    expect(ctx.steps.import).toBeNull();
  });

  it('fails when the backend no longer knows the import it started, and forgets it, so a rerun after deleting the view imports again', async () => {
    const api = fakeApi({ importStatus: () => ({ running: false, importedWorldViews: [] }) });
    const ctx = ctxOf(api);
    ctx.steps.import = { operationId: 'wv-import-3' };
    await expect(worldView(ctx)).rejects.toThrow(/no longer knows import wv-import-3.*--from geometry/);
    expect(ctx.steps.import).toBeNull();
  });

  it('keeps the world view it imported when the stage runs again, rather than refuse it or import a second', async () => {
    const api = fakeApi({ importStatus: () => ({ running: false, importedWorldViews: [{ id: 9, name: 'Administrative', sourceType: 'base_layer' }] }) });
    const ctx = ctxOf(api);
    ctx.steps.import = { operationId: 'wv-import-1', worldViewId: 9 };
    expect(await worldView(ctx)).toBe('world view 9 (Administrative) kept');
    expect(api.calls.some(([name]) => name === 'baseLayerImport')).toBe(false);
  });

  it('lets an import it did not start finish, then imports its own, rather than take the other for its view', async () => {
    const api = fakeApi({
      importStatus: sequence(
        () => ({ running: true, operationId: 'wv-import-4', status: 'importing', importedWorldViews: [] }),
        () => ({ running: true, operationId: 'wv-import-4', status: 'matching', importedWorldViews: [] }),
        () => ({ running: false, operationId: 'wv-import-4', status: 'complete', importedWorldViews: [{ id: 3, name: 'Wikivoyage', sourceType: 'imported' }] }),
        () => ({ running: false, operationId: 'wv-import-5', status: 'complete', worldViewId: 10, createdRegions: 40, matchedRegions: 40, totalRegions: 40, importedWorldViews: [{ id: 10, name: 'Administrative', sourceType: 'base_layer' }] }),
      ),
      baseLayerImport: () => ({ started: true, operationId: 'wv-import-5' }),
    });
    const ctx = ctxOf(api);
    expect(await worldView(ctx)).toMatch(/^world view 10 /);
    expect(ctx.notes[0]).toMatch(/import the build did not start \(wv-import-4\)/);
  });
});

describe('gadm', () => {
  it("names the way out of a load an earlier attempt left part-way, which the loader cannot resume, and runs no load", async () => {
    const ran = [];
    const ctx = { ...ctxOf(fakeApi({})), commands: { divisionCount: async () => 3120, script: async (...args) => { ran.push(args); } } };
    await expect(gadm(ctx)).rejects.toThrow(/holds 3120 divisions from an earlier attempt .* --destroy/);
    expect(ran).toEqual([]);
  });

  it('loads into a database with no divisions', async () => {
    const ran = [];
    const ctx = { ...ctxOf(fakeApi({}), { continent: 'Oceania' }), commands: { divisionCount: async () => 0, script: async (...args) => { ran.push(args); } } };
    expect(await gadm(ctx)).toBe('GADM loaded: Oceania only');
    expect(ran[0][2]).toEqual(['load-gadm', '--continent', 'Oceania']);
  });
});

describe('geometry', () => {
  it('asks for every region of the view, unsnapped', async () => {
    const api = fakeApi({
      importStatus: () => ({ importedWorldViews: [{ id: 9, sourceType: 'base_layer' }] }),
      computeGeometries: () => ({ started: true }),
      computationStatus: () => ({ running: false, status: 'Complete' }),
      geometryStatus: () => ({ total: 40, withGeom: 40 }),
    });
    await geometry(ctxOf(api));
    expect(api.calls.find(([name]) => name === 'computeGeometries')).toEqual(
      ['computeGeometries', { worldViewId: 9 }, undefined, { skipSnapping: 'true', force: 'true' }],
    );
  });

  it('fails naming the regions the computation left without a geometry', async () => {
    const api = fakeApi({
      importStatus: () => ({ importedWorldViews: [{ id: 12, sourceType: 'base_layer' }, { id: 9, sourceType: 'base_layer' }] }),
      computeGeometries: () => ({ started: true }),
      computationStatus: () => ({ running: false, status: 'Complete' }),
      geometryStatus: () => ({ total: 40, withGeom: 38 }),
    });
    await expect(geometry(ctxOf(api))).rejects.toThrow(/2 of 40 regions of world view 9 have no geometry/);
  });

  it("waits for a computation already running to end, then starts its own, never taking the other's end for its own", async () => {
    const api = fakeApi({
      importStatus: () => ({ importedWorldViews: [{ id: 9, sourceType: 'base_layer' }] }),
      computeGeometries: sequence(() => { throw new ApiError(409, 'Computation already in progress'); }, () => ({ started: true })),
      computationStatus: sequence(
        () => ({ running: true, progress: 3, total: 40, status: 'Computing' }),
        () => ({ running: false, status: 'Cancelled' }),
        () => ({ running: true, progress: 0, total: 40, status: 'Queued' }),
        () => ({ running: false, status: 'Complete', computed: 40, skipped: 0, errors: 0 }),
      ),
      geometryStatus: () => ({ total: 40, withGeom: 40 }),
    });
    expect(await geometry(ctxOf(api))).toBe('world view 9: 40 of 40 regions with geometry');
    expect(api.calls.filter(([name]) => name !== 'importStatus').map(([name]) => name)).toEqual([
      'computeGeometries', 'computationStatus', 'computationStatus',
      'computeGeometries', 'computationStatus', 'computationStatus', 'geometryStatus',
    ]);
  });

  it('fails on a region whose computation failed, though every region still holds a geometry', async () => {
    const api = fakeApi({
      importStatus: () => ({ importedWorldViews: [{ id: 9, sourceType: 'base_layer' }] }),
      computeGeometries: () => ({ started: true }),
      computationStatus: () => ({ running: false, status: 'Complete', computed: 38, skipped: 0, errors: 2 }),
      geometryStatus: () => ({ total: 40, withGeom: 40 }),
    });
    await expect(geometry(ctxOf(api))).rejects.toThrow(/failed on 2 regions/);
  });

  it("reads no earlier computation's end when nothing is left to compute, only what the regions hold", async () => {
    const api = fakeApi({
      importStatus: () => ({ importedWorldViews: [{ id: 9, sourceType: 'base_layer' }] }),
      computeGeometries: () => ({ started: false, message: 'Every region has its geometry' }),
      computationStatus: () => ({ running: false, status: 'Cancelled' }),
      geometryStatus: () => ({ total: 40, withGeom: 40 }),
    });
    expect(await geometry(ctxOf(api))).toBe('world view 9: 40 of 40 regions with geometry');
    expect(api.calls.map(([name]) => name)).not.toContain('computationStatus');
  });
});
