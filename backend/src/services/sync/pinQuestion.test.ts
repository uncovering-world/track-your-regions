import { describe, expect, it } from 'vitest';
import { why, type AdmissionWhy } from '@tyr/shared/admission';
import { asksAgain, stillAsks } from './pinQuestion.js';

/**
 * The pins on the development catalogue, and what a run could say about each
 * next (#1367). A run's view is a verdict and why, a code and its figures
 * (#2650): the same code and the same asked figures are the same question,
 * whatever a count or a bar did.
 */

const GARDNER_WHY = why('works-unseen', { works: ['The Storm on the Sea of Galilee'] });
/** The Isabella Stewart Gardner Museum, put back into Art Museums over the rule's refusal. */
const GARDNER = { answer: 'admitted', answered: { verdict: 'refused', why: GARDNER_WHY } } as const;
/** The British Museum, kept out of Art Museums by a confirmation. */
const BRITISH_MUSEUM = {
  answer: 'refused',
  answered: { verdict: 'refused', why: why('editorial', { note: 'British Museum — typed art museum on Wikidata' }) },
} as const;
/** An arrival a curator refused, which the run had admitted. */
const REFUSED_ARRIVAL = { answer: 'refused', answered: { verdict: 'admitted', why: null } } as const;

describe('whether a run asks about a pin again', () => {
  it('holds a put-back the run refuses for the reason it answered', () => {
    expect(asksAgain(GARDNER, { verdict: 'refused', why: GARDNER_WHY })).toBe(false);
  });

  it('asks about a put-back the run refuses for another reason', () => {
    expect(asksAgain(GARDNER, { verdict: 'refused', why: why('site-not-venue', { classes: ['museum'] }) })).toBe(true);
  });

  it('asks nothing once the rule admits what the curator put back', () => {
    expect(asksAgain(GARDNER, { verdict: 'admitted', why: null })).toBe(false);
  });

  it('asks about a confirmed refusal the rule would now admit', () => {
    expect(asksAgain(BRITISH_MUSEUM, { verdict: 'admitted', why: null })).toBe(true);
  });

  it('asks nothing when a confirmed refusal is refused for another reason', () => {
    expect(asksAgain(BRITISH_MUSEUM, { verdict: 'refused', why: why('painting-share', { paintings: 0, sculptures: 4 }) }))
      .toBe(false);
  });

  it('holds a refused arrival the run still admits, and one the rule now refuses too', () => {
    expect(asksAgain(REFUSED_ARRIVAL, { verdict: 'admitted', why: null })).toBe(false);
    expect(asksAgain(REFUSED_ARRIVAL, { verdict: 'refused', why: why('not-this-kind', { label: 'archaeological site' }) })).toBe(false);
  });

  it('asks nothing about a pin that recorded no view', () => {
    expect(asksAgain({ answer: 'admitted', answered: null }, { verdict: 'refused', why: why('no-class') })).toBe(false);
  });

  it('asks nothing about a put-back answered over no reason once a run gives one, nor where a run could not tell (#3887)', () => {
    const before = { answer: 'admitted', answered: { verdict: 'refused', why: why('not-in-run') } } as const;
    expect(asksAgain(before, { verdict: 'refused', why: why('no-famous-work', { works: ['Angelus Novus'], editions: [13], line: 22 }) })).toBe(false);
    expect(asksAgain({ ...before, answered: { verdict: 'refused', why: why('only-studied') } }, { verdict: 'refused', why: why('not-in-run') })).toBe(false);
    expect(asksAgain({ ...before, answer: 'refused' }, { verdict: 'admitted', why: null })).toBe(true);
  });

  it('asks about a pin answered before reasons were codes only when the verdict changes', () => {
    // Its view says refused with no code: a run that still refuses it, for any reason, asks nothing.
    const before = { answer: 'admitted', answered: { verdict: 'refused', why: null } } as const;
    expect(asksAgain(before, { verdict: 'refused', why: why('below-world-bars', { editions: 24, guide: false, atlas: false, heritage: false }) }))
      .toBe(false);
    const confirmed = { answer: 'refused', answered: { verdict: 'refused', why: null } } as const;
    expect(asksAgain(confirmed, { verdict: 'admitted', why: null })).toBe(true);
  });
});

describe('the same question in other figures (#2430, #2650)', () => {
  // Aqua Claudia, put back into Archaeology on 2 Nov: 24 Wikipedia editions, 46,234 readers a year, no guide.
  const answered = why('below-world-bars', { editions: 24, readers: 46234, guide: false, atlas: false, heritage: false });
  const pin = { answer: 'admitted', answered: { verdict: 'refused', why: answered } } as const;

  it('asks nothing when only a count ticked or the bars moved', () => {
    // 10 Nov: readers fell, and the bars' list of marks grew a line, which the code does not spell.
    expect(asksAgain(pin, { verdict: 'refused', why: { ...answered, evidence: { ...answered.evidence, readers: 45185 } } })).toBe(false);
    // A count only as last read is the same count.
    expect(asksAgain(pin, { verdict: 'refused', why: { ...answered, evidence: { ...answered.evidence, readersAsLastRead: true } } }))
      .toBe(false);
  });

  it('asks when a fact the curator weighed changed, or the refusal is of another kind', () => {
    expect(asksAgain(pin, { verdict: 'refused', why: { ...answered, evidence: { ...answered.evidence, guide: true } } })).toBe(true);
    // The Flame of Liberty, put back over the fame line and now refused for its class.
    expect(asksAgain(pin, { verdict: 'refused', why: why('no-class') })).toBe(true);
  });

  it('asks when the rule names another class or work, and not when it names the same', () => {
    // Villa Farnesina, put back into Art Museums over "site, not a venue: villa".
    const villa = { answer: 'admitted', answered: { verdict: 'refused', why: why('site-not-venue', { classes: ['villa'] }) } } as const;
    expect(asksAgain(villa, { verdict: 'refused', why: why('site-not-venue', { classes: ['villa'] }) })).toBe(false);
    expect(asksAgain(villa, { verdict: 'refused', why: why('site-not-venue', { classes: ['villa'], namedBy: 'Galatea' }) })).toBe(true);
  });

  it('asks nothing when the asked classes come back in another order, and asks when one changes', () => {
    // A cathedral Wikidata files as a church building and a Catholic cathedral, in either row order.
    const classes = ['church building', 'Catholic cathedral'];
    const pin = { answer: 'admitted', answered: { verdict: 'refused', why: why('site-not-venue', { classes }) } } as const;
    expect(asksAgain(pin, { verdict: 'refused', why: why('site-not-venue', { classes: [...classes].reverse() }) })).toBe(false);
    expect(asksAgain(pin, { verdict: 'refused', why: why('site-not-venue', { classes: ['church building', 'basilica'] }) })).toBe(true);
  });
});

describe('stillAsks', () => {
  const site = why('site-not-venue', { classes: ['villa'] });
  const refused = (reason: AdmissionWhy) => ({ verdict: 'refused', why: reason }) as const;
  const standing = (question: AdmissionWhy) => ({ question: refused(question), answeredWhy: site });

  it('closes a question that gave no reason once the run is back at the one the curator answered (#3887)', () => {
    expect(stillAsks(standing(why('not-in-run')), refused(site))).toBe(false);
    expect(stillAsks(standing(why('not-in-run')), refused(why('no-class')))).toBe(true);
    expect(stillAsks(standing(why('no-class')), refused(why('not-in-run')))).toBe(true);
  });

  it('keeps a question an admin had asked in the words the curator answered (#1370)', () => {
    expect(stillAsks(standing(site), refused(site))).toBe(true);
    expect(stillAsks(standing(site), refused(why('no-class')))).toBe(false);
    // Nor is it moved off by a run that could not tell, whatever was answered.
    expect(stillAsks({ question: refused(site), answeredWhy: why('not-in-run') }, refused(why('not-in-run')))).toBe(true);
    expect(stillAsks({ question: null, answeredWhy: site }, refused(site))).toBe(false);
  });
});
