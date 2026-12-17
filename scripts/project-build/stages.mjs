/**
 * The stages of a build from an empty database, and the record of which of
 * them are done (#2076, ADR-0257).
 *
 * Each stage is one thing an admin used to start by hand, in the order each
 * needs the one before it. `planRun` decides what a run does from the record
 * and what was asked: every stage not finished yet, in order, so a rerun
 * resumes after the last finished one; or the named stages alone; or, from a
 * stage named to start from, that stage and every later one, finished or not.
 *
 * The record is a JSON file beside the build's stack (`.build/<project>/`),
 * written whole after every change, so a killed run loses at most the step it
 * was on. It names the database it was kept for by Postgres's system
 * identifier, which a new volume changes, and its name: the record of a volume
 * this run made again is set aside rather than read as this one's, and a
 * volume the record does not name, or a database of its volume it does not
 * name, is refused (`recordFor`).
 */

import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { heldSchedules } from './schedules.mjs';

/** The stages, in the order a build runs them. */
export const STAGES = [
  { name: 'schema', says: 'the schema from db/init/, with the migration ledger recorded as its baseline' },
  { name: 'gadm', says: "GADM's divisions loaded, and the geometry of every level above the leaves computed" },
  { name: 'world-view', says: 'the base-layer world view imported from the divisions and matched to them' },
  { name: 'geometry', says: "the base-layer world view's region geometries, computed in the dump worker" },
  { name: 'attributions', says: "each base-layer leaf's country under GADM's point of view" },
  { name: 'dumps', says: 'the copies the runs read, built from their dumps in the order each needs' },
  { name: 'readers', says: 'every source whose questions the local Wikidata subset answers, switched to read it' },
  { name: 'syncs', says: 'every source run: World Heritage first, then the pass of the place kinds and the museums' },
  { name: 'after-run', says: "the OpenStreetMap layer cut again for the catalogue's items, the components' items searched, and the pictures repaired" },
];

const NAMES = STAGES.map((stage) => stage.name);

/** A comma-separated list of stage names, in the build's order; throws naming an unknown one. */
export function parseStageList(text) {
  const named = text.split(',').map((name) => name.trim()).filter(Boolean);
  const unknown = named.filter((name) => !NAMES.includes(name));
  if (unknown.length) throw new Error(`Unknown stage ${unknown.join(', ')}: the stages are ${NAMES.join(', ')}.`);
  if (!named.length) throw new Error(`No stage named: the stages are ${NAMES.join(', ')}.`);
  return NAMES.filter((name) => named.includes(name));
}

/**
 * What a run does: the stages it runs, in order, and each one it leaves with
 * why. `named` restricts the run to those stages (null: every stage); `from`
 * starts it at that stage, which runs again with every later one even when the
 * record says they are finished. A stage passed over by an earlier `--from`
 * stands as finished: the operator kept what it left.
 */
export function planRun({ record, named = null, from = null }) {
  const selected = named ?? NAMES;
  if (from && !selected.includes(from)) {
    throw new Error(`--from ${from} names a stage this run does not include (${selected.join(', ')}).`);
  }
  const start = from ? selected.indexOf(from) : 0;
  const run = [];
  const skip = [];
  selected.forEach((name, index) => {
    const entry = record.stages[name];
    if (index < start) skip.push({ name, why: `before ${from}` });
    else if (entry?.status === 'finished' && !from) skip.push({ name, why: `finished ${entry.finishedAt}` });
    else if (entry?.status === 'passed' && !from) skip.push({ name, why: `passed over by --from ${entry.by} ${entry.passedAt}` });
    else run.push(name);
  });
  return { run, skip };
}

/**
 * Record the stages a `--from` run leaves before its start that are not
 * finished as passed over: starting later is the operator's word that what
 * they left is kept, so a later run without `--from` does not run them again
 * (and, for the world view, refuse the view it was told to keep).
 */
export function passOver(record, plan, from, now) {
  for (const { name, why } of plan.skip) {
    const entry = record.stages[name];
    if (!from || why !== `before ${from}` || ['finished', 'passed'].includes(entry?.status)) continue;
    record.stages[name] = { ...entry, steps: entry?.steps ?? {}, notes: entry?.notes ?? [], status: 'passed', passedAt: now, by: from };
  }
}

/** An empty record for the build of `project`. */
export function newRecord(project) {
  return { version: 1, project, database: null, stages: {} };
}

/** The record at `path`, or a new one where there is none. */
export function loadRecord(path, project) {
  if (!existsSync(path)) return newRecord(project);
  const record = JSON.parse(readFileSync(path, 'utf8'));
  const isMap = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
  if (!isMap(record) || record.version !== 1 || record.project !== project || !isMap(record.stages)) {
    throw new Error(`${path} is not a build record of ${project}; move it away to start a new one.`);
  }
  return record;
}

/** Write the record whole, through a file beside it, so a killed run never leaves half of one. */
export function saveRecord(path, record) {
  writeFileSync(`${path}.next`, `${JSON.stringify(record, null, 2)}\n`, { mode: 0o600 });
  renameSync(`${path}.next`, path);
}

/**
 * The record for the database `bound` names, by its cluster's system
 * identifier and its own name: the one held, when it was kept for that
 * database, or is empty and kept for none yet. A record of the same volume
 * that names another of its databases is `refused` as `renamed`: the stack's
 * database name changed, and its stages happened in the database it names. A
 * volume that was there before this run and that the record does not name is
 * `refused` as `unknown`: a run this record does not know made it, as a first
 * start that stopped inside db/init leaves one, so its database cannot be
 * shown whole. Otherwise this run made the volume, and the record answered is
 * a new one, with `setAside` true, since none of the stages the old one holds
 * happened in this database (the volume was made again, or the record names
 * none at all). A first start whose db/init fails stops the command before
 * any record is written, so the next run meets the volume it left as unknown.
 */
export function recordFor(record, bound, { volumeExisted }) {
  const held = record.database;
  if (held?.systemIdentifier === bound.systemIdentifier) {
    return held.name === bound.name ? { record, setAside: false } : { refused: 'renamed' };
  }
  if (volumeExisted) return { refused: 'unknown' };
  if (!record.database && Object.keys(record.stages).length === 0) return { record: { ...record, database: bound }, setAside: false };
  return { record: { ...newRecord(record.project), database: bound }, setAside: true };
}

/**
 * The record at `recordPath`, held to the database the stack starts: bound to
 * it before any stage saves a step, so no step is ever kept unbound. Whether
 * the volume was there is read before the database starts, since starting it
 * makes one.
 */
export async function recordOfThisDatabase(recordPath, { project, database }, commands) {
  const record = loadRecord(recordPath, project);
  const volumeExisted = await commands.databaseVolumeExists();
  await commands.upDatabase();
  const held = recordFor(record, { systemIdentifier: await commands.systemIdentifier(), name: database }, { volumeExisted });
  if (held.refused === 'renamed') {
    throw new Error(`The build record of the stack ${project} was kept for the database ${record.database.name}, and BUILD_DB_NAME `
      + `now names ${database} in the same volume: set BUILD_DB_NAME back to ${record.database.name}, or remove the volume with `
      + '--destroy and run the command again.');
  }
  if (held.refused) {
    throw new Error(`The stack ${project} has a database volume that its build record does not name (a first start may have `
      + 'stopped part-way through db/init): remove it with --destroy and run the command again.');
  }
  if (held.setAside) {
    const aside = `${recordPath}.${new Date().toISOString().replace(/[:.]/g, '-')}`;
    renameSync(recordPath, aside);
    console.log(`The record is not of this database (made again since, or never named in it): it is set aside as ${aside}.`);
  }
  saveRecord(recordPath, held.record);
  return held.record;
}

/**
 * A stage's entry as it starts: its steps kept when it runs again after a
 * failure, cleared when it ran to the end before or is started afresh
 * (`--from`). Two steps name what the database holds and are kept whatever
 * the start: curation gates cleared and not yet set back, since the record is
 * all that says which ones to set back, and the world view the build imported,
 * which a rerun keeps rather than import a second.
 */
export function startedStage(previous, now, { fresh = false } = {}) {
  const held = previous?.steps ?? {};
  const owed = {
    ...(held.gates?.restored === false ? { gates: held.gates } : {}),
    ...(held.import?.worldViewId ? { import: held.import } : {}),
  };
  const kept = !fresh && previous && previous.status !== 'finished' ? previous.steps ?? {} : {};
  const steps = { ...kept, ...owed };
  return { status: 'running', startedAt: now, finishedAt: null, outcome: null, error: null, notes: [], steps };
}

/** How a stage's entry stands, in a line. */
function stateOf(entry) {
  if (!entry) return 'not run';
  if (entry.status === 'finished') return entry.outcome ? `finished ${entry.finishedAt}: ${entry.outcome}` : `finished ${entry.finishedAt}`;
  if (entry.status === 'failed') return `failed ${entry.finishedAt}: ${entry.error}`;
  if (entry.status === 'passed') return `passed over by --from ${entry.by} ${entry.passedAt}: what it left is kept`;
  return `started ${entry.startedAt}, not finished`;
}

/** The lines `--status` prints: each stage, what it does, and how it stands. */
export function statusLines(record) {
  const lines = STAGES.map(({ name, says }) => {
    const entry = record.stages[name];
    const state = stateOf(entry);
    const notes = (entry?.notes ?? []).map((note) => `      note: ${note}`);
    return [`  ${name.padEnd(12)} ${says}`, `      ${state}`, ...notes].join('\n');
  });
  const held = heldSchedules(record);
  return held.length ? [...lines, `  Schedules held, given back when the build ends: ${held.join(', ')}`] : lines;
}
