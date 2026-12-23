import { describe, expect, it } from 'vitest';
import { inLanes } from './lanes.js';

const never = new AbortController().signal;
const tick = () => new Promise(resolve => setTimeout(resolve, 1));

describe('inLanes', () => {
  it('starts the items in their order, and never more of them at once than there are lanes', async () => {
    const started: number[] = [];
    let [running, most] = [0, 0];
    await inLanes([0, 1, 2, 3, 4, 5, 6], 3, never, async (item) => {
      started.push(item);
      running += 1;
      most = Math.max(most, running);
      await tick();
      running -= 1;
    });
    expect({ started, most, running }).toEqual({ started: [0, 1, 2, 3, 4, 5, 6], most: 3, running: 0 });
    await expect(inLanes([], 3, never, async () => { throw new Error('nothing to do'); })).resolves.toBeUndefined();
  });

  it('stops the others where one fails, starts no more, and throws that error once all have ended', async () => {
    const [started, ended]: string[][] = [[], []];
    const failing = inLanes(['long', 'broken', 'next'], 2, never, async (item, signal) => {
      started.push(item);
      if (item === 'broken') throw new Error('The connection was closed');
      await new Promise(resolve => signal.addEventListener('abort', resolve));
      await tick();
      ended.push(item);
      throw new Error('Cancelled');
    });
    await expect(failing).rejects.toThrow('The connection was closed');
    expect({ started, ended }).toEqual({ started: ['long', 'broken'], ended: ['long'] });
  });

  it('starts nothing once the caller has stopped it', async () => {
    const started: number[] = [];
    const caller = new AbortController();
    const stopped = inLanes([1, 2, 3], 1, caller.signal, async (item) => {
      started.push(item);
      caller.abort(new Error('Cancelled'));
    });
    await expect(stopped).rejects.toThrow('Cancelled');
    expect(started).toEqual([1]);
  });
});
