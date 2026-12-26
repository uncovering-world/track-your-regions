import { describe, expect, it } from 'vitest';
import { partYearsSentence } from './runLog.js';

/** What a World Heritage run's closing line says of the years its extended sites' parts joined (#3562). */

describe('the years the parts joined', () => {
  it('are counted, with those not known', () => {
    expect(partYearsSentence({ parts: 996, known: 921, unread: 0, unwritten: 0, why: null }))
      .toBe('. Parts of extended sites: 921 of 996 with the year they joined the List, 75 not known');
    expect(partYearsSentence({ parts: 7, known: 7, unread: 0, unwritten: 0, why: null }))
      .toBe('. Parts of extended sites: 7 of 7 with the year they joined the List');
  });

  it('name what kept the articles unread', () => {
    expect(partYearsSentence({ parts: 996, known: 61, unread: 900, unwritten: 0, why: 'not-configured' })).toMatch(/935 not known\. Left for the next run, as no JEV_API_KEY is set: 900$/);
    expect(partYearsSentence({ parts: 10, known: 4, unread: 6, unwritten: 0, why: 'articles' })).toContain('as Wikipedia did not give their articles: 6');
    expect(partYearsSentence({ parts: 10, known: 4, unread: 6, unwritten: 0, why: 'spending-limit' })).toMatch(/spending limit.*: 6$/);
    // A spent share is the run's own doing, and never put on Wikipedia.
    expect(partYearsSentence({ parts: 10, known: 4, unread: 6, unwritten: 0, why: 'requests' })).toMatch(/, as this run asked Wikipedia as often as it may: 6$/);
    expect(partYearsSentence({ parts: 10, known: 4, unread: 6, unwritten: 0, why: 'cancelled' })).toMatch(/, as Cancel stopped the reading: 6$/);
  });

  it('say what failed, and that the next run does it', () => {
    expect(partYearsSentence({ parts: 10, known: 4, unread: 6, unwritten: 0, why: 'step' })).toContain('as the reading failed, which the backend log explains: 6');
    expect(partYearsSentence({ parts: 10, known: 8, unread: 0, unwritten: 2, why: null })).toMatch(/2 not known\. Years worked out and not written: 2\. The backend log says why, and the next run writes them$/);
    expect(partYearsSentence({ parts: 0, known: 0, unread: 0, unwritten: 0, why: null, failed: true })).toMatch(/were not worked out\. The step failed.* the next run does it$/);
  });

  it('are named where the list told of none, and not spoken of by a run that dates no parts', () => {
    expect(partYearsSentence(undefined)).toBe('');
    expect(partYearsSentence({ parts: 0, known: 0, unread: 0, unwritten: 0, why: null })).toBe('. Parts of extended sites: none, by the list this run read and the parts the catalogue holds');
  });
});
