import { describe, expect, it } from 'vitest';
import { experienceHeritageRoutes } from '../routes/experienceHeritageRoutes.js';
import { heritageCorrectionBodySchema } from './heritageCorrectionSchema.js';

/**
 * What a curator's correction of a World Heritage Site's facts may say (#2648):
 * only what the List can hold, and always why. Seville, Cologne Cathedral and
 * the Struve Geodetic Arc are the cases.
 */

const parse = (body: unknown) => heritageCorrectionBodySchema.safeParse(body);
const reasoned = { reasonCode: 'source-page' as const };
const stay = (from: number | null, until: number | null, ended = until !== null) => ({
  from: from === null ? null : { year: from, month: null, day: null },
  ended,
  until: until === null ? null : { year: until, month: null, day: null },
});

describe('a correction of World Heritage facts', () => {
  it('takes Seville\'s criteria with (vi) added, for the reason that the List\'s own page gives it', () => {
    expect(parse({ ...reasoned, criteria: ['(i)', '(ii)', '(iii)', '(vi)'] }).success).toBe(true);
  });

  it('takes Cologne Cathedral\'s stay of July 2004 to July 2006, which Wikidata does not state', () => {
    const cologne = { from: { year: 2004, month: 7, day: null }, ended: true, until: { year: 2006, month: 7, day: null } };
    expect(parse({ ...reasoned, stays: [cologne] }).success).toBe(true);
  });

  it('refuses an area of 0 or less: the Struve Geodetic Arc\'s 0.0 is no area', () => {
    expect(parse({ ...reasoned, areaHa: 0 }).success).toBe(false);
    expect(parse({ ...reasoned, areaHa: -12 }).success).toBe(false);
    expect(parse({ ...reasoned, areaHa: 12 }).success).toBe(true);
  });

  it('refuses a stay whose until is before its from', () => {
    expect(parse({ ...reasoned, stays: [stay(2006, 2004)] }).success).toBe(false);
    expect(parse({ ...reasoned, stays: [stay(2004, 2004)] }).success).toBe(true);
  });

  it('refuses a stay begun before the Convention, or on a day still ahead', () => {
    expect(parse({ ...reasoned, stays: [stay(1950, null)] }).success).toBe(false);
    expect(parse({ ...reasoned, stays: [stay(9000, null)] }).success).toBe(false);
  });

  it('refuses two stays left open, and an open stay with an end', () => {
    expect(parse({ ...reasoned, stays: [stay(1990, null), stay(2013, null)] }).success).toBe(false);
    expect(parse({ ...reasoned, stays: [{ ...stay(2004, 2006), ended: false }] }).success).toBe(false);
  });

  it('requires the reason, from the reasons the correction offers', () => {
    expect(parse({ criteria: ['(i)'] }).success).toBe(false);
    expect(parse({ criteria: ['(i)'], reasonCode: 'duplicate' }).success).toBe(false);
    expect(parse({ criteria: ['(i)'], reasonCode: 'source-text' }).success).toBe(true);
    expect(parse({ criteria: ['(i)'], reasonCode: 'other', note: 'The nomination file' }).success).toBe(true);
  });

  it('refuses a correction that names no fact, and a criterion outside the ten', () => {
    expect(parse({ ...reasoned }).success).toBe(false);
    expect(parse({ ...reasoned, criteria: [] }).success).toBe(false);
    expect(parse({ ...reasoned, criteria: ['(xi)'] }).success).toBe(false);
  });
});

describe('the routes of a correction', () => {
  it('are a curator\'s, so a traveller is refused before the handler runs', () => {
    expect(experienceHeritageRoutes.map(route => `${route.method} ${route.path} ${route.access}`)).toEqual([
      'get /:id/heritage curator', 'put /:id/heritage curator',
    ]);
  });
});
