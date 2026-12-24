/**
 * What the source card says as a sync ends (#3556): the run's own closing
 * line, and whether anything was written.
 */

import { describe, expect, it } from 'vitest';
import { RUN_WORDS } from './syncRunKinds';

const LINE = 'Complete: 1855 created, 111 updated. Articles read of places that may be a home: 11679';

describe('a finished sync', () => {
  it('says what the run said, after what stands now', () => {
    expect(RUN_WORDS.sync.finished(LINE, false))
      .toBe(`Sync completed. Every place it wrote is in its regions already. ${LINE}.`);
  });

  it('says of a preview that nothing was written, before the counts of what it would have written', () => {
    expect(RUN_WORDS.sync.finished(LINE, true)).toBe(`Preview completed. It wrote nothing. ${LINE}.`);
  });

  it('ends in one full stop, and holds its own sentence where the run left no line', () => {
    expect(RUN_WORDS.sync.finished('Complete: 0 created.', true)).toBe('Preview completed. It wrote nothing. Complete: 0 created.');
    expect(RUN_WORDS.sync.finished('', true)).toBe('Preview completed. It wrote nothing.');
    expect(RUN_WORDS.sync.finished(undefined, true)).toBe('Preview completed. It wrote nothing.');
  });
});
