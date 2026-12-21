/**
 * The quality review's command (#3286): the seed of a draw, read from the sha unless one is asked for.
 */
import { describe, expect, it } from 'vitest';
import { CityReadError } from './goldStandardCompare.js';
import { commitOf, seedOf } from './goldStandardQuality.js';

describe('seedOf', () => {
  it('reads the seed from the sha, so a draw at one commit is one draw', () => {
    expect(seedOf(undefined, '3e15dfe0c1a2b3c4d5e6f708192a3b4c5d6e7f80')).toBe(0x3e15dfe0);
    expect(seedOf('42', '3e15dfe0c1a2b3c4d5e6f708192a3b4c5d6e7f80')).toBe(42);
  });

  it('refuses a seed that is no whole number below 2^32', () => {
    for (const seed of ['-1', '1.5', 'abc', '4294967296']) expect(() => seedOf(seed, '3e15dfe0c1a2b3c4d5e6f708192a3b4c5d6e7f80')).toThrow(CityReadError);
  });

  it('takes a commit only whole, so one commit reads one seed', () => {
    const sha = '3e15dfe0c1a2b3c4d5e6f708192a3b4c5d6e7f80';
    expect(commitOf(sha)).toBe(sha);
    for (const short of [undefined, '3e15dfe', sha.slice(0, 39), `${sha}0`, sha.toUpperCase()]) expect(() => commitOf(short)).toThrow(CityReadError);
  });
});
