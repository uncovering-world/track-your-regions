/**
 * The stages from the dumps on (#2076, ADR-0257): the dump builds in the order
 * each needs, every source's run, and what follows the runs. Each queues or
 * starts what the admin panel does, through the admin API, and waits for it
 * on the same reads the panel polls.
 *
 * A stage saves each build or run it starts before it waits, so a rerun after
 * a stop finds it again: it waits for one still going, takes one that ended
 * well, and starts again one that failed.
 */

import { ApiError } from './api.mjs';
import { waitUntil } from './steps.mjs';

/**
 * The copies the runs read, in the order each needs the one before
 * (`docs/tech/dumps.md`). Readership names the editions whose redirects are
 * read, and folds each month with the redirects in place, so it is built
 * again once they are. The OpenStreetMap layer is cut here for the runs that
 * read it, and again after them (`AFTER_RUN_LAYER`), when the catalogue holds
 * the items whose lines and outlines it draws.
 */
export const DUMP_ORDER = [
  { dump: 'wikidata-entities', why: 'the local Wikidata subset every run reads' },
  { dump: 'pageviews-user', why: 'readership, which names the editions whose redirects are read' },
  { dump: 'wikipedia-redirects', why: "those editions' redirects" },
  { dump: 'pageviews-user', why: 'readership again, its months folded with the redirects now in place' },
  { dump: 'wikidata-redirects', why: "Wikidata's item redirects" },
  { dump: 'enwiki-page', why: "English Wikipedia's structure" },
  { dump: 'wikivoyage-usage', why: 'the Wikivoyage item usage in every fame score' },
  { dump: 'osm-planet', why: 'the OpenStreetMap layer the runs read' },
];

const CLOSED = ['success', 'failed', 'cancelled'];

async function dumpEntry(ctx, dump) {
  const { dumps } = await ctx.api.call('dumps');
  const entry = dumps.find((item) => item.key === dump);
  if (!entry) throw new Error(`The backend lists no dump ${dump}.`);
  return entry;
}

/** Wait until `dump` has no build under way. */
async function untilIdle(ctx, dump) {
  await waitUntil(ctx, `${dump}'s build under way`, async () => {
    const active = (await dumpEntry(ctx, dump)).progress;
    return active ? { progress: `${active.kind} ${active.status}: ${active.message}` } : { done: true };
  }, { everyMs: 30 * 1000 });
}

/**
 * What a keeping build of the dump `entry` lists reads under
 * `BUILD_DUMPS_FROM` (`dumpsFrom`): `{ from }` to queue, or `{ inPlace }`, a
 * copy in place kept as it stands, with the note that says why. With `local`,
 * a keeper that builds from its copy (`keeps.fromCopy`: the subset, the layer)
 * reads the copy on disk; any other reads the newest file only where the host
 * answered that its newest is the copy on disk, so the keep finds it whole and
 * downloads nothing. Where a keep would download, the copy in place stays
 * (with its `dumpDate`), or, with none in place for the runs to read, the
 * stage stops naming the way out.
 */
export function keepFrom(entry, dumpsFrom) {
  if (dumpsFrom !== 'local') return { from: 'newest' };
  const { key, keeps, localCopy } = entry;
  if (keeps.fromCopy) {
    // The layer's copy from a weekly planet starts the current planet again from it, with every daily diff since.
    if (keeps.currentTo && localCopy) {
      throw new Error(`The weekly planet ${localCopy.fileName} is on disk, and a keep of the ${keeps.title} from the local copy starts the current planet `
        + 'again from it, downloading every daily diff since: with BUILD_DUMPS_FROM=local the dumps directory holds the current planet '
        + '(planet-current.osm.pbf and planet-current.state.json) and no weekly planet.');
    }
    return { from: 'local' };
  }
  const newest = keeps.newestChecked === 'answered' ? keeps.newestDumpDate : null;
  // Equal, not merely no newer: a host answer older than the copy on disk names a file the keep would download.
  if (localCopy && newest && newest === localCopy.date) return { from: 'newest' };
  let why = `the host lists the dump of ${newest}, newer than the copy on disk, of ${localCopy?.date}`;
  if (!localCopy) why = 'no copy of its dump is on disk';
  else if (!newest) why = 'the host did not answer for its newest dump, so whether a keep downloads one cannot be told';
  else if (newest < localCopy.date) why = `the host answered with the dump of ${newest}, older than the copy on disk, of ${localCopy.date}, which a keep would download`;
  if (keeps.built) {
    return {
      dumpDate: keeps.built.dumpDate,
      inPlace: `${keeps.title} (${key}) was not built, since ${why}, and BUILD_DUMPS_FROM=local downloads nothing: `
        + `the copy in place, built from ${keeps.built.dumpDate}, is kept as current`,
    };
  }
  throw new Error(`${keeps.title} (${key}) cannot be built from the disk, since ${why}, and no copy is in place for the runs to read. `
    + "Link that dump's files into the build's dumps directory, or run the stage again with BUILD_DUMPS_FROM=newest, "
    + 'which keeps the copies already built and downloads this one.');
}

/**
 * Whether the copy a keeping build left is the one the build would have
 * asked for itself, read `from` the host's newest (built from it, and needing
 * nothing) or from the local copy (built from the copy on disk, and needing
 * at most a newer dump).
 */
export function keptAsAsked({ keeps, localCopy }, from) {
  if (from === 'local') return Boolean(localCopy) && keeps?.built?.dumpDate === localCopy.date && ['nothing', 'newer-dump'].includes(keeps.needs);
  return keeps?.needs === 'nothing' && keeps.newestChecked === 'answered' && keeps.built?.dumpDate === keeps.newestDumpDate;
}

/**
 * What a keeping build of `dump` reads (`keepFrom`). With `local`, a keep
 * that reads the newest file waits until the dump worker has asked the host
 * for it, which it does as it starts.
 */
async function planKeep(ctx, dump) {
  if (ctx.target.dumpsFrom !== 'local') return { from: 'newest' };
  const entry = await waitUntil(ctx, `${dump}'s newest dump on the host`, async () => {
    const found = await dumpEntry(ctx, dump);
    if (!found.keeps) throw new Error(`The backend builds nothing from ${dump}.`);
    return found.keeps.fromCopy || found.keeps.newestChecked !== 'not-yet' ? { done: found } : { progress: 'the dump worker has not asked the host yet' };
  }, { everyMs: 30 * 1000 });
  return keepFrom(entry, 'local');
}

/**
 * With `BUILD_DUMPS_FROM=local`, at the start of every stage that builds or
 * reads the copies (`HOLDS` in `build-project.mjs`), so a resumed run holds
 * them before it reads, turn off the schedule of every copy that has
 * one, and cancel a keeping build already queued, or one the schedule queued
 * that is under way (a run that failed gave the schedules back, and the
 * worker may have taken one since): a build the dump worker queues by itself
 * reads the host's newest, or brings the layer forward with the daily diffs,
 * so it would download, and would swap a copy under the stage. A queued keep
 * the record names is one that has not started, and its step queues it again. The interval each
 * schedule had is held in the build's record (`ctx.holdSchedule`), and the
 * build gives it back when it ends (`schedules.mjs`).
 */
export async function holdSchedules(ctx) {
  if (ctx.target.dumpsFrom !== 'local') return;
  const held = [];
  for (const entry of (await ctx.api.call('dumps')).dumps) {
    // Off before the cancel: while a cancelled build stops, an open schedule could queue the next one.
    if (entry.keeps?.schedule?.everyDays != null) {
      ctx.holdSchedule(entry.key, entry.keeps.schedule.everyDays, entry.keeps.title);
      await ctx.api.call('setSchedule', { params: { dump: entry.key }, body: { everyDays: null } });
      held.push(entry.keeps.title);
    }
    const byTheSchedule = entry.builds?.find((row) => row.id === entry.progress?.buildId)?.queuedBy === 'schedule';
    if (entry.progress?.kind === 'keep' && (entry.progress.status === 'queued' || byTheSchedule)) {
      await ctx.api.call('cancelDump', { params: { dump: entry.key } });
      const when = entry.progress.status === 'queued' ? 'queued before the stage' : 'queued by the schedule and under way';
      ctx.note(`build ${entry.progress.buildId} of ${entry.key}, ${when}, was cancelled: the worker's own builds read the host's newest, `
        + 'and BUILD_DUMPS_FROM=local downloads nothing');
      // The worker may have claimed it a moment before, and then stops it at its next step rather than at once.
      await untilIdle(ctx, entry.key);
    }
  }
  if (held.length) {
    ctx.note(`schedules turned off, since the dump worker's own builds download and BUILD_DUMPS_FROM=local does not: ${held.join(', ')}; `
      + 'the run gives them back when it ends');
  }
}

/**
 * Queue a keeping build of `dump` `from` the newest file or the local copy;
 * answers its id and whether it was taken rather than queued. A keeping build
 * the worker's schedule queued gives way, and one running is waited for and
 * taken unless `adopt` is false; a build of another kind (a verify, a sample)
 * keeps nothing, so it is let finish and the keeping build queued after it.
 */
async function queueKeep(ctx, dump, { adopt = true, from = 'newest' } = {}, tries = 0) {
  const again = () => queueKeep(ctx, dump, { adopt, from }, tries + 1);
  try {
    return { buildId: (await ctx.api.call('keepDump', { params: { dump }, body: { from } })).progress.buildId, adopted: false };
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 409 || tries >= 3) throw error;
    const active = (await dumpEntry(ctx, dump)).progress;
    if (!active) return again();
    if (active.kind === 'keep' && active.status === 'queued') {
      await ctx.api.call('cancelDump', { params: { dump } });
      ctx.note(`build ${active.buildId} of ${dump}, queued before the build asked for its own, was cancelled for it`);
      // The worker may have claimed it a moment before, and then stops it at its next step rather than at once.
      await untilIdle(ctx, dump);
      return again();
    }
    if (active.kind !== 'keep' || !adopt) {
      ctx.note(`a ${active.kind} build of ${dump} (${active.buildId}) was under way; the build let it finish and queued its own keeping build after it`);
      await untilIdle(ctx, dump);
      return again();
    }
    ctx.note(`build ${active.buildId} of ${dump} was already under way; the build waited for it`);
    return { buildId: active.buildId, adopted: true };
  }
}

/**
 * A keeping build of `dump`, recorded under `key`, queued and waited for to
 * its end; throws unless it succeeded. A build taken rather than queued was
 * asked for by someone else, with inputs the progress does not show (a past
 * year of readership, a build from the local copy), so it counts only if the
 * copy it left is the one the build would have asked for (`keptAsAsked`);
 * otherwise the build queues its own after it. A copy kept in place rather
 * than built (`keepFrom`) is recorded as such, and planned again on a rerun.
 */
export async function keepDump(ctx, dump, key, { adopt = true } = {}) {
  const saved = ctx.step(key);
  if (saved?.status === 'success') return saved;
  let buildId = saved?.buildId;
  let adopted = Boolean(saved?.adopted);
  let from = saved?.from ?? 'newest';
  if (buildId) {
    const entry = await dumpEntry(ctx, dump);
    const row = entry.builds.find((build) => build.id === buildId);
    if (entry.progress?.buildId !== buildId && (!row || row.status !== 'success')) buildId = undefined;
  }
  if (!buildId) {
    const plan = await planKeep(ctx, dump);
    if (plan.inPlace) {
      ctx.note(plan.inPlace);
      const inPlace = { dump, status: 'in-place', dumpDate: plan.dumpDate };
      ctx.saveStep(key, inPlace);
      return inPlace;
    }
    ({ from } = plan);
    ({ buildId, adopted } = await queueKeep(ctx, dump, { adopt, from }));
    ctx.saveStep(key, { dump, buildId, adopted, from });
  }
  let unseen = 0;
  const row = await waitUntil(ctx, `${dump} build ${buildId}`, async () => {
    const entry = await dumpEntry(ctx, dump);
    const closed = entry.builds.find((build) => build.id === buildId && CLOSED.includes(build.status));
    if (closed) return { done: closed };
    if (entry.progress?.buildId !== buildId) {
      // The answer reads the recent builds before the one under way, so a build that closes between the two is in
      // neither once: it is looked for again before it is called lost.
      if (++unseen < 3) return { progress: `build ${buildId} between under way and closed` };
      throw new Error(`Build ${buildId} of ${dump} is neither under way nor among its recent builds.`);
    }
    unseen = 0;
    const eta = entry.progress.etaSeconds ? `, about ${Math.round(entry.progress.etaSeconds / 60)} min left in this step` : '';
    return { progress: `${entry.progress.status}: ${entry.progress.message}${eta}` };
  }, { everyMs: 30 * 1000 });
  if (row.status !== 'success') throw new Error(`Build ${buildId} of ${dump} ended ${row.status}: ${row.error ?? 'no error recorded'}`);
  if (adopted) {
    if (!keptAsAsked(await dumpEntry(ctx, dump), from)) {
      const asked = from === 'local' ? 'the copy on disk' : "the host's newest dump";
      ctx.note(`build ${buildId} of ${dump}, which the build took rather than queued, did not leave the copy built from ${asked}; the build queued its own`);
      ctx.saveStep(key, null);
      return keepDump(ctx, dump, key, { adopt: false });
    }
  }
  const kept = { dump, buildId, status: 'success', dumpDate: row.dumpDate, outcome: row.outcome ?? null };
  ctx.saveStep(key, kept);
  return kept;
}

/** The dump builds, in `DUMP_ORDER`, from the host's newest dumps or the copies on disk (`BUILD_DUMPS_FROM`). */
export async function dumps(ctx) {
  const kept = [];
  for (const [index, { dump, why }] of DUMP_ORDER.entries()) {
    ctx.log(`  ${dump}: ${why}`);
    const build = await keepDump(ctx, dump, `${index + 1}:${dump}`);
    kept.push(`${dump} ${build.dumpDate ?? ''}${build.status === 'in-place' ? ' (the copy in place)' : ''}`.trim());
  }
  const unbuilt = (await ctx.api.call('dumps')).dumps.filter((entry) => entry.keeps && !entry.keeps.built).map((entry) => entry.keeps.title);
  if (unbuilt.length) ctx.note(`not built, since no run reads them: ${unbuilt.join(', ')}`);
  return `built: ${kept.join(', ')}`;
}

/**
 * The runs in the order they go: each source that runs alone, in display
 * order (World Heritage), then each pass once, started through its first
 * source (ADR-0132), whose kinds run before Art Museums and its works.
 */
export function runOrder(sources) {
  const shown = [...sources].sort((a, b) => a.display_priority - b.display_priority);
  const alone = shown.filter((source) => source.pass.length === 0).map((source) => [source.id]);
  const passes = [];
  for (const source of shown) {
    if (source.pass.length && !passes.some((pass) => pass.join() === source.pass.join())) passes.push(source.pass);
  }
  return [...alone, ...passes];
}

const lastLogId = (status) => status.logId ?? status.lastRun?.logId ?? 0;
/** The log a run must be newer than to be this attempt's: a run going now is the one a 409 makes the build wait for. */
const baselineOf = (status) => (status.running && status.logId ? status.logId - 1 : lastLogId(status));
const RAN = ['success', 'partial'];
/** Polls with no member running and none ended before the group's runs are taken as lost (a restart before any log). */
const LOST_AFTER_IDLE_POLLS = 3;
const statuses = (ctx, ids) => Promise.all(ids.map((sourceId) => ctx.api.call('syncStatus', { params: { sourceId } })));

/** How a run ended, in the log's words: the server holds `complete` for what its log row calls `success`. */
function endOf(status) {
  const ended = status.status ?? status.lastRun?.status ?? 'unknown';
  return ended === 'complete' ? 'success' : ended;
}

/** A run's log in words: a pass's member stopped before its turn has none. */
const logOf = (run) => (run.log ? `log ${run.log}` : 'no log');

/** A run's progress in a few words. */
function progressOf(status) {
  const percent = status.percent ? ` (${status.percent} %)` : '';
  return `${status.statusMessage ?? status.status ?? 'starting'}${percent}`;
}

/**
 * Whether a member's run of this attempt is over: closed at a log newer than
 * `before`, or ended without one, as a pass's member is when the pass stops
 * before its turn (`syncPass.ts`).
 */
function hasEnded(status, before) {
  if (status.running) return false;
  // A preview writes nothing to the catalogue, so a newer log of one is not the run waited for.
  if (status.dryRun || (status.lastRun?.dryRun && !status.logId)) return false;
  if (lastLogId(status) > before) return true;
  return status.kind === 'sync' && ['cancelled', 'failed'].includes(status.status) && !status.logId;
}

/**
 * Whether the steps the backend runs after a run or a pass (`afterRun.ts`)
 * have yet to start: a run held in memory that wrote a log is closed a moment
 * before they start, and only once they start does a run of the group carry
 * their `operation`. Statuses no longer held say the steps ended.
 */
function afterStepsDue(statuses) {
  const held = statuses.filter((status) => status.kind === 'sync' && status.logId && !status.running && !status.dryRun);
  return held.length > 0 && !held.some((status) => status.operation);
}

/** Whether a status is a real run of the catalogue, which the build may take for its own, rather than a preview or a picture repair. */
const isRealSync = (status) => status.kind === 'sync' && !status.dryRun;

/**
 * Whether `status` holds the source against a baseline being read. A baseline
 * is read only from the idle status, where a missing last run means the
 * source has none, or from a real run going that names its log, which the
 * build takes for its own. Every other status the backend holds is let end
 * first: a preview, a repair or a part job writes no run of the catalogue, and
 * one held after its end (a repair's for a moment after it, with no log) has
 * no last run beside it, so the source would read as never run.
 */
function holds(status) {
  if (!status.kind) return false;
  return !(status.running && isRealSync(status) && status.logId);
}

/** What holds the source, in a word. */
function whatHolds(status) {
  if (status.kind !== 'sync') return status.kind;
  if (status.dryRun) return 'preview';
  return status.logId ? 'run' : 'pass';
}

/**
 * Start the run of `members` and answer each member's baseline. A real run
 * already going is taken; a preview or a picture repair holding a member
 * writes no run of the catalogue, so it is let finish and the run started
 * after it.
 */
async function startGroup(ctx, members, byId, key) {
  for (let tries = 0; ; tries++) {
    const now = await statuses(ctx, members);
    const holder = now.find(holds);
    if (holder) {
      const what = whatHolds(holder);
      ctx.note(`a ${what} of ${byId[members[now.indexOf(holder)]].name} held the source; the build let it finish before its run`);
      await waitUntil(ctx, `${byId[members[now.indexOf(holder)]].name}'s ${what}`, async () => {
        const again = await statuses(ctx, members);
        return again.some((status) => status.running || holds(status)) ? { progress: again.map(progressOf).join('; ') } : { done: true };
      }, { everyMs: 15 * 1000 });
      continue;
    }
    const before = Object.fromEntries(now.map((status, index) => [members[index], baselineOf(status)]));
    ctx.saveStep(key, { before, started: false });
    try {
      await ctx.api.call('startSync', { params: { sourceId: members[0] }, body: {} });
      return before;
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 409 || tries >= 3) throw error;
    }
    const going = (await statuses(ctx, members)).find((status) => status.running);
    if (going && isRealSync(going)) {
      ctx.note(`a run of ${byId[members[0]].name} was already going; the build waited for it`);
      return before;
    }
  }
}

/** Start the run of `members` (one source, or a pass) and wait until each has closed a run newer than the ones before it. */
async function runGroup(ctx, members, byId) {
  const key = `run:${members.join(',')}`;
  let saved = ctx.step(key);
  if (saved?.ended) {
    if (members.every((id) => RAN.includes(saved.ended[id]?.ended))) return saved.ended;
    saved = null; // a run that failed is started again
  }
  let before = saved?.before;
  if (!saved?.started) {
    before = await startGroup(ctx, members, byId, key);
    ctx.saveStep(key, { before, started: true });
  }
  let idlePolls = 0;
  const ended = await waitUntil(ctx, members.map((id) => byId[id].name).join(', '), async () => {
    const now = await statuses(ctx, members);
    const over = now.map((status, index) => hasEnded(status, before[members[index]]));
    if (over.every(Boolean) && afterStepsDue(now)) {
      idlePolls = 0;
      return { progress: 'the runs closed; the steps after them are starting' };
    }
    if (over.every(Boolean)) return { done: { now, lost: [] } };
    // Every member of a pass reads as running from its start to its end, so none running is a pass that is over:
    // a member left at its baseline never ran, as when a restart cut the pass, and is not waited for.
    idlePolls = now.some((status) => status.running) ? 0 : idlePolls + 1;
    if (idlePolls >= LOST_AFTER_IDLE_POLLS || (idlePolls && over.some(Boolean))) {
      return { done: { now, lost: members.filter((_, index) => !over[index]) } };
    }
    return { progress: now.filter((_, index) => !over[index]).map(progressOf).join('; ') };
  }, { everyMs: 15 * 1000 });
  for (const id of ended.lost) ctx.note(`${byId[id].name} closed no run: the pass stopped before its turn, or the backend restarted under it`);
  const outcome = Object.fromEntries(ended.now.map((status, index) => [members[index], ended.lost.includes(members[index]) ? {
    log: null, ended: 'cancelled', created: null, updated: null, held: null, errors: null,
  } : {
    log: lastLogId(status) > before[members[index]] ? lastLogId(status) : null, ended: endOf(status),
    created: status.created ?? status.lastRun?.created ?? null, updated: status.updated ?? status.lastRun?.updated ?? null,
    held: status.held ?? status.lastRun?.held ?? null, errors: status.errors ?? status.lastRun?.errors ?? null,
  }]));
  ctx.saveStep(key, { before, started: true, ended: outcome });
  return outcome;
}

async function setGates(ctx, gates, requiresCuration) {
  for (const { id } of gates) await ctx.api.call('setGate', { params: { sourceId: id }, body: { requiresCuration } });
}

/**
 * Every source's run. A build in a database of its own has no curator, so with
 * `BUILD_GATE=off` each gated source's gate is cleared for the runs and set
 * back after them; `keep`, a deployment's, leaves the gates as they are
 * configured.
 */
export async function syncs(ctx) {
  const sources = await ctx.api.call('sources');
  const byId = Object.fromEntries(sources.map((source) => [source.id, source]));
  const gated = sources.filter((source) => source.requires_curation).map(({ id, name }) => ({ id, name }));
  const saved = ctx.step('gates');
  // Gates an earlier attempt cleared and did not set back are set back whatever this attempt's mode.
  const owed = saved && !saved.restored ? saved.cleared : [];
  let cleared = owed;
  const lines = [];
  try {
    if (ctx.target.gate === 'off') {
      cleared = [...owed, ...gated.filter((gate) => !owed.some((held) => held.id === gate.id))];
      ctx.saveStep('gates', { cleared, restored: false });
      await setGates(ctx, cleared, false);
      ctx.note(`curation gate cleared for the runs, since a build in a database of its own has no curator, and set back after them: ${cleared.map((g) => g.name).join(', ') || 'none was gated'}`);
    } else {
      if (owed.length) {
        await setGates(ctx, owed, true);
        ctx.saveStep('gates', { cleared: owed, restored: true });
        ctx.note(`curation gates an earlier attempt cleared were set back: ${owed.map((g) => g.name).join(', ')}`);
      }
      cleared = [];
      ctx.note(`curation gates kept as configured (BUILD_GATE=keep): ${gated.map((g) => g.name).join(', ') || 'none'} hold their arrivals for a curator`);
    }
    for (const members of runOrder(sources)) {
      const outcome = await runGroup(ctx, members, byId);
      for (const id of members) {
        const run = outcome[id];
        lines.push(`${byId[id].name} ${run.ended} (log ${run.log}: ${run.created ?? 0} created, ${run.updated ?? 0} updated, ${run.held ?? 0} held, ${run.errors ?? 0} errors)`);
        if (run.ended === 'partial') ctx.note(`${byId[id].name}'s run ${run.log} closed partial: placing what it moved did not finish, and its next run places it`);
      }
      const failed = members.filter((id) => ['failed', 'cancelled', 'unknown'].includes(outcome[id].ended));
      if (failed.length) {
        const which = failed.map((id) => `${byId[id].name} (${logOf(outcome[id])}) ended ${outcome[id].ended}`);
        throw new Error(`Run ${which.join(', ')}.`);
      }
    }
  } finally {
    if (cleared.length) {
      await setGates(ctx, cleared, true);
      ctx.saveStep('gates', { cleared, restored: true });
    }
  }
  return lines.join('; ');
}

/**
 * The jobs a source's card starts beside its runs, which the stage after the
 * runs starts in turn: each reports through the source's status under its
 * `kind` and writes no log. `takes` says whether one already going when the
 * stage asks for its own is taken for it: a picture repair is the same
 * whoever started it, while a component-items search may have been asked for
 * one site (#1429), which its status does not say.
 */
const PICTURES = {
  start: 'fixImages', kind: 'repair', key: 'pictures', label: 'pictures', what: 'picture repair', doing: 'repairing its pictures', takes: true,
};
const COMPONENT_ITEMS = {
  start: 'findComponentItems', kind: 'components', key: 'components', label: 'component items',
  what: 'component-items search', doing: "searching for its components' items", takes: false,
};

/**
 * Start `job` for `source`. The start answers 409 while anything holds the
 * source: a job of its kind going is taken where the job `takes` one, and
 * anything else (a run, the other job, a search the build cannot read the
 * scope of) is let finish first and the job started after it.
 */
async function startBeside(ctx, source, job) {
  for (let tries = 0; ; tries++) {
    try {
      await ctx.api.call(job.start, { params: { sourceId: source.id } });
      return;
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 409 || tries >= 2) throw error;
    }
    const status = await ctx.api.call('syncStatus', { params: { sourceId: source.id } });
    const same = status.running && status.kind === job.kind;
    if (same && job.takes) {
      ctx.note(`a ${job.what} of ${source.name} was already running; the build waited for it`);
      return;
    }
    if (same) {
      ctx.note(`a ${job.what} of ${source.name} was already running, for every site or for one, which its status does not say; `
        + 'the build let it finish and started its own');
    } else {
      ctx.note(`a ${status.kind ?? 'run'} of ${source.name} held the source; the build let it finish before ${job.doing}`);
    }
    await waitUntil(ctx, `${source.name}'s ${status.kind ?? 'run'}`, async () => {
      const now = await ctx.api.call('syncStatus', { params: { sourceId: source.id } });
      return now.running ? { progress: progressOf(now) } : { done: true };
    }, { everyMs: 15 * 1000 });
  }
}

/**
 * `job` for one source, started and waited for on the source's status;
 * answers how it ended and the closing sentence its status gave. A job writes
 * no log, so one whose end the status no longer holds (a restart cut it, or
 * its figures were released while the build was away) is started again
 * rather than taken for done.
 */
async function runBeside(ctx, source, job) {
  const key = `${job.key}:${source.id}`;
  const saved = ctx.step(key);
  if (saved?.ended && !['failed', 'cancelled'].includes(saved.ended)) return saved;
  let resumed = Boolean(saved?.started && !saved.ended);
  for (let attempt = 0; attempt < 3; attempt++) {
    if (!resumed) {
      await startBeside(ctx, source, job);
      ctx.saveStep(key, { started: true });
    }
    resumed = false;
    const end = await waitUntil(ctx, `${source.name} ${job.label}`, async () => {
      const status = await ctx.api.call('syncStatus', { params: { sourceId: source.id } });
      if (status.running) return { progress: status.statusMessage ?? status.status };
      return { done: status.kind === job.kind ? { ended: endOf(status), sentence: status.statusMessage ?? null } : null };
    }, { everyMs: 5000, reportEveryMs: 60 * 1000 });
    if (end === null) {
      ctx.note(`the ${job.what} of ${source.name} left no end to read: it is started again`);
      continue;
    }
    const record = { started: true, ...end };
    ctx.saveStep(key, record);
    if (['failed', 'cancelled'].includes(end.ended)) {
      const why = end.sentence ? `: ${end.sentence}` : '.';
      throw new Error(`The ${job.what} of ${source.name} ended ${end.ended}${why}`);
    }
    return record;
  }
  throw new Error(`No end of a ${job.what} of ${source.name} could be read in three attempts.`);
}

/**
 * What the runs leave to do. First the OpenStreetMap layer cut again, now
 * that the catalogue holds the items it keeps whole, which draws each
 * bridge's and street's line and each site's and square's outline and places
 * them again (`docs/tech/dumps.md` § The OpenStreetMap layer), from the
 * current planet as it stands under `BUILD_DUMPS_FROM=local`. Then *Find
 * component items* for each source that searches them (#1272), right after
 * the cut, since it ends with the hints of where a roughly placed component
 * may stand (`pointHints.ts`), two of whose sources read the layer the cut
 * just wrote, while a State Party's own table of a site's components is read
 * live from its page (`componentTables/`, #3110); the run's own step
 * (`afterRun.ts`) searches only what the run created and writes no hint. It
 * costs about eight minutes and three hundred requests to Wikidata's API, and
 * one to limesromania.ro. Then *Fix pictures* for each source
 * that repairs them, which reads neither the layer nor what the search
 * writes. The steps a run takes itself once its items are written ran with it.
 */
export async function afterRun(ctx) {
  // A cut already under way read the catalogue before the runs wrote it, so this one is the build's own.
  const layer = await keepDump(ctx, 'osm-planet', 'layer', { adopt: false });
  // Lines, outlines or markers' addresses the cut could not read are left by the worker to its next build and said in the outcome (layerBuild.ts).
  if (layer.outcome && /were not read from this layer/.test(layer.outcome)) {
    ctx.note(`the layer's build ${layer.buildId} left part of its work to the next one: ${layer.outcome}`);
  }
  const sources = await ctx.api.call('sources');
  const searched = [];
  for (const source of sources.filter((item) => item.findsComponentItems)) {
    const { ended, sentence } = await runBeside(ctx, source, COMPONENT_ITEMS);
    const found = sentence ? ` (${sentence})` : '';
    searched.push(`${source.name} ${ended}${found}`);
  }
  const repaired = [];
  for (const source of sources.filter((item) => item.repairsPictures)) {
    repaired.push(`${source.name} ${(await runBeside(ctx, source, PICTURES)).ended}`);
  }
  return `OpenStreetMap layer cut again (build ${layer.buildId}, ${layer.dumpDate ?? 'current'}); `
    + `component items: ${searched.join(', ') || 'no source searches them'}; `
    + `pictures: ${repaired.join(', ') || 'no source repairs them'}`;
}
