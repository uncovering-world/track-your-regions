/**
 * The dry run's command line (#3095): read whole before the database is asked
 * anything, so an option left without its value stops the run rather than
 * being dropped and the run going on in another mode.
 */

import { describe, expect, it } from 'vitest';
import { parseDryRunArgs, USAGE } from './surroundingsDryRunArgs.js';

describe('the dry run\'s command line', () => {
  it('reads each mode with its value', () => {
    expect(parseDryRunArgs(['--without', '13'])).toEqual({ mode: 'without', sourceId: 13 });
    expect(parseDryRunArgs(['--save-members', 'base-members.json'])).toEqual({ mode: 'save', file: 'base-members.json' });
    expect(parseDryRunArgs(['--before', 'base-members.json', '--changed', '9', '--changed', '7']))
      .toEqual({ mode: 'before', file: 'base-members.json', changed: [9, 7] });
    expect(parseDryRunArgs(['--before', 'base-members.json'])).toEqual({ mode: 'before', file: 'base-members.json', changed: [] });
  });

  it('stops on any of the four options left without its value, last on the line or followed by another option', () => {
    expect(() => parseDryRunArgs(['--without', '13', '--save-members'])).toThrow('--save-members needs a value');
    expect(() => parseDryRunArgs(['--before', 'base-members.json', '--changed'])).toThrow('--changed needs a value');
    expect(() => parseDryRunArgs(['--without'])).toThrow('--without needs a value');
    expect(() => parseDryRunArgs(['--before', '--changed', '9'])).toThrow('--before needs a value');
  });

  it('stops on no mode, two modes, a mode given twice, --changed without --before, a word it does not know and a source id that is none', () => {
    expect(() => parseDryRunArgs([])).toThrow(USAGE);
    expect(() => parseDryRunArgs(['--without', '13', '--save-members', 'base-members.json'])).toThrow(USAGE);
    expect(() => parseDryRunArgs(['--without', '13', '--without', '9'])).toThrow(USAGE);
    expect(() => parseDryRunArgs(['--without', '13', '--changed', '9'])).toThrow('--changed goes with --before alone');
    expect(() => parseDryRunArgs(['--wihtout', '13'])).toThrow('Not an option of the dry run: --wihtout');
    expect(() => parseDryRunArgs(['--without', 'skyscrapers'])).toThrow('got skyscrapers');
  });
});
