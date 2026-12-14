/**
 * The stages up to the dumps (#2076, ADR-0257): the schema, GADM, the
 * base-layer world view with its geometry and its countries, and, once the
 * dumps are built, the switch of the sources to the subset. Each runs an
 * existing command or calls the admin API, and reimplements nothing.
 *
 * A stage receives the build's context (`build-project.mjs`): `api` (an
 * `AdminApi`), `commands` (the stack's, `stack.mjs`), `target`, `log`,
 * `sleep`, `clock`, and its own record: `step(key)` reads what it saved,
 * `saveStep(key, data)` saves it at once, `note(text)` adds a line the record
 * and `--status` keep. It answers its outcome in a line.
 */

import { ApiError } from './api.mjs';

/** The base layer's depth: roots, countries and their first subdivisions (`docs/tech/world-views.md` § Base Layer Import). */
export const BASE_LAYER_DEPTH = 2;
export const BASE_LAYER_NAME = 'Administrative';

/**
 * Ask `check` every `everyMs` until it answers `{ done }`, and answer that;
 * `{ progress }` is printed at most every `reportEveryMs`, so a wait of hours
 * says how it stands without a line every few seconds.
 */
export async function waitUntil(ctx, what, check, { everyMs, reportEveryMs = 5 * 60 * 1000 }) {
  let reported = -Infinity;
  for (;;) {
    const answer = await check();
    if ('done' in answer) return answer.done;
    if (ctx.clock() - reported >= reportEveryMs) {
      ctx.log(`  ${what}: ${answer.progress}`);
      reported = ctx.clock();
    }
    await ctx.sleep(everyMs);
  }
}

/** The schema: the database created from db/init/, then the migration ledger recorded as its baseline (ADR-0041). */
export async function schema(ctx) {
  await ctx.commands.upDatabase();
  await ctx.commands.script('Recording the migration ledger', 'scripts/db-migrate.sh', ['baseline', '--only-if-empty']);
  return 'database created from db/init/, migration ledger recorded as its baseline';
}

/** GADM's load and the geometry of every level above the leaves (`npm run db:load-gadm`); one continent for a sample. */
export async function gadm(ctx) {
  const { continent } = ctx.target;
  // The loader refuses a database that holds divisions and cannot resume a load, so one an earlier attempt left part-way
  // is named here with the way out the build has.
  const held = await ctx.commands.divisionCount();
  if (held > 0) {
    throw new Error(`This database holds ${held} divisions from an earlier attempt at GADM's load, which cannot be resumed: `
      + 'remove the stack with --destroy and run the command again.');
  }
  await ctx.commands.script('Loading GADM', 'scripts/db-cli.sh', ['load-gadm', ...(continent ? ['--continent', continent] : [])]);
  if (continent) ctx.note(`a sample: GADM's ${continent} only, not the world (BUILD_GADM_CONTINENT)`);
  return continent ? `GADM loaded: ${continent} only` : 'GADM loaded, every level with its geometry';
}

/** The base-layer world view the stages after this one work on: the oldest, as `border_ask_world_view()` reads it. */
export async function baseLayerViewId(ctx) {
  const status = await ctx.api.call('importStatus');
  const views = status.importedWorldViews.filter((view) => view.sourceType.startsWith('base_layer'));
  if (!views.length) throw new Error('No base-layer world view is in the database: the world-view stage imports it.');
  return Math.min(...views.map((view) => view.id));
}

async function startImport(ctx) {
  let status = await ctx.api.call('importStatus');
  if (status.running) {
    // The status does not say what a running import makes, so one the build did not start is let finish, never taken for its own.
    ctx.note(`an import the build did not start (${status.operationId}) was running; the build waited for it to end before starting its own`);
    status = await waitUntil(ctx, `import ${status.operationId}`, async () => {
      const now = await ctx.api.call('importStatus');
      return now.running ? { progress: now.statusMessage ?? now.status } : { done: now };
    }, { everyMs: 5000, reportEveryMs: 60 * 1000 });
  }
  const existing = status.importedWorldViews.find((view) => view.sourceType.startsWith('base_layer'));
  if (existing) {
    throw new Error(`World view ${existing.id} (${existing.name}) is a base-layer view this build did not record importing. `
      + 'Delete it in the admin panel and run the stage again, or start from the geometry stage to keep it.');
  }
  const label = ctx.target.continent ? `GADM 4.1, ${ctx.target.continent} only` : 'GADM 4.1';
  const started = await ctx.api.call('baseLayerImport', { body: { name: BASE_LAYER_NAME, providerLabel: label, maxDepth: BASE_LAYER_DEPTH } });
  return started.operationId;
}

/** The base-layer world view: imported from the divisions to `BASE_LAYER_DEPTH` and matched under its policy, as the panel's import does. */
export async function worldView(ctx) {
  const saved = ctx.step('import');
  if (saved?.worldViewId) {
    const { importedWorldViews } = await ctx.api.call('importStatus');
    if (importedWorldViews.some((view) => view.id === saved.worldViewId)) {
      ctx.note(`world view ${saved.worldViewId}, which this build imported, is kept: delete it in the admin panel to import it again`);
      return `world view ${saved.worldViewId} (${BASE_LAYER_NAME}) kept`;
    }
  }
  let operationId = saved?.worldViewId ? null : saved?.operationId;
  if (!operationId) {
    operationId = await startImport(ctx);
    ctx.saveStep('import', { operationId });
  }
  const ended = await waitUntil(ctx, 'base-layer import', async () => {
    const status = await ctx.api.call('importStatus');
    if (status.operationId !== operationId) {
      // The backend keeps an import's figures a few minutes after it ends, or lost them in a restart: the view it left is not known whole.
      ctx.saveStep('import', null);
      throw new Error(`The backend no longer knows import ${operationId}, which ended or was cut by a restart while the build was away. `
        + 'If its world view is whole, run the build again with --from geometry to keep it; otherwise delete it in the admin panel and run this stage again.');
    }
    return status.running ? { progress: status.statusMessage ?? status.status } : { done: status };
  }, { everyMs: 5000, reportEveryMs: 60 * 1000 });
  if (ended.status !== 'complete') {
    // Forgotten, so a rerun after the view is deleted imports again rather than read this import's end once more.
    ctx.saveStep('import', null);
    throw new Error(`The base-layer import ended ${ended.status}: ${ended.statusMessage ?? 'no message'}. `
      + 'Delete the view it left in the admin panel, if any, and run this stage again.');
  }
  // An import's id is a counter a backend restart starts again. The build starts one only where no base-layer view is,
  // so the import it waited for is its own only if the one base-layer view now is the view that import reports.
  const bases = ended.importedWorldViews.filter((view) => view.sourceType.startsWith('base_layer'));
  if (bases.length !== 1 || bases[0].id !== ended.worldViewId) {
    ctx.saveStep('import', null);
    throw new Error(`Import ${operationId} reports world view ${ended.worldViewId ?? 'none'}, and the base-layer views are `
      + `${bases.map((view) => view.id).join(', ') || 'none'}: the backend restarted and gave the build's import id to another import. `
      + 'Delete the base-layer views the build did not finish in the admin panel and run this stage again.');
  }
  ctx.saveStep('import', { operationId, worldViewId: ended.worldViewId });
  if (ended.matchedRegions !== ended.totalRegions) {
    ctx.note(`${ended.totalRegions - ended.matchedRegions} of ${ended.totalRegions} regions were left for the match review`);
  }
  return `world view ${ended.worldViewId} (${BASE_LAYER_NAME}): ${ended.createdRegions} regions, ${ended.matchedRegions} matched`;
}

/**
 * What the build asks the computation for. No snap: over GADM's outlines it moves vertices by at most 0.001° and the gaps
 * it would close end as holes the cleaning step removes, while it takes nearly all of a parent's time (India 636 s of
 * 647). Every region again: a resume computes the whole view one way, never beside an interrupted run's snapped regions.
 */
const GEOMETRY_QUERY = { skipSnapping: 'true', force: 'true' };

const regions = (count) => `${count} region${count === 1 ? '' : 's'}`;

/** Wait for the world view's computation, queued or running, to end, and answer its status. */
function computationEnd(ctx, params) {
  return waitUntil(ctx, 'geometry computation', async () => {
    const status = await ctx.api.call('computationStatus', { params });
    return status.running ? { progress: `${status.progress ?? 0} of ${status.total ?? '?'}: ${status.status ?? ''}` } : { done: status };
  }, { everyMs: 5000, reportEveryMs: 60 * 1000 });
}

/**
 * Start the build's own computation. One already running was asked by someone else, or by an earlier build, with a snap
 * or without, and its status does not say which: the build waits for it to end and starts its own after it.
 */
async function startComputation(ctx, worldViewId, params) {
  for (;;) {
    try {
      return await ctx.api.call('computeGeometries', { params, query: GEOMETRY_QUERY });
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 409) throw error;
    }
    ctx.note(`a computation of world view ${worldViewId} was already running; the build waited for it to end and started its own`);
    await computationEnd(ctx, params);
  }
}

/** The base-layer world view's region geometries, computed by the dump worker (ADR-0122), and checked complete. */
export async function geometry(ctx) {
  const worldViewId = await baseLayerViewId(ctx);
  const params = { worldViewId };
  const started = await startComputation(ctx, worldViewId, params);
  // Nothing to compute: a status the backend still holds is an earlier computation's, never this one's.
  if (!started.started) {
    ctx.note(started.message);
  } else {
    const ended = await computationEnd(ctx, params);
    if (ended.status && ended.status !== 'Complete') throw new Error(`The computation of world view ${worldViewId} ended: ${ended.status}`);
    // A region whose computation failed keeps the geometry it held before, which the check below would take for this one's.
    if (ended.errors) {
      throw new Error(`The computation of world view ${worldViewId} failed on ${regions(ended.errors)}; the dump worker's log names them. Run the stage again.`);
    }
  }
  const held = await ctx.api.call('geometryStatus', { params });
  if (held.withGeom < held.total) {
    throw new Error(`${held.total - held.withGeom} of ${held.total} regions of world view ${worldViewId} have no geometry after the computation.`);
  }
  return `world view ${worldViewId}: ${held.withGeom} of ${held.total} regions with geometry`;
}

/** Each base-layer leaf's country under GADM's point of view (`npm run db:gadm-attributions`), after the view exists. */
export async function attributions(ctx) {
  await baseLayerViewId(ctx);
  await ctx.commands.script("Writing the leaves' countries", 'scripts/db-cli.sh', ['gadm-attributions']);
  return "GADM's attributions written for the base-layer leaves; the loader's output names any leaf it left without one";
}

/** Every source whose questions the subset answers, switched to read it (#1459); the subset must be in place. */
export async function readers(ctx) {
  const { dumps } = await ctx.api.call('dumps');
  const built = dumps.find((dump) => dump.key === 'wikidata-entities')?.keeps?.built;
  if (!built) throw new Error('No local Wikidata subset is in place: the dumps stage builds it, and a source switched to it would have nothing to read.');
  const switched = [];
  for (const source of await ctx.api.call('sources')) {
    if (!source.subsetReady || source.wikidataReader === 'subset') continue;
    await ctx.api.call('setReader', { params: { sourceId: source.id }, body: { reader: 'subset' } });
    switched.push(source.name);
  }
  return switched.length
    ? `switched to the subset of ${built.dumpDate}: ${switched.join(', ')}`
    : `every source the subset answers already reads it (${built.dumpDate})`;
}
