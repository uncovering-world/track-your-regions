import { describe, expect, it } from 'vitest';
import { inputsMoved, partMissing, setDumpSchedule } from './dumpController.js';

/**
 * The cause the Public Dumps card words a readership rebuild by (#2415): the
 * edition redirects moved while the twelve months are held, which the runs
 * read as they stand meanwhile; or a month missing, which they cannot read.
 */
describe('why a copy that follows another needs a rebuild', () => {
  const readership = { followsInputs: true as const };

  it('is the input moving while every part is held', () => {
    expect(inputsMoved(readership, 'rebuild', { readable: true })).toBe(true);
  });

  it('is not the input where a part is missing, nothing is needed, or the copy follows nothing', () => {
    expect(inputsMoved(readership, 'rebuild', { readable: false })).toBe(false);
    expect(inputsMoved(readership, 'nothing', { readable: true })).toBe(false);
    expect(inputsMoved({}, 'rebuild', { readable: true })).toBe(false);
    expect(inputsMoved(readership, 'rebuild', null)).toBe(false);
  });
});

describe('whether a copy kept part by part lacks one', () => {
  const articles = { keepsAsItGoes: true as const };

  it('is a rebuild for a part never kept, and not for a rule that changed or a copy swapped in whole', () => {
    expect(partMissing(articles, 'rebuild', { readable: false })).toBe(true);
    expect(partMissing(articles, 'rebuild', { readable: true })).toBe(false);
    expect(partMissing(articles, 'rebuild', null)).toBe(false);
    expect(partMissing(articles, 'newer-dump', { readable: false })).toBe(false);
    expect(partMissing({}, 'rebuild', { readable: false })).toBe(false);
  });
});

describe('the schedule of a copy only an admin updates (ADR-0300)', () => {
  it('takes no interval, so no schedule downloads 170 GB', async () => {
    await expect(setDumpSchedule({ params: { dump: 'wikipedia-articles' }, body: { everyDays: 7 }, caller: { id: 1 } as Express.User }))
      .rejects.toMatchObject({ statusCode: 409, message: expect.stringContaining('takes no schedule') });
  });
});
