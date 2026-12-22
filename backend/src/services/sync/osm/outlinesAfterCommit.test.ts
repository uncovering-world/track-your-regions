/**
 * The outlines a curator's answer asks for, read off its request (#3293):
 * after the caller returns, holding the swap lock shared, one read at a time
 * with the places asked meanwhile read together after it, and a failure
 * logged rather than thrown.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../dumps/swapGuard.js', () => ({ holdCopiesForReading: vi.fn() }));
vi.mock('./placesOutlines.js', () => ({ readPlacesOutlines: vi.fn() }));

import { holdCopiesForReading } from '../../dumps/swapGuard.js';
import { outlinesSettled, readOutlinesAfterCommit } from './outlinesAfterCommit.js';
import { readPlacesOutlines, type PlacesOutlinesRead } from './placesOutlines.js';

const hold = vi.mocked(holdCopiesForReading);
const read = vi.mocked(readPlacesOutlines);
const release = vi.fn(async () => undefined);
const BRITZ = 2914;
const outlined: PlacesOutlinesRead = { sites: [], parts: [BRITZ], lines: [], placed: [BRITZ], waiting: [] };

/** A read that ends when the test says so. */
function heldRead(): () => void {
  let end!: () => void;
  read.mockImplementationOnce(() => new Promise(resolve => { end = () => resolve(outlined); }));
  return () => end();
}

beforeEach(async () => {
  await outlinesSettled();
  hold.mockReset();
  hold.mockResolvedValue(release);
  release.mockClear();
  read.mockReset();
  read.mockResolvedValue(outlined);
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the outlines a curator\'s answer asks for', () => {
  it('reads after the caller has returned, holding the swap lock until the read ends', async () => {
    readOutlinesAfterCommit([BRITZ]);
    expect(hold).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();

    await outlinesSettled();
    expect(read).toHaveBeenCalledWith([BRITZ], expect.anything());
    expect(hold.mock.invocationCallOrder[0]).toBeLessThan(read.mock.invocationCallOrder[0]);
    expect(release).toHaveBeenCalledTimes(1);
    expect(release.mock.invocationCallOrder[0]).toBeGreaterThan(read.mock.invocationCallOrder[0]);
  });

  it('logs a bridge whose line alone the answer changed, and nothing where nothing changed', async () => {
    const BRIDGE = 21702;
    read.mockResolvedValueOnce({ sites: [], parts: [], lines: [BRIDGE], placed: [BRIDGE], waiting: [] });
    readOutlinesAfterCommit([BRIDGE]);
    await outlinesSettled();
    expect(console.log).toHaveBeenCalledWith(expect.stringContaining('and the lines of %s'), String(BRIDGE), 'none', 'none', String(BRIDGE), 'none');

    vi.mocked(console.log).mockClear();
    read.mockResolvedValueOnce({ sites: [], parts: [], lines: [], placed: [], waiting: [] });
    readOutlinesAfterCommit([BRIDGE]);
    await outlinesSettled();
    expect(console.log).not.toHaveBeenCalled();
  });

  it('reads nothing for no places', async () => {
    readOutlinesAfterCommit([]);
    await outlinesSettled();
    expect(hold).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
  });

  it('reads the places asked for while one read runs together, after it', async () => {
    const end = heldRead();
    readOutlinesAfterCommit([BRITZ]);
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1));

    readOutlinesAfterCommit([31, 7]);
    readOutlinesAfterCommit([7, BRITZ]);
    expect(read).toHaveBeenCalledTimes(1);
    end();
    await outlinesSettled();

    expect(read).toHaveBeenCalledTimes(2);
    expect(read).toHaveBeenLastCalledWith([7, 31, BRITZ], expect.anything());
  });

  it('waits for a layer swap under way, and reads from the layer it swapped in', async () => {
    let swapped!: () => void;
    hold.mockImplementationOnce(() => new Promise(resolve => { swapped = () => resolve(release); }));
    readOutlinesAfterCommit([BRITZ]);
    await vi.waitFor(() => expect(hold).toHaveBeenCalledTimes(1));
    expect(read).not.toHaveBeenCalled();

    swapped();
    await outlinesSettled();
    expect(read).toHaveBeenCalledWith([BRITZ], expect.anything());
  });

  it('logs a failed read, lets the lock go, and reads the next places asked', async () => {
    read.mockRejectedValueOnce(new Error('canceling statement due to statement timeout'));
    readOutlinesAfterCommit([BRITZ]);
    await outlinesSettled();

    expect(release).toHaveBeenCalledTimes(1);
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining('could not be read'), String(BRITZ), 'canceling statement due to statement timeout',
    );

    readOutlinesAfterCommit([31]);
    await outlinesSettled();
    expect(read).toHaveBeenLastCalledWith([31], expect.anything());
  });

  it('logs a lock it could not take, reading nothing', async () => {
    hold.mockRejectedValueOnce(new Error('connection terminated'));
    readOutlinesAfterCommit([BRITZ]);
    await outlinesSettled();

    expect(read).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('could not be read'), String(BRITZ), 'connection terminated');
  });

  it('says where no layer is held, and the outlines wait for its first build', async () => {
    read.mockResolvedValueOnce(null);
    readOutlinesAfterCommit([BRITZ]);
    await outlinesSettled();
    expect(console.log).toHaveBeenCalledWith(expect.stringContaining('No OpenStreetMap layer is held'), String(BRITZ));
  });
});
