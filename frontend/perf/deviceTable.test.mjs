import { describe, expect, it } from 'vitest';
import { measuresOf, renderTable, spreadOf, standApart } from './deviceTable.mjs';

const run = (side, lcp, tbt, page = '/wv/2') => ({
  page,
  side,
  measures: {
    'largest-contentful-paint': lcp,
    'total-blocking-time': tbt,
    interactive: 4000,
    'cumulative-layout-shift': 0.012,
    bytes: 1_240_400,
    benchmarkIndex: 3470,
    slowdown: 13.14,
  },
});

const cellsOf = (table, measure) =>
  table.split('\n').find((line) => line.includes(measure)).split('|').slice(1, -1).map((cell) => cell.trim());

describe('measuresOf', () => {
  it("reads a report's figures and the processor beside them", () => {
    const lhr = {
      environment: { benchmarkIndex: 2400 },
      audits: {
        'largest-contentful-paint': { numericValue: 2150 },
        'resource-summary': { details: { items: [{ resourceType: 'script', transferSize: 1 }, { resourceType: 'total', transferSize: 900 }] } },
      },
    };
    expect(measuresOf(lhr, 9.09)).toEqual({
      'largest-contentful-paint': 2150,
      'total-blocking-time': undefined,
      interactive: undefined,
      'cumulative-layout-shift': undefined,
      bytes: 900,
      benchmarkIndex: 2400,
      slowdown: 9.09,
    });
  });
});

describe('spreadOf', () => {
  it('takes the middle run, or the middle two, and leaves out what was not measured', () => {
    expect(spreadOf([30, 10, 20])).toEqual({ median: 20, min: 10, max: 30 });
    expect(spreadOf([100, 9, NaN, undefined])).toEqual({ median: 54.5, min: 9, max: 100 });
    expect(spreadOf([undefined])).toBeNull();
  });
});

describe('standApart', () => {
  it('needs every run of one above every run of the other, whichever is the slower', () => {
    const slow = { min: 30, max: 40 };
    const fast = { min: 10, max: 20 };
    expect(standApart(slow, fast)).toBe(true);
    expect(standApart(fast, slow)).toBe(true);
    expect(standApart(fast, { min: 20, max: 30 })).toBe(false);
  });
});

describe('renderTable', () => {
  it('prints one version: median, spread and the published good value, the processor beside them', () => {
    const table = renderTable([run('measured', 2600, 180), run('measured', 2400, 150), run('measured', 2700, 210)], ['measured']);
    expect(cellsOf(table, 'LCP')).toEqual(['/wv/2', 'main content (LCP)', '2600 ms (!)', '2400 ms - 2700 ms', 'up to 2500 ms']);
    expect(cellsOf(table, 'TBT')).toEqual(['/wv/2', 'no answer while loading (TBT)', '180 ms', '150 ms - 210 ms', 'up to 200 ms']);
    expect(cellsOf(table, 'downloaded')).toEqual(['/wv/2', 'downloaded', '1240.4 kB', '1240.4 kB - 1240.4 kB', '']);
    expect(cellsOf(table, 'benchmarkIndex')[2]).toBe('3470');
    expect(cellsOf(table, 'processor slowed')[2]).toBe('13.14x');
  });

  it('prints two versions: both spreads, what the new one adds, and whether the runs stand apart', () => {
    const runs = [
      run('old', 2000, 900), run('new', 2100, 700), run('new', 2300, 720), run('old', 2200, 950),
    ];
    const table = renderTable(runs, ['old', 'new']);
    expect(cellsOf(table, 'LCP')).toEqual([
      '/wv/2', 'main content (LCP)', '2100 ms', '2000 ms - 2200 ms', '2200 ms', '2100 ms - 2300 ms', '+100 ms', 'overlap',
    ]);
    expect(cellsOf(table, 'TBT').slice(-2)).toEqual(['-215 ms', 'apart']);
    expect(cellsOf(table, 'TTI').slice(-2)).toEqual(['0 ms', 'overlap']);
  });

  it('keeps the pages apart, and says so where one version has no run', () => {
    const table = renderTable([run('old', 2000, 900), run('new', 2100, 700, '/wv/2/r/2428')], ['old', 'new']);
    expect(cellsOf(table, '/wv/2 ')).toEqual(['/wv/2', 'main content (LCP)', '2000 ms', '2000 ms - 2000 ms', 'not measured', '', '', '']);
    expect(cellsOf(table, '/wv/2/r/2428')[2]).toBe('not measured');
  });

  it('lines the columns up', () => {
    const widths = new Set(renderTable([run('measured', 2600, 180)], ['measured']).split('\n').map((line) => line.length));
    expect(widths.size).toBe(1);
  });
});
