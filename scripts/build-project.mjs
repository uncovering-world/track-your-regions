#!/usr/bin/env node
/**
 * One command builds the project from an empty database, stage by stage
 * (#2076, ADR-0257; `docs/tech/first-run-setup.md` § Building the project in
 * one command).
 *
 *   npm run build:project [-- --stages a,b] [--from STAGE] [--status] [--down] [--destroy]
 *
 * The stages are `STAGES` in `project-build/stages.mjs`. Each one starts what an admin
 * would start, through the existing scripts and the admin API, and none is
 * reimplemented here. The build runs in a Compose project of its own
 * (`project-build/stack.mjs`), records each stage in `.build/<project>/stages.json`,
 * and a rerun resumes after the last finished stage. `--stages` (or
 * `BUILD_STAGES`, which a deployment sets so a fresh stack fills itself on its
 * first start) names the stages to run; `--from` starts at a stage and runs it
 * and every later one again.
 */

import { mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { AdminApi, waitForHealth } from './project-build/api.mjs';
import { afterRun, dumps, holdSchedules, syncs } from './project-build/runs.mjs';
import { takeLock } from './project-build/lock.mjs';
import { giveBackSchedules, heldSchedules, holdSchedule } from './project-build/schedules.mjs';
import { buildTarget, prepareStack, stackCommands } from './project-build/stack.mjs';
import {
  loadRecord, parseStageList, passOver, planRun, recordOfThisDatabase, saveRecord, startedStage, statusLines, STAGES,
} from './project-build/stages.mjs';
import { attributions, geometry, gadm, readers, schema, worldView } from './project-build/steps.mjs';

const RUNS = {
  schema, gadm, 'world-view': worldView, geometry, attributions, dumps, readers, syncs, 'after-run': afterRun,
};

/** The stages that need the backend and the dump worker up; the first two need the database alone. */
const NEEDS_APP = new Set(['world-view', 'geometry', 'attributions', 'dumps', 'readers', 'syncs', 'after-run']);
// The stages that build or read the copies: each holds their schedules from its start, so a
// self-queued update never swaps a copy under them, a resumed run's first stage included.
const HOLDS = new Set(['dumps', 'readers', 'syncs', 'after-run']);

const USAGE = `Usage: npm run build:project -- [--stages a,b,...] [--from STAGE] [--status] [--down] [--destroy]

Stages, in order: ${STAGES.map((stage) => stage.name).join(', ')}.
The stack is read from BUILD_PROJECT (tyr-build), BUILD_DB_PORT (55532), BUILD_BACKEND_PORT (5401),
BUILD_DATA_DIR (.build/<project>/data), BUILD_DB_NAME, BUILD_DB_PASSWORD, BUILD_GATE (off | keep),
BUILD_DUMPS_FROM (newest | local: the copies on disk, downloading nothing),
BUILD_GADM_CONTINENT (a sample of one continent) and BUILD_STAGES (the stages to run).`;

function parseArgs(argv) {
  const options = { stages: null, from: null, action: 'build' };
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === '--stages') options.stages = argv[++index] ?? '';
    else if (arg === '--from') options.from = argv[++index] ?? '';
    else if (['--status', '--down', '--destroy', '--help'].includes(arg)) options.action = arg.slice(2);
    else throw new Error(`Unknown argument ${arg}.\n${USAGE}`);
  }
  if (options.from !== null) {
    const named = parseStageList(options.from);
    if (named.length !== 1) throw new Error(`--from names one stage, not ${named.join(', ')}.`);
    [options.from] = named;
  }
  return options;
}

/** One build of a project at a time (`project-build/lock.mjs`). */
function lock(stateDir) {
  // Beside the state directory, never in it, so --destroy removes the directory while it still holds the lock.
  return takeLock(`${stateDir}.lock`);
}

function contextFor(target, commands, record, recordPath, name) {
  const entry = record.stages[name];
  const save = () => saveRecord(recordPath, record);
  const api = new AdminApi({ base: `http://localhost:${target.backendPort}`, mintToken: commands.mintToken, sleep });
  return {
    api, commands, target, sleep, clock: Date.now,
    log: (line) => console.log(line),
    step: (key) => entry.steps[key],
    saveStep: (key, data) => { entry.steps[key] = data; save(); },
    note: (text) => { entry.notes.push(text); save(); console.log(`  note: ${text}`); },
    holdSchedule: (dump, everyDays, title) => { holdSchedule(record, dump, everyDays, title); save(); },
  };
}

/** The stages asked for: `--stages`, else `BUILD_STAGES`, else every one (null). */
function stagesNamed(options) {
  if (options.stages !== null) return parseStageList(options.stages);
  return process.env.BUILD_STAGES ? parseStageList(process.env.BUILD_STAGES) : null;
}

/** Run one stage and record how it ended; answers whether it finished. */
async function runStage(name, { target, commands, record, recordPath, fresh, appUp }) {
  console.log(`\n▶ ${name}: ${STAGES.find((stage) => stage.name === name).says}`);
  record.stages[name] = startedStage(record.stages[name], new Date().toISOString(), { fresh });
  saveRecord(recordPath, record);
  try {
    if (NEEDS_APP.has(name)) await appUp();
    const ctx = contextFor(target, commands, record, recordPath, name);
    if (HOLDS.has(name)) await holdSchedules(ctx);
    const outcome = await RUNS[name](ctx);
    Object.assign(record.stages[name], { status: 'finished', finishedAt: new Date().toISOString(), outcome });
    saveRecord(recordPath, record);
    console.log(`✔ ${name}: ${outcome}`);
    return true;
  } catch (error) {
    Object.assign(record.stages[name], { status: 'failed', finishedAt: new Date().toISOString(), error: error.message });
    saveRecord(recordPath, record);
    console.error(`✘ ${name}: ${error.message}\nRun the command again to resume from ${name}; its finished steps are kept.`);
    return false;
  }
}

async function build(target, commands, options) {
  const recordPath = join(target.stateDir, 'stages.json');
  const record = await recordOfThisDatabase(recordPath, target, commands);
  const plan = planRun({ record, named: stagesNamed(options), from: options.from });
  for (const { name, why } of plan.skip) console.log(`- ${name}: skipped (${why})`);
  passOver(record, plan, options.from, new Date().toISOString());
  saveRecord(recordPath, record);
  let up = false;
  const appUp = async () => {
    if (up) return;
    await commands.upApp();
    await waitForHealth({ base: `http://localhost:${target.backendPort}`, sleep });
    up = true;
  };
  let code = 1;
  try {
    let finished = true;
    for (const name of plan.run) {
      if (!await runStage(name, { target, commands, record, recordPath, fresh: options.from !== null, appUp })) {
        finished = false;
        break;
      }
    }
    if (finished) console.log(plan.run.length ? '\nThe build is done.' : '\nNothing to run: every stage asked for is finished.');
    code = finished ? 0 : 1;
  } finally {
    // Also when a stage's record could not be written and runStage threw: the code stays 1 then.
    if (!await giveBack(target, commands, record, () => saveRecord(recordPath, record), appUp)) code = 1;
  }
  return code;
}

/**
 * Give back the schedules the run held (`schedules.mjs`), whether its stages
 * finished or one failed: a resumed run holds them again at its first stage
 * that reads the copies. Answers whether none is left held.
 */
async function giveBack(target, commands, record, save, appUp) {
  if (heldSchedules(record).length === 0) return true;
  try {
    await appUp();
    const api = new AdminApi({ base: `http://localhost:${target.backendPort}`, mintToken: commands.mintToken, sleep });
    const { given, failed, unsaved } = await giveBackSchedules(api, record, save);
    if (given.length) console.log(`Schedules given back: ${given.join(', ')}.`);
    // A record left unwritten still names them, and the next run finds them on and lets them go.
    if (unsaved) console.error(`The build's record could not be written after the give-back: ${unsaved}`);
    if (failed.length === 0 && !unsaved) return true;
    if (failed.length) console.error(`Schedules still held, given back by the next run or in the admin panel: ${failed.join('; ')}`);
  } catch (error) {
    console.error(`Schedules still held, given back by the next run or in the admin panel: ${heldSchedules(record).join(', ')} (${error.message})`);
  }
  return false;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.action === 'help') {
    console.log(USAGE);
    return 0;
  }
  const root = dirname(dirname(fileURLToPath(import.meta.url)));
  const target = buildTarget(process.env, root);
  if (options.action === 'status') {
    // Read without the lock: the record is written whole through a rename, and a long build is when it is read.
    console.log(`Build ${target.project} (${join(target.stateDir, 'stages.json')}):`);
    console.log(statusLines(loadRecord(join(target.stateDir, 'stages.json'), target.project)).join('\n'));
    return 0;
  }
  mkdirSync(target.stateDir, { recursive: true });
  const unlock = lock(target.stateDir);
  try {
    const commands = stackCommands(target, prepareStack(target));
    if (options.action === 'down') {
      await commands.compose('Stopping the build stack', ['down']);
      return 0;
    }
    if (options.action === 'destroy') {
      await commands.compose('Removing the build stack and its database', ['down', '--volumes', '--remove-orphans']);
      rmSync(target.stateDir, { recursive: true, force: true });
      console.log(`Removed the stack ${target.project}, its database volume and ${target.stateDir}.`);
      return 0;
    }
    return await build(target, commands, options);
  } finally {
    unlock();
  }
}

main().then((code) => process.exit(code), (error) => {
  console.error(error.message);
  process.exit(1);
});
