/**
 * What a read asks of the mirror for the places the layer was not cut for
 * (ADR-0278): the objects it holds as points, a batch at a time, and nothing
 * where there are none; a place is written only when every one of its objects
 * was answered, and a mirror that failed is not asked again.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../db/pathWriter.js', () => ({ pointOnlyLineObjects: vi.fn(), writeLiveLines: vi.fn() }));
vi.mock('./streetLines.js', () => ({ pointOnlyStreetObjects: vi.fn(), writeLiveStreetLines: vi.fn() }));
vi.mock('./siteOutlines.js', () => ({ pointOnlySquareObjects: vi.fn(), writeLiveSquareOutlines: vi.fn() }));

import type { PointOnlyObject } from '../../../db/liveShapes.js';
import { pointOnlyLineObjects, writeLiveLines } from '../../../db/pathWriter.js';
import type { SparqlBinding } from '../wikidataUtils.js';
import { readLiveOutlines } from './liveOutlines.js';
import { pointOnlySquareObjects, writeLiveSquareOutlines } from './siteOutlines.js';
import { pointOnlyStreetObjects, writeLiveStreetLines } from './streetLines.js';

const way = (osmId: number, recordId: number): PointOnlyObject => ({ osmType: 'W', osmId: String(osmId), recordId, placeId: recordId + 1000 });

/** A door answering every object asked but those of `silent`. */
function answering(silent: number[] = []) {
  return vi.fn(async (query: string) => [...query.matchAll(/\/way\/(\d+)>/g)].map(found => found[1])
    .filter(id => !silent.includes(Number(id)))
    .map(id => ({ s: { type: 'uri', value: `https://www.openstreetmap.org/way/${id}` }, wkt: { type: 'literal', value: 'LINESTRING(0 0,1 1)' } }) as SparqlBinding));
}

beforeEach(() => {
  vi.mocked(pointOnlyLineObjects).mockReset().mockResolvedValue([]);
  vi.mocked(pointOnlyStreetObjects).mockReset().mockResolvedValue([]);
  vi.mocked(pointOnlySquareObjects).mockReset().mockResolvedValue([]);
  for (const write of [writeLiveLines, writeLiveStreetLines, writeLiveSquareOutlines]) {
    vi.mocked(write).mockReset().mockResolvedValue({ changed: [], held: 0, broken: [] });
  }
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

describe('the live read of what the layer was not cut for', () => {
  it('asks nothing where the layer holds no such object as a point', async () => {
    const send = answering();
    expect(await readLiveOutlines([1], { send }, 0)).toEqual({ squares: [], lines: [], waiting: [] });
    expect(send).not.toHaveBeenCalled();
  });

  it('asks a bridge\'s, a street\'s and a square\'s objects together, and hands each writer its own', async () => {
    vi.mocked(pointOnlyLineObjects).mockResolvedValue([way(1, 10)]);
    vi.mocked(pointOnlyStreetObjects).mockResolvedValue([way(2, 20), way(3, 20)]);
    vi.mocked(pointOnlySquareObjects).mockResolvedValue([way(4, 30)]);
    vi.mocked(writeLiveLines).mockResolvedValue({ changed: [1010], held: 1, broken: [] });
    vi.mocked(writeLiveStreetLines).mockResolvedValue({ changed: [1020], held: 1, broken: [] });
    vi.mocked(writeLiveSquareOutlines).mockResolvedValue({ changed: [1030], held: 1, broken: [] });
    const send = answering();
    expect(await readLiveOutlines([1010, 1020, 1030], { send }, 0)).toEqual({ squares: [1030], lines: [1010, 1020], waiting: [] });
    expect(send).toHaveBeenCalledTimes(1);
    const street = vi.mocked(writeLiveStreetLines).mock.calls[0][0];
    expect(street.records).toEqual([20]);
    expect(street.shapes.map(shape => shape.osmId)).toEqual(['2', '3']);
    expect(vi.mocked(writeLiveSquareOutlines).mock.calls[0][0].records).toEqual([30]);
  });

  it('writes no street of which an object went unanswered: half a street is not the street', async () => {
    vi.mocked(pointOnlyStreetObjects).mockResolvedValue([way(1, 10), way(2, 10), way(3, 20)]);
    const read = await readLiveOutlines([1010, 1020], { send: answering([2]) }, 0);
    expect(read.waiting).toEqual([1010]);
    expect(vi.mocked(writeLiveStreetLines).mock.calls[0][0].records).toEqual([20]);
  });

  it('asks a hundred objects at a time, and stops at the batch the mirror does not answer', async () => {
    vi.mocked(pointOnlyLineObjects).mockResolvedValue(Array.from({ length: 250 }, (_, i) => way(i + 1, i + 1)));
    const answer = answering();
    const send = vi.fn(async (query: string) => {
      if (send.mock.calls.length === 2) throw new Error('the mirror is down');
      return answer(query);
    });
    const read = await readLiveOutlines([1], { send }, 0);
    expect(send).toHaveBeenCalledTimes(2);
    expect(vi.mocked(writeLiveLines).mock.calls[0][1].records).toHaveLength(100);
    expect(read.waiting).toHaveLength(150);
  });
});
