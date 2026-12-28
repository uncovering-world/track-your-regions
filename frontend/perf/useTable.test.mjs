import { describe, expect, it } from 'vitest';
import { canBlock, isScriptOnly, linesOf, renderBlame, renderUse } from './useTable.mjs';

const run = (side, ...samples) => ({ side, samples });
const drag = (script, draws = 40) => ({ shows: 'nothing', action: 'drag the map', draws, figures: { p95: 180, late: 0.9, long: 12, script, longScript: 0 } });
const open = (paint) => ({ shows: 'dots', action: 'open a place', figures: { paint, code: 20, shown: undefined } });
const cellsOf = (table) => table.split('\n').map((line) => line.split('|').slice(1, -1).map((cell) => cell.trim()));

describe('renderUse', () => {
  it('gives the median, the spread and what is good, and marks what is over it', () => {
    const table = cellsOf(renderUse([run('measured', open(240)), run('measured', open(160)), run('measured', open(260))], ['measured'], true));
    expect(table[0]).toEqual(['map shows', 'action', 'figure', 'median', 'lowest-highest', 'good', 'a limit there']);
    expect(table[2]).toEqual(['dots', 'open a place', 'next paint (INP)', '240 ms (!)', '160 ms - 260 ms', 'up to 200 ms', 'warns']);
    expect(table).toHaveLength(4);
  });

  it('counts the runs a figure came in, not the runs that were played', () => {
    const last = (answers) => cellsOf(renderUse(answers.map((paint) => run('measured', open(paint))), ['measured'], true))[2].at(-1);
    expect(last([60, 60, 60, 60, 60])).toBe('can block');
    expect(last([60, undefined, undefined, undefined, undefined])).toBe('warns');
  });

  it('says how two versions differ, and whether by more than one differs from itself', () => {
    const runs = [run('old', open(100)), run('old', open(120)), run('new', open(180)), run('new', open(200))];
    expect(cellsOf(renderUse(runs, ['old', 'new'], true))[2].slice(3)).toEqual(['110 ms', '100 ms - 120 ms', '190 ms', '180 ms - 200 ms', '+80 ms', 'apart']);
  });

  it('puts no sign before a difference that rounds to nothing', () => {
    const runs = [run('old', open(100.3)), run('new', open(100.1))];
    expect(cellsOf(renderUse(runs, ['old', 'new'], true))[2].at(-2)).toBe('0 ms');
  });
});

describe('a map drawn without a graphics chip', () => {
  it('has the script part of an action the map draws in, and none of its frames', () => {
    const lines = linesOf([run('measured', drag(4))], ['measured'], false);
    expect(lines.map(({ figure }) => figure.id)).toEqual(['script']);
    expect(lines[0].action).toBe('drag the map (script part only)');
  });

  it('has every figure where a chip draws it, or where the map stood still', () => {
    expect(linesOf([run('measured', drag(4))], ['measured'], true)).toHaveLength(5);
    expect(linesOf([run('measured', drag(4, 0))], ['measured'], false)).toHaveLength(5);
    expect(isScriptOnly([drag(4, 0), drag(4, 1)], false)).toBe(true);
  });
});

describe('renderBlame', () => {
  it('names the scripts by the time they take a run', () => {
    const held = (...scripts) => ({ ...drag(4), longFrames: { count: 1, longest: 90, scripts } });
    const runs = [run('measured', held({ name: 'a.ts', ms: 10 }, { name: 'b.ts', ms: 40 })), run('measured', held({ name: 'a.ts', ms: 90 }))];
    expect(renderBlame(runs)).toEqual(['nothing, drag the map: 2 of 2 runs, longest 90 ms; a run: a.ts 50 ms, b.ts 20 ms']);
  });

  it('is silent of an action with no long frame', () => {
    expect(renderBlame([run('measured', { ...drag(4), longFrames: { count: 0, longest: 0, scripts: [] } })])).toEqual([]);
  });
});

describe('canBlock', () => {
  const click = { good: 200 };

  it('asks for as much room over the highest run as the runs lie apart', () => {
    expect(canBlock(click, { median: 90, min: 80, max: 140 }, 5)).toBe(true);
    expect(canBlock(click, { median: 90, min: 79, max: 140 }, 5)).toBe(false);
  });

  it('is never said of a figure with no published value, of too few runs, or of none', () => {
    expect(canBlock({}, { median: 1, min: 1, max: 1 }, 5)).toBe(false);
    expect(canBlock(click, { median: 90, min: 90, max: 90 }, 4)).toBe(false);
    expect(canBlock(click, null, 5)).toBe(false);
  });
});
