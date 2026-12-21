import { describe, expect, it, vi } from 'vitest';

/**
 * A run's start while a heavy job works (#3285): its card says what it waits
 * for, the start is asked again until it is let through, a cancel ends the
 * wait, and any other failure of the start is the run's own.
 */

vi.mock('../../db/index.js', () => ({ pool: {} }));
const { HostBusy } = await import('../dumps/heavyJobs.js');
const { openWhenHostIsFree } = await import('./runStartWait.js');

const LAYER = { kind: 'build' as const, id: 12, name: 'OpenStreetMap layer' };
const entry = () => ({ cancel: false, statusMessage: 'Initializing...' }) as never as { cancel: boolean; statusMessage: string };

describe("a run's start while a heavy job works (#3285)", () => {
  it('waits while the start is refused, saying what for, and opens the log once it is not, with its own line again', async () => {
    const progress = entry();
    const seen: string[] = [];
    const open = vi.fn()
      .mockRejectedValueOnce(new HostBusy([LAYER]))
      .mockImplementationOnce(async () => { seen.push(progress.statusMessage); throw new HostBusy([LAYER]); })
      .mockImplementationOnce(async () => { seen.push(progress.statusMessage); return 170; });
    expect(await openWhenHostIsFree(progress as never, '[Test]', open, 1)).toBe(170);
    expect(open).toHaveBeenCalledTimes(3);
    // The run's own line comes back once the log is open, not the wait's.
    expect(progress.statusMessage).toBe('Initializing...');
    expect(seen).toEqual([
      'Waiting to start until the dump worker finishes: OpenStreetMap layer (a build)',
      'Waiting to start until the dump worker finishes: OpenStreetMap layer (a build)',
    ]);
  });

  it('ends the wait when the run is cancelled, without asking again', async () => {
    const progress = entry();
    const open = vi.fn(async () => {
      progress.cancel = true;
      throw new HostBusy([LAYER]);
    });
    await expect(openWhenHostIsFree(progress as never, '[Test]', open, 60_000)).rejects.toThrow('Cancelled while it waited to start.');
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("fails as the start's own failure where nothing works besides", async () => {
    const open = vi.fn(async () => { throw new Error('connection refused'); });
    await expect(openWhenHostIsFree(entry() as never, '[Test]', open, 1)).rejects.toThrow('connection refused');
    expect(open).toHaveBeenCalledTimes(1);
  });
});
