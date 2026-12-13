import { describe, expect, it } from 'vitest';
import type { DumpFile } from './catalog.js';
import type { DumpConsumer } from './read.js';
import { ShapeChanged, shapeChecked, shapeFindings, type DumpShape } from './shapeCheck.js';

/** A record holds the shape when it is a number; a blank line is no record. */
const NUMBERS: DumpShape = {
  sample: 4,
  tolerance: 0.25,
  rules: [{ missing: 'a count is not a number', holds: record => (record === '' ? null : /^\d+$/.test(record)) }],
};

const FILE = { key: 'pageviews-user', date: '2026-11-01', fileName: 'pageviews-202611-user.bz2' } as DumpFile;
/** A consumer that writes as it reads, as readership's does: it is handed nothing before the sample is judged. */
const HOLD = { writesAsItReads: true };

/** A consumer that records what it was handed, by lines or by pieces. */
function recorder(pieces = false) {
  const handed: string[] = [];
  const calls: string[] = [];
  const consumer: DumpConsumer = {
    line: text => { handed.push(text); },
    commit: async () => { calls.push('commit'); },
    abort: async () => { calls.push('abort'); },
    ...(pieces ? {
      chunk: async (text: Uint8Array, piece: number) => { handed.push(`#${piece}:${new TextDecoder().decode(text)}`); },
      lineCount: () => 7,
    } : {}),
  };
  return { consumer, handed, calls };
}

const encoded = (text: string) => new TextEncoder().encode(text);

describe('the shape a builder relies on, judged on the first records of a dump (#2077)', () => {
  it('names a rule that fails beyond its tolerance, with how many records failed it of those it applies to', () => {
    expect(shapeFindings(['1', '2', 'x', '', '4'], NUMBERS)).toEqual([]);
    expect(shapeFindings(['1', 'x', 'y', '', '4'], NUMBERS)).toEqual(['a count is not a number in 2 of 4 records']);
    expect(shapeFindings(['', ''], NUMBERS)).toEqual([]);
  });

  it('hands the consumer nothing until the sample is judged, then every line in the order read', async () => {
    const { consumer, handed } = recorder();
    const checked = shapeChecked(consumer, FILE, NUMBERS, HOLD);
    for (const line of ['1', '2', '3']) await checked.line(line);
    expect(handed).toEqual([]);
    await checked.line('4');
    await checked.line('five');
    expect(handed).toEqual(['1', '2', '3', '4', 'five']);
  });

  it('stops before the consumer is handed a line, naming the dump, its date and what changed', async () => {
    const { consumer, handed } = recorder();
    const checked = shapeChecked(consumer, FILE, NUMBERS, HOLD);
    for (const line of ['1', 'x', 'y']) await checked.line(line);
    await expect(checked.line('4')).rejects.toThrow(new ShapeChanged('pageviews-user 2026-11-01: a count is not a number in 2 of 4 records'));
    expect(handed).toEqual([]);
  });

  it('judges a file shorter than the sample on all of it, before its commit', async () => {
    const short = recorder();
    const checked = shapeChecked(short.consumer, FILE, NUMBERS, HOLD);
    await checked.line('1');
    await checked.commit();
    expect(short.handed).toEqual(['1']);
    expect(short.calls).toEqual(['commit']);

    const changed = recorder();
    const refused = shapeChecked(changed.consumer, FILE, NUMBERS, HOLD);
    await refused.line('x');
    await expect(refused.commit()).rejects.toThrow(ShapeChanged);
    expect(changed.handed).toEqual([]);
    expect(changed.calls).toEqual([]);
  });

  it('holds a chunk consumer\'s pieces back whole and hands them on in order, keeping its line count', async () => {
    const { consumer, handed } = recorder(true);
    const checked = shapeChecked(consumer, FILE, NUMBERS, HOLD);
    expect(checked.lineCount?.()).toBe(7);
    await checked.chunk!(encoded('1\n2\n'), 0);
    await checked.chunk!(encoded('3\n'), 1);
    expect(handed).toEqual([]);
    await checked.chunk!(encoded('4\nnot one\nnor two\n'), 2);
    await checked.chunk!(encoded('8\n'), 3);
    expect(handed).toEqual(['#0:1\n2\n', '#1:3\n', '#2:4\nnot one\nnor two\n', '#3:8\n']);
  });

  it('hands a consumer that writes nothing before its commit each piece as it comes, and still stops it on a changed shape', async () => {
    const { consumer, handed } = recorder(true);
    const checked = shapeChecked(consumer, FILE, NUMBERS, { writesAsItReads: false });
    await checked.chunk!(encoded('1\nx\n'), 0);
    expect(handed).toEqual(['#0:1\nx\n']);
    await expect(checked.chunk!(encoded('y\n4\n'), 1)).rejects.toThrow('a count is not a number in 2 of 4 records');
    expect(handed).toEqual(['#0:1\nx\n', '#1:y\n4\n']);
  });

  it('passes the consumer\'s own abort through', async () => {
    const { consumer, calls } = recorder();
    await shapeChecked(consumer, FILE, NUMBERS, HOLD).abort();
    expect(calls).toEqual(['abort']);
  });
});
