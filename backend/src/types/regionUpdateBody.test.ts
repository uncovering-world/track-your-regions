import { describe, expect, it } from 'vitest';
import { regionPeriodBodySchema } from './regionUpdateBody.js';

/** What a region's period accepts (#2891): each end to its precision, a day only one its month has. */
describe("a region's period as the editor sends it", () => {
  const ok = (body: unknown) => regionPeriodBodySchema.safeParse(body).success;

  it('takes an end to the precision an admin knows it, and none', () => {
    expect(ok({ from: { year: 2011, month: 7, day: 9 }, until: null })).toBe(true);
    expect(ok({ from: null, until: { year: 1991, month: 8, day: null } })).toBe(true);
    expect(ok({ from: { year: 1720, month: null, day: null }, until: { year: 1861, month: 3, day: 17 } })).toBe(true);
    expect(ok({ from: null, until: null })).toBe(true);
  });

  it('refuses a day its month does not have, a day with no month, and a month out of the year', () => {
    expect(ok({ from: null, until: { year: 2023, month: 2, day: 29 } })).toBe(false);
    expect(ok({ from: null, until: { year: 2024, month: 2, day: 29 } })).toBe(true);
    expect(ok({ from: { year: 2011, month: null, day: 9 }, until: null })).toBe(false);
    expect(ok({ from: { year: 2011, month: 13, day: null }, until: null })).toBe(false);
    expect(ok({ from: { year: 0, month: null, day: null }, until: null })).toBe(false);
  });
});
