/**
 * The score of a filled quality sheet (#3286): the Wilson interval of a stratum, the strata combined by their weights,
 * the head counted as a census, and the sheet's format, which refuses a sheet whose places and strata do not agree.
 */
import { describe, expect, it } from 'vitest';
import { combine, renderScore, scoreSheet, wilson, type StratumScore } from './score.js';
import { CHECKS, parseSheet, renderSheet, SheetError, type CheckName, type Judgement, type Sheet, type SheetPlace, type Verdict } from './sheet.js';

function place(id: number, stratum: string, verdicts: Partial<Record<CheckName, Verdict>> = {}): SheetPlace {
  const judged = (check: CheckName): Judgement => (verdicts[check] ? { verdict: verdicts[check], source: 'reviewer', note: null } : { verdict: null, source: null, note: null });
  return {
    id, name: `Place ${id}`, stratum, region: 'Lazio', kind: 'Archaeology', point: { lat: 41.9, lon: 12.49 }, picture: null, whole: null,
    no_longer_there: false, gold: null, checks: Object.fromEntries(CHECKS.map((check) => [check, judged(check)])) as SheetPlace['checks'],
  };
}

function sheet(places: SheetPlace[], strata: Sheet['strata']): Sheet {
  return {
    city: 'rome', sha: 'abcdef1234567890abcdef1234567890abcdef12', api: 'http://localhost:3001/api', read_at: '2026-12-21T12:00:00.000Z', seed: 7,
    circle: { lat: 41.9, lon: 12.49, radius_km: 35 }, regions: [{ id: 1, name: 'Lazio' }], strata, places,
  };
}

const stratum = (name: string, share: number | null, low: number, high: number, population: number): StratumScore => ({
  stratum: name, population, drawn: 0, tally: { right: 0, wrong: 0, cant_tell: 0, unjudged: 0 }, share, interval: { low, high },
});

describe('wilson', () => {
  it('gives the Wilson score interval at 95%', () => {
    const { low, high } = wilson(3, 30);
    expect(low).toBeCloseTo(0.0346, 4);
    expect(high).toBeCloseTo(0.2562, 4);
    expect(wilson(0, 10).low).toBe(0);
    expect(wilson(10, 10).high).toBe(1);
  });

  it('says nothing of a stratum with no place judged right or wrong', () => {
    expect(wilson(0, 0)).toEqual({ low: 0, high: 1 });
  });
});

describe('combine', () => {
  it('weighs each stratum by its share of the places', () => {
    const rest = combine([stratum('tail:a', 0.1, 0.05, 0.2, 100), stratum('tail:b', 0.2, 0.1, 0.3, 300)])!;
    expect(rest.estimate).toBeCloseTo(0.175, 10);
    expect(rest.interval.low).toBeCloseTo(0.0875, 10);
    expect(rest.interval.high).toBeCloseTo(0.275, 10);
    expect(rest.population).toBe(400);
  });

  it('gives no estimate until every stratum is judged, and the whole range to one that is not', () => {
    const rest = combine([stratum('tail:a', 0.1, 0.05, 0.2, 100), stratum('tail:b', null, 0, 1, 100)])!;
    expect(rest.estimate).toBeNull();
    expect(rest.interval).toEqual({ low: 0.025, high: 0.6 });
    expect(combine([])).toBeNull();
  });
});

describe('scoreSheet', () => {
  const filled = sheet([
    place(1, 'head', { name: 'right', pin: 'wrong' }),
    place(2, 'head', { name: 'wrong', pin: 'cant_tell' }),
    place(3, 'head', { name: 'right' }),
    place(4, 'tail:Archaeology', { name: 'right' }),
    place(5, 'tail:Archaeology', { name: 'wrong' }),
  ], [
    { stratum: 'head', population: 3, drawn: 3, without_point: 0 },
    { stratum: 'tail:Archaeology', population: 20, drawn: 2, without_point: 0 },
  ]);

  it('counts the head, and leaves a can\'t tell and a check not judged out of the error share', () => {
    const scores = scoreSheet(filled);
    const of = (check: CheckName) => scores.find((score) => score.check === check)!;
    expect(of('name').head).toEqual({ right: 2, wrong: 1, cant_tell: 0, unjudged: 0 });
    expect(of('name').headShare).toBeCloseTo(1 / 3, 10);
    expect(of('pin').head).toEqual({ right: 0, wrong: 1, cant_tell: 1, unjudged: 1 });
    expect(of('pin').headShare).toBe(1);
    expect(of('kind').headShare).toBeNull();
    expect(of('name').strata[0]).toMatchObject({ stratum: 'tail:Archaeology', share: 0.5 });
    expect(of('name').rest?.estimate).toBe(0.5);
    expect(of('name').rest?.interval).toEqual(wilson(1, 2));
  });

  it('renders the strata and one row a check', () => {
    const text = renderScore(filled, scoreSheet(filled));
    expect(text).toContain('| tail:Archaeology | 20 | 2 | 0 |');
    expect(text).toMatch(/\| name \| 2 \| 1 \| 0 \| 0 \| 33\.3% \| 50\.0% \| \d+\.\d% – \d+\.\d% \|/);
  });
});

describe('the sheet', () => {
  const drawn = sheet([place(1, 'head'), place(2, 'tail:Archaeology', { one_place: 'right' })], [
    { stratum: 'head', population: 1, drawn: 1, without_point: 0 },
    { stratum: 'tail:Archaeology', population: 9, drawn: 1, without_point: 0 },
  ]);

  it('reads back what it was written as, one line a check', () => {
    const text = renderSheet(drawn);
    expect(parseSheet(text)).toEqual(drawn);
    expect(text).toContain('one_place: { verdict: right, source: reviewer, note: null }');
  });

  it('writes a judgement two places share as two, never as an alias a reviewer would fill for both', () => {
    const unjudged: Judgement = { verdict: null, source: null, note: null };
    const shared = (id: number, stratum: string): SheetPlace => ({ ...place(id, stratum), checks: { ...place(id, stratum).checks, name: unjudged } });
    const text = renderSheet({ ...drawn, places: [shared(1, 'head'), shared(2, 'tail:Archaeology')] });
    expect(text).not.toMatch(/[&*]a\d/);
    expect(parseSheet(text).places[1]!.checks.name).toEqual(unjudged);
  });

  it('refuses a sheet whose places and strata do not agree, or whose verdict it does not know', () => {
    const refused = (changed: Sheet | string): string[] => {
      try {
        parseSheet(typeof changed === 'string' ? changed : renderSheet(changed));
      } catch (err) {
        if (err instanceof SheetError) return err.problems;
        throw err;
      }
      return [];
    };
    expect(refused({ ...drawn, places: drawn.places.slice(0, 1) })).toEqual(['stratum tail:Archaeology drew 1 places and the sheet holds 0']);
    expect(refused({ ...drawn, places: [...drawn.places, { ...place(3, 'tail:Museums') }] })).toEqual(['place 3 is in stratum tail:Museums, which the strata do not list']);
    expect(refused({ ...drawn, strata: [{ ...drawn.strata[0]!, population: 2 }, drawn.strata[1]!] })).toEqual(['the head is a census and holds 1 of 2']);
    expect(refused(renderSheet(drawn).replace('one_place: { verdict: right', 'one_place: { verdict: maybe'))).toHaveLength(1);
    expect(refused({ ...drawn, sha: drawn.sha.slice(0, 7) })).toHaveLength(1);
  });
});
