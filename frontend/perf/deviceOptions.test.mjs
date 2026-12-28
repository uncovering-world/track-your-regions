import { describe, expect, it } from 'vitest';
import { orderOfRound, readOptions } from './deviceOptions.mjs';

describe('readOptions', () => {
  it('measures every profile at the stack with nothing asked for', () => {
    const options = readOptions([]);
    expect(options.profiles).toHaveLength(3);
    expect(options).toMatchObject({ pages: undefined, runs: undefined, method: 'devtools', sides: undefined, env: {} });
  });

  it('reads the two versions, old first, and the ids of another database', () => {
    const options = readOptions([
      '--new', 'http://localhost:5181/', '--old', 'http://localhost:5182', '--runs', '5', '--method', 'devtools',
      '--page', '/wv/7', '--page', '/wv/7/r/42', '--world-view', '7', '--region', '42',
    ]);
    expect(options.sides).toEqual([
      { name: 'old', address: 'http://localhost:5182' },
      { name: 'new', address: 'http://localhost:5181' },
    ]);
    expect(options).toMatchObject({ runs: 5, method: 'devtools', pages: ['/wv/7', '/wv/7/r/42'] });
    expect(options.env).toEqual({ PERF_WORLD_VIEW: '7', PERF_REGION: '42' });
  });

  it.each([
    [['--old', 'http://localhost:5182'], '--old needs --new'],
    [['--new', 'localhost:5181'], '--new is an address'],
    [['--runs', '0'], '--runs is a whole number'],
    [['--runs', '2.5'], '--runs is a whole number'],
    [['--method', 'provided'], '--method is simulate or devtools'],
    [['--profile', 'phone'], "Unknown option '--profile'"],
  ])('refuses %j', (argv, message) => {
    expect(() => readOptions(argv)).toThrow(message);
  });
});

describe('orderOfRound', () => {
  it('lets each version go first in turn', () => {
    const orders = [1, 2, 3].map((round) => orderOfRound(['old', 'new'], round));
    expect(orders).toEqual([['old', 'new'], ['new', 'old'], ['old', 'new']]);
  });
});
