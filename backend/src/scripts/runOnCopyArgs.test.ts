import { describe, expect, it } from 'vitest';
import { copyToRunOn, sourcesAsked } from './runOnCopyArgs.js';

describe('a run on a copy (#3459)', () => {
  it('refuses the stand\'s database, the base the copies are made from, and any other', () => {
    for (const name of ['track_regions', 'track_regions_base', 'track_regions_copy_', 'my_track_regions_copy_3365', 'test_db']) {
      expect(() => copyToRunOn(name), name).toThrow('is not a branch\'s copy');
    }
    expect(() => copyToRunOn('track_regions_copy_3365')).not.toThrow();
  });

  it('takes sources by id, each once, and stops on none or on a word', () => {
    expect(sourcesAsked(['3', '1', '3'])).toEqual([3, 1]);
    for (const args of [[], ['museums'], ['0'], ['1.5']]) expect(() => sourcesAsked(args), args.join()).toThrow('by their ids');
  });
});
