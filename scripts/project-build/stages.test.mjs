import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  loadRecord, newRecord, parseStageList, passOver, planRun, recordFor, recordOfThisDatabase, saveRecord, startedStage, statusLines,
  STAGES,
} from './stages.mjs';

const finished = (...names) => ({
  ...newRecord('tyr-build'),
  stages: Object.fromEntries(names.map((name) => [name, { status: 'finished', finishedAt: '2026-12-13T10:00:00Z', steps: {} }])),
});

describe('the stages', () => {
  it('run in the order each needs the one before: the base layer before the dumps, the subset before the readers, the runs before what follows them', () => {
    expect(STAGES.map((stage) => stage.name)).toEqual([
      'schema', 'gadm', 'world-view', 'geometry', 'attributions', 'dumps', 'readers', 'syncs', 'after-run',
    ]);
  });

  it('are named in the build order whatever order they are listed in, and an unknown one is refused by name', () => {
    expect(parseStageList('syncs, schema,gadm')).toEqual(['schema', 'gadm', 'syncs']);
    expect(() => parseStageList('schema,refill')).toThrow(/Unknown stage refill/);
    expect(() => parseStageList(' , ')).toThrow(/No stage named/);
  });
});

describe('planRun', () => {
  it('runs every stage on a new record', () => {
    expect(planRun({ record: newRecord('tyr-build') }).run).toHaveLength(STAGES.length);
  });

  it('resumes after the last finished stage, and starts again a stage that failed', () => {
    const record = finished('schema', 'gadm');
    record.stages['world-view'] = { status: 'failed', steps: { import: { operationId: 'wv-import-1' } } };
    const plan = planRun({ record });
    expect(plan.run[0]).toBe('world-view');
    expect(plan.skip.map((stage) => stage.name)).toEqual(['schema', 'gadm']);
  });

  it('runs the named stages alone, and only those not finished', () => {
    expect(planRun({ record: finished('schema'), named: ['schema', 'gadm', 'world-view'] }).run).toEqual(['gadm', 'world-view']);
  });

  it('from a stage, runs it and every later one again, finished or not, and none before it', () => {
    const plan = planRun({ record: finished('schema', 'gadm', 'world-view', 'geometry'), from: 'world-view' });
    expect(plan.run).toEqual(['world-view', 'geometry', 'attributions', 'dumps', 'readers', 'syncs', 'after-run']);
    expect(plan.skip).toEqual([{ name: 'schema', why: 'before world-view' }, { name: 'gadm', why: 'before world-view' }]);
  });

  it('refuses to start from a stage the named ones leave out', () => {
    expect(() => planRun({ record: newRecord('tyr-build'), named: ['schema'], from: 'gadm' })).toThrow(/does not include/);
  });
});

describe('startedStage', () => {
  it('keeps the steps of a stage that stopped, so its finished builds are not started again', () => {
    expect(startedStage({ status: 'failed', steps: { '1:wikidata-entities': { status: 'success' } } }, 'now').steps)
      .toEqual({ '1:wikidata-entities': { status: 'success' } });
  });

  it('clears the steps of a stage that finished, which runs again from its start', () => {
    expect(startedStage({ status: 'finished', steps: { layer: { status: 'success' } } }, 'now').steps).toEqual({});
  });

  it('clears the steps of a stage started afresh, but keeps the gates it cleared and has not set back', () => {
    const gates = { cleared: [{ id: 4, name: 'Places of worship' }], restored: false };
    const previous = { status: 'running', steps: { gates, 'run:1': { started: true } } };
    expect(startedStage(previous, 'now', { fresh: true }).steps).toEqual({ gates });
    expect(startedStage({ status: 'running', steps: { gates: { ...gates, restored: true } } }, 'now', { fresh: true }).steps).toEqual({});
  });

  it('keeps the world view the build imported, whatever the start', () => {
    const imported = { operationId: 'wv-import-1', worldViewId: 9 };
    expect(startedStage({ status: 'finished', steps: { import: imported } }, 'now', { fresh: true }).steps).toEqual({ import: imported });
    expect(startedStage({ status: 'failed', steps: { import: { operationId: 'wv-import-2' } } }, 'now', { fresh: true }).steps).toEqual({});
  });
});

describe('passOver', () => {
  it('records a stage a --from run starts after as passed over, and a later run without --from leaves it, as it leaves a finished one', () => {
    const record = finished('schema', 'gadm');
    record.stages['world-view'] = { status: 'failed', finishedAt: '2026-12-13T11:00:00Z', error: 'World view 2 is a base-layer view', steps: {}, notes: [] };
    const from = planRun({ record, from: 'geometry' });
    passOver(record, from, 'geometry', '2026-12-13T12:00:00Z');
    expect(record.stages.schema.status).toBe('finished');
    expect(record.stages['world-view']).toMatchObject({ status: 'passed', by: 'geometry', passedAt: '2026-12-13T12:00:00Z' });
    expect(statusLines(record).join('\n')).toMatch(/passed over by --from geometry 2026-12-13T12:00:00Z: what it left is kept/);
    const later = planRun({ record });
    expect(later.skip.map((stage) => stage.name)).toEqual(['schema', 'gadm', 'world-view']);
    expect(later.run[0]).toBe('geometry');
    expect(planRun({ record, from: 'world-view' }).run[0]).toBe('world-view');
  });

  it('passes nothing over on a run without --from', () => {
    const record = finished('schema');
    passOver(record, planRun({ record }), null, '2026-12-13T12:00:00Z');
    expect(Object.keys(record.stages)).toEqual(['schema']);
  });
});

describe('recordFor', () => {
  const made = { volumeExisted: false };
  const existed = { volumeExisted: true };

  it('names the database a new record is kept for, and keeps a record of the same one', () => {
    const bound = { systemIdentifier: '7400', name: 'track_regions' };
    const { record, setAside } = recordFor(newRecord('tyr-build'), bound, made);
    expect(setAside).toBe(false);
    expect(record.database).toEqual(bound);
    const held = { ...finished('schema'), database: bound };
    expect(recordFor(held, { ...bound }, existed)).toEqual({ record: held, setAside: false });
  });

  it('refuses the record of another database of the same volume, whose identifier is the same, since the name changed rather than the volume', () => {
    const held = { ...finished('schema'), database: { systemIdentifier: '7400', name: 'track_regions' } };
    expect(recordFor(held, { systemIdentifier: '7400', name: 'postgres' }, existed)).toEqual({ refused: 'renamed' });
  });

  it('sets aside a record that holds stages but names no database, since they cannot be shown to have happened in this one', () => {
    const { record, setAside } = recordFor(finished('schema', 'dumps'), { systemIdentifier: '7400', name: 'track_regions' }, made);
    expect(setAside).toBe(true);
    expect(record.stages).toEqual({});
  });

  it('sets aside the record of a database made again, whose stages never happened in this one', () => {
    const held = { ...finished('schema', 'gadm'), database: { systemIdentifier: '7400', name: 'track_regions' } };
    const { record, setAside } = recordFor(held, { systemIdentifier: '7999', name: 'track_regions' }, made);
    expect(setAside).toBe(true);
    expect(record.stages).toEqual({});
    expect(record.database).toEqual({ systemIdentifier: '7999', name: 'track_regions' });
  });
});

describe('recordOfThisDatabase', () => {
  let dir;
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const target = { project: 'tyr-build', database: 'track_regions' };
  const commandsOf = ({ volumeExisted, systemIdentifier }) => {
    const calls = [];
    return {
      calls,
      databaseVolumeExists: async () => { calls.push('volume'); return volumeExisted; },
      upDatabase: async () => { calls.push('up'); },
      systemIdentifier: async () => systemIdentifier,
    };
  };

  it('reads whether the volume was there before it starts the database, which makes one', async () => {
    dir = mkdtempSync(join(tmpdir(), 'build-record-'));
    const commands = commandsOf({ volumeExisted: false, systemIdentifier: '7400' });
    const record = await recordOfThisDatabase(join(dir, 'stages.json'), target, commands);
    expect(commands.calls).toEqual(['volume', 'up']);
    expect(record.database).toEqual({ systemIdentifier: '7400', name: 'track_regions' });
  });

  it('refuses a volume that was there before with no record naming it, and writes none', async () => {
    dir = mkdtempSync(join(tmpdir(), 'build-record-'));
    const path = join(dir, 'stages.json');
    await expect(recordOfThisDatabase(path, target, commandsOf({ volumeExisted: true, systemIdentifier: '7400' })))
      .rejects.toThrow(/--destroy/);
    expect(existsSync(path)).toBe(false);
  });

  it('refuses a volume made again outside this record, whose first start may have stopped in db/init, and keeps the record where it is', async () => {
    dir = mkdtempSync(join(tmpdir(), 'build-record-'));
    const path = join(dir, 'stages.json');
    const older = { ...finished('schema', 'gadm'), database: { systemIdentifier: '7400', name: 'track_regions' } };
    saveRecord(path, older);
    await expect(recordOfThisDatabase(path, target, commandsOf({ volumeExisted: true, systemIdentifier: '7999' })))
      .rejects.toThrow(/--destroy/);
    expect(readdirSync(dir)).toEqual(['stages.json']);
    expect(loadRecord(path, 'tyr-build')).toEqual(older);
  });

  it('refuses a database name changed on a kept volume, naming BUILD_DB_NAME, and keeps the record where it is', async () => {
    dir = mkdtempSync(join(tmpdir(), 'build-record-'));
    const path = join(dir, 'stages.json');
    const held = { ...finished('schema', 'gadm'), database: { systemIdentifier: '7400', name: 'track_regions' } };
    saveRecord(path, held);
    await expect(recordOfThisDatabase(path, { ...target, database: 'other' }, commandsOf({ volumeExisted: true, systemIdentifier: '7400' })))
      .rejects.toThrow(/BUILD_DB_NAME now names other .*back to track_regions/);
    expect(readdirSync(dir)).toEqual(['stages.json']);
    expect(loadRecord(path, 'tyr-build')).toEqual(held);
  });

  it('sets aside the record of a database this run made again, after --destroy took the volume', async () => {
    dir = mkdtempSync(join(tmpdir(), 'build-record-'));
    const path = join(dir, 'stages.json');
    saveRecord(path, { ...finished('schema', 'gadm'), database: { systemIdentifier: '7400', name: 'track_regions' } });
    const record = await recordOfThisDatabase(path, target, commandsOf({ volumeExisted: false, systemIdentifier: '7999' }));
    expect(record.stages).toEqual({});
    expect(readdirSync(dir).filter((name) => name.startsWith('stages.json.'))).toHaveLength(1);
  });

  it('keeps the record of the volume it names', async () => {
    dir = mkdtempSync(join(tmpdir(), 'build-record-'));
    const path = join(dir, 'stages.json');
    const held = { ...finished('schema'), database: { systemIdentifier: '7400', name: 'track_regions' } };
    saveRecord(path, held);
    expect(await recordOfThisDatabase(path, target, commandsOf({ volumeExisted: true, systemIdentifier: '7400' }))).toEqual(held);
  });
});

describe('the record on disk', () => {
  let dir;
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('is written whole and read back, and a file of another project is refused', () => {
    dir = mkdtempSync(join(tmpdir(), 'build-record-'));
    const path = join(dir, 'stages.json');
    expect(loadRecord(path, 'tyr-build')).toEqual(newRecord('tyr-build'));
    saveRecord(path, finished('schema'));
    expect(JSON.parse(readFileSync(path, 'utf8')).stages.schema.status).toBe('finished');
    expect(loadRecord(path, 'tyr-build').stages.schema.status).toBe('finished');
    expect(() => loadRecord(path, 'tyr-other')).toThrow(/not a build record of tyr-other/);
  });

  it.each(['null', '[]', '{"version":1,"project":"tyr-build","stages":[]}', '{"version":1,"project":"tyr-build","stages":null}'])(
    'refuses a record shaped %s, whose stages would not be written back',
    (text) => {
      dir = mkdtempSync(join(tmpdir(), 'build-record-'));
      const path = join(dir, 'stages.json');
      writeFileSync(path, text);
      expect(() => loadRecord(path, 'tyr-build')).toThrow(/not a build record of tyr-build/);
    },
  );
});
