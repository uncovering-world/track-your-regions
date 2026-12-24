/**
 * The words a traveller reads when a date does not fit what stood (#2653):
 * each cause on a named place, and the dates to their precision. Whether a
 * date fits is the database's (`visitFits.db.test.ts`); this checks only what
 * the facts read become.
 */
import { describe, expect, it } from 'vitest';
import type { EndDate, MisfitFacts } from '../../db/visits.js';
import { misfitWords, noLongerFitsWords, refusalOf, refusedTick } from './tripMisfit.js';

const day = (year: number, month: number | null = null, d: number | null = null, more: Partial<EndDate> = {}): EndDate =>
  ({ year, month, day: d, span: null, circa: false, ...more });
const facts = (more: Partial<MisfitFacts>): MisfitFacts => ({
  cause: 'place', place: "Nelson's Pillar", work: null, ended: null, begins: null, left: null, came: null, closure: null, ...more,
});
const nelson = facts({ ended: { until: day(1966, 3, 8), ending: 'destroyed' } });

describe('why a date does not fit (#2653)', () => {
  it("says when Nelson's Pillar was destroyed, and asks again", () => {
    expect(refusalOf({ refused: nelson, tick: false })).toMatchObject({
      statusCode: 409, body: { error: "Nelson's Pillar was destroyed on 8 March 1966. When were you there?" },
    });
    expect(noLongerFitsWords(nelson)).toBe("Nelson's Pillar was destroyed on 8 March 1966. Change the date or remove this trip.");
  });

  it('words a gap, a place not built yet, and one with no end said', () => {
    expect(misfitWords(facts({
      place: 'Cathedral of Christ the Saviour',
      ended: { until: day(1931, 12, 5), ending: 'destroyed' }, begins: { from: day(2000), ahead: false },
    }))).toBe('Cathedral of Christ the Saviour was destroyed on 5 December 1931 and rebuilt in 2000.');
    expect(misfitWords(facts({ place: 'Sydney Opera House', begins: { from: day(1973), ahead: false } })))
      .toBe('Sydney Opera House was built in 1973.');
    // A start stated as an opening is worded as the card words it (#3355).
    const opened = { from: day(2012, 7, 5), property: 'P1619', ahead: false };
    expect(misfitWords(facts({ place: 'The Shard', begins: opened }))).toBe('The Shard opened on 5 July 2012.');
    // A museum in a railway station of 1900: the station's own opening is its building's, as the card reads.
    const station = { from: day(1900), property: 'P1619', ahead: false };
    expect(misfitWords(facts({ place: 'Musée d\'Orsay', begins: { ...station, founded: day(1986) } }))).toBe('Musée d\'Orsay was built in 1900.');
    expect(misfitWords(facts({ place: 'Musée d\'Orsay', begins: { ...station, founded: day(1900) } }))).toBe('Musée d\'Orsay opened in 1900.');
    expect(misfitWords(facts({ place: 'The Globe', ended: { until: day(1644), ending: 'demolished' }, begins: opened })))
      .toBe('The Globe was demolished in 1644 and reopened on 5 July 2012.');
    expect(misfitWords(facts({ ended: { until: day(1960, null, null, { span: 'decade' }), ending: null } })))
      .toBe("Nelson's Pillar stood until the 1960s.");
    expect(misfitWords(facts({ ended: { until: day(1966, null, null, { circa: true }), ending: 'removed' } })))
      .toBe("Nelson's Pillar was removed around 1966.");
    expect(misfitWords(facts({ place: "Old St. Peter's Basilica", begins: { from: day(320), ahead: false } })))
      .toBe("Old St. Peter's Basilica was built in AD 320.");
    expect(misfitWords(facts({ ended: { until: day(1503, null, null, { span: 'decade', circa: true }), ending: null } })))
      .toBe("Nelson's Pillar stood until about 1503.");
    // A circa end said with no preposition keeps its "about", and a span read as "about" says it once.
    expect(misfitWords(facts({ ended: { until: day(1966, null, null, { circa: true }), ending: null } })))
      .toBe("Nelson's Pillar stood until about 1966.");
    expect(misfitWords(facts({ ended: { until: day(-250, null, null, { span: 'century' }), ending: 'collapsed' } })))
      .toBe("Nelson's Pillar collapsed in the 3rd century BC.");
    expect(misfitWords(facts({
      ended: { until: day(1966), ending: 'collapsed' }, begins: { from: day(2003), ahead: false },
    }))).toBe("Nelson's Pillar collapsed in 1966 and was rebuilt in 2003.");
    // A rebuilding still ahead, refusing a trip dated before it opens.
    expect(misfitWords(facts({
      place: 'The old town hall', ended: { until: day(1945), ending: 'destroyed' }, begins: { from: day(2027), ahead: true },
    }))).toBe('The old town hall was destroyed in 1945. It opens again in 2027.');
  });

  it('refuses a tick before 1900, and on a place that has not opened says only when it opens', () => {
    expect(refusedTick(facts({
      place: "Old St. Peter's Basilica", ended: { until: day(1505), ending: 'demolished' },
    })).body).toEqual({ error: "Old St. Peter's Basilica was demolished in 1505. No visit can be recorded before 1900." });
    expect(refusedTick(facts({ place: 'Jeddah Tower', begins: { from: day(2030), ahead: true } })).body)
      .toEqual({ error: 'Jeddah Tower has not opened yet. It opens in 2030.' });
  });

  it('says how a work left its venue, and when it came, and asks when it was seen', () => {
    const concert = facts({
      cause: 'link', place: 'Isabella Stewart Gardner Museum', work: 'The Concert',
      left: { until: day(1990, 3, 18), ending: 'lost' },
    });
    expect(refusalOf({ refused: concert, tick: false }).body).toEqual({
      error: 'The Concert has been missing from Isabella Stewart Gardner Museum since 18 March 1990. When did you see it?',
    });
    expect(misfitWords({ ...concert, left: { until: day(1990, 3, 18), ending: 'stolen' } }))
      .toBe('The Concert was stolen from Isabella Stewart Gardner Museum on 18 March 1990.');
    expect(misfitWords({ ...concert, left: null, came: { from: day(1903) } }))
      .toBe('The Concert came to Isabella Stewart Gardner Museum in 1903.');
    expect(misfitWords({ ...concert, left: { until: day(1990, null, null, { circa: true }), ending: 'lost' } }))
      .toBe('The Concert has been missing from Isabella Stewart Gardner Museum since about 1990.');
    expect(misfitWords({ ...concert, left: { until: day(1990, null, null, { circa: true }), ending: null } }))
      .toBe('The Concert was at Isabella Stewart Gardner Museum until about 1990.');
  });

  it('says how long the Pergamon Museum is closed, and when it was', () => {
    const closed = (until: EndDate | { year: null }, ongoing: boolean, from = day(2023, 10, 23), ahead = false) => misfitWords(facts({
      cause: 'closed', place: 'Pergamon Museum', work: 'Pergamon Altar', closure: { from, until, ongoing, ahead },
    }));
    expect(closed(day(2027), true)).toBe('Pergamon Museum has been closed since 23 October 2023 and reopens in 2027.');
    expect(closed({ year: null }, true)).toBe('Pergamon Museum has been closed since 23 October 2023.');
    expect(closed(day(2024, 5), false)).toBe('Pergamon Museum was closed from 23 October 2023 until May 2024.');
    // A closure that has not begun, refusing a trip dated next year.
    expect(closed(day(2027, 1, 31), true, day(2027, 1, 1), true))
      .toBe('Pergamon Museum closes on 1 January 2027 and reopens on 31 January 2027.');
    expect(closed({ year: null }, true, day(2027, 1, 1), true)).toBe('Pergamon Museum closes on 1 January 2027.');
  });

  it('words a region from its period alone, and asks again (#2891)', () => {
    const southSudan = facts({ cause: 'region', place: 'South Sudan', begins: { from: day(2011, 7, 9), ahead: false } });
    expect(refusalOf({ refused: southSudan, tick: false }).body)
      .toEqual({ error: 'South Sudan has existed since 9 July 2011. When were you there?' });
    expect(noLongerFitsWords(southSudan)).toBe('South Sudan has existed since 9 July 2011. Change the date or remove this trip.');
    const artsakh = facts({ cause: 'region', place: 'Artsakh', ended: { until: day(2024, 1, 1), ending: null } });
    expect(refusalOf({ refused: artsakh, tick: false }).body)
      .toEqual({ error: 'Artsakh existed until 1 January 2024. When were you there?' });
    expect(misfitWords(facts({ cause: 'region', place: 'Estonian SSR', ended: { until: day(1991, 8), ending: null } })))
      .toBe('Estonian SSR existed until August 1991.');
    expect(refusedTick(facts({ cause: 'region', place: 'Kingdom of Sardinia', ended: { until: day(1861, 3, 17), ending: null } })).body)
      .toEqual({ error: 'Kingdom of Sardinia existed until 17 March 1861. No visit can be recorded before 1900.' });
    expect(misfitWords(facts({ cause: 'region', place: 'A new province', begins: { from: day(2027, 1, 1), ahead: true } })))
      .toBe('A new province does not exist yet. It begins on 1 January 2027.');
  });
});
