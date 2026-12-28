import { describe, expect, it } from 'vitest';
import { readOptions } from './useOptions.mjs';

describe('readOptions', () => {
  it('uses every page of the dev database five times with nothing asked for', () => {
    expect(readOptions([])).toMatchObject({
      pages: ['world', 'region', 'city'], runs: 5, sides: undefined, connect: undefined, dots: [12, 48], ids: { worldView: 2, region: 2428, city: 2459 },
    });
    expect(readOptions([]).profile.name).toBe('desktop');
  });

  it('reads two versions, a browser started by somebody and another database', () => {
    expect(readOptions([
      '--old', 'http://localhost:5182', '--new', 'http://localhost:5181', '--connect', '9222', '--pages', 'city', '--city', '77', '--dots=-71.5,-33', '--profile', 'laptop',
    ])).toMatchObject({
      pages: ['city'],
      sides: [{ name: 'old', address: 'http://localhost:5182' }, { name: 'new', address: 'http://localhost:5181' }],
      connect: 9222,
      dots: [-71.5, -33],
      profile: { name: 'laptop' },
      ids: { city: 77 },
    });
  });

  it.each([
    [['--pages', 'town'], 'no page "town"'],
    [['--profile', 'phone'], 'a phone has no pointer'],
    [['--profile', 'laptop,phone'], '--profile is one device'],
    [['--profile', 'tablet'], 'no profile "tablet"'],
    [['--connect', 'http://localhost:9222'], '--connect is the port'],
    [['--dots', '12'], '--dots is a longitude and a latitude'],
    [['--dots', '200,48'], '--dots is a longitude and a latitude'],
    [['--region', 'europe'], '--region is an id'],
    [['--runs', '0'], '--runs is a whole number'],
    [['--old', 'http://localhost:5182'], '--old needs --new'],
  ])('refuses %j', (argv, message) => {
    expect(() => readOptions(argv)).toThrow(message);
  });
});
