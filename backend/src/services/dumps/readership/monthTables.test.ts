import { describe, expect, it } from 'vitest';
import { partitionOf } from './monthTables.js';

describe('a month’s partition (#3322)', () => {
  it('is named by its month', () => {
    expect(partitionOf('2026-09-01')).toBe('readership_months_2026_09');
  });

  it('is named by nothing but a month’s first day, since the name goes into a statement', () => {
    for (const month of ['2026-09', '2026-09-02', '2026-13-01', '2026-00-01', '2026-09-01; DROP TABLE users', ' 2026-09-01', '2026-09-01\n', '']) {
      expect(() => partitionOf(month), month).toThrow(/Not the first day of a month/);
    }
  });
});
