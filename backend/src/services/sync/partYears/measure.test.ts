import { describe, expect, it } from 'vitest';
import { chosenSetting, leavingEachOut, outcomesAt, tallyOf, type MeasuredSite, type PartOutcome } from './measure.js';
import { planSite } from './reading.js';
import { readReference, yearInReference } from './reference.js';

/** The reading measured against the reference (#3562, ADR-0322). */

const outcome = (year: number | null, reference: number | null): PartOutcome =>
  ({ site: '320', ref: '320-001', name: 'Park Güell', step: 'article', year, reference, possible: true, sure: 1 });

/** A site whose second part came later, `sure` of it as the articles are. */
function measured(site: string, sure: number, later = 2005): MeasuredSite {
  const part = (record: number, own: string, name: string) => ({
    record, part: record, ref: `${site}-${own}`, listed: name, name, lon: null, lat: null, articles: [], url: null,
    held: { year: null, with_site: false, basis: null, settled: false }, seen_year: 2026, seen_at: '2026-01-01',
  });
  const plan = planSite(
    { site, place: Number(site), name: site, url: null, articles: [], lost_parts: false, parts: [part(1, '001', 'A'), part(2, '002', 'B')] } as Parameters<typeof planSite>[0],
    { inscribed: 1984, later: [2005] },
  );
  const named = (own: string, name: string) => ({ ref: `${site}-${own}`, name });
  return {
    plan, answers: new Map<number, Record<string, number>>([[1, { y1984: 0.99 }], [2, { y2005: sure, 'not-said': 1 - sure }]]),
    reference: {
      site, name: site, inscribed: 1984, undated: [], sources: ['https://en.wikipedia.org/wiki/A'],
      original: later === 1984 ? [named('001', 'A'), named('002', 'B')] : [named('001', 'A')],
      added: later === 1984 ? [] : [{ year: later, parts: [named('002', 'B')] }],
    },
  };
}

describe('the reference', () => {
  const sites = new Map(readReference().map((site) => [site.site, site]));
  const at = (ref: string, listed: string, lon: number | null = null, lat: number | null = null) => ({ ref, listed, lon, lat });

  it('gives a part its year by its number and its name, as the run mends it', () => {
    expect(yearInReference(sites.get('320')!, at('320-004', 'Casa Vicens'))).toBe(2005);
    expect(yearInReference(sites.get('765')!, at('765bis-006', '"Kluchevskoy" Regional Nature Park"'))).toBe(2001);
    expect(yearInReference(sites.get('147')!, at('147quater-002', 'Field Island'))).toBeNull();
    expect(yearInReference(sites.get('320')!, at('320-004', 'Casa Batlló'))).toBeUndefined();
  });

  it('tells two parts of one number and one name apart by where they stand', () => {
    const name = 'Koutammakou, the Land of the Batammariba';
    expect(yearInReference(sites.get('1140')!, at('1140bis-001', name, 1.0589, 10.3915))).toBe(2023);
    expect(yearInReference(sites.get('1140')!, at('1140bis-001', name, 1.1333, 10.0667))).toBe(2004);
  });
});

describe('the counts', () => {
  it('set a wrong year apart from one not known and from one the reference does not date', () => {
    expect(tallyOf([outcome(1984, 1984), outcome(2005, 1984), outcome(null, 1984), outcome(2005, null)]))
      .toEqual({ parts: 4, right: 1, wrong: 1, unknown: 1, unchecked: 1 });
  });
});

describe('the setting', () => {
  const settings = [{ takenAt: 0.99, outOfOrder: 0.05 }, { takenAt: 0.6, outOfOrder: 0.05 }];
  it('chosen prefers a year not known to a wrong one', () => {
    expect(chosenSetting([measured('1', 0.8), measured('2', 0.8)], settings)).toEqual(settings[1]);
    expect(chosenSetting([measured('1', 0.8), measured('2', 0.8), measured('3', 0.8, 1984)], settings)).toEqual(settings[0]);
  });

  it('judges each site by what the others choose', () => {
    const sites = [measured('1', 0.8), measured('2', 0.8), measured('3', 0.8, 1984)];
    const { outcomes, chosen } = leavingEachOut(sites, settings);
    expect(chosen).toEqual(new Map([['0.99 / 0.05', 2], ['0.6 / 0.05', 1]]));
    expect(outcomes.filter(({ site }) => site === '3')).toEqual(outcomesAt([sites[2]], settings[1]));
  });
});
