import { describe, expect, it } from 'vitest';
import { lifeMarkersSentence } from './runLog.js';

const ACTS_READ = { actsUnread: 0, actsWhy: null };

describe('the closing line on markers of famous people that could not be read (ADR-0277)', () => {
  it('says how many have no inscription', () => {
    expect(lifeMarkersSentence({ silent: 641, standing: 0, waiting: 0, why: null, ...ACTS_READ }))
      .toBe('. Markers without an inscription on OpenStreetMap, not read: 641');
  });

  it('says why others were not read, how many places stand and how many markers wait', () => {
    expect(lifeMarkersSentence({ silent: 641, standing: 609, waiting: 1, why: 'not-configured', ...ACTS_READ }))
      .toBe('. Markers without an inscription on OpenStreetMap, not read: 641. Inscriptions left unread, as no JEV_API_KEY is set: '
        + '609 on places left as they are, 1 on new markers the next run reads');
    expect(lifeMarkersSentence({ silent: 0, standing: 1, waiting: 0, why: 'spending-limit', ...ACTS_READ })).toContain('as the AI spending limit was reached');
    expect(lifeMarkersSentence({ silent: 0, standing: 0, waiting: 2, why: 'failed', ...ACTS_READ })).toContain('as Jev did not answer');
  });

  it('says of how many people it did not read what they did there', () => {
    expect(lifeMarkersSentence({ silent: 641, standing: 0, waiting: 0, why: null, actsUnread: 3, actsWhy: 'failed' }))
      .toBe('. Markers without an inscription on OpenStreetMap, not read: 641. What the people did at the markers left unread, as Jev did not answer: '
        + '3, which the next run reads');
  });

  it("says nothing of another source's run", () => {
    expect(lifeMarkersSentence(undefined)).toBe('');
  });
});
