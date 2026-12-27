import { describe, expect, it } from 'vitest';
import { lifeMarkersSentence } from './runLog.js';

const NO_PHOTOS = { fromPhotos: 0, photosStanding: 0, photosWaiting: 0, studied: 0 };
const ACTS_READ = { ...NO_PHOTOS, actsUnread: 0, actsWhy: null };

describe('the closing line on markers of famous people that could not be read (ADR-0277)', () => {
  it('says how many have no inscription', () => {
    expect(lifeMarkersSentence({ silent: 641, standing: 0, waiting: 0, why: null, ...ACTS_READ }))
      .toBe('. Markers without an inscription on OpenStreetMap: 0 told by a photo on Commons, 641 by nothing');
  });

  it('says how many a photo speaks for, and beside how many the photos were not read (ADR-0294)', () => {
    expect(lifeMarkersSentence({ silent: 609, standing: 0, waiting: 0, why: null, ...ACTS_READ, fromPhotos: 24, photosStanding: 2, photosWaiting: 5 }))
      .toBe('. Markers without an inscription on OpenStreetMap: 24 told by a photo on Commons, 609 by nothing, and 7 whose photos the copy of Commons was not looked through for: '
        + '2 on places left as they are, 5 left out');
  });

  it('says how many places it left out as places of study alone', () => {
    expect(lifeMarkersSentence({ silent: 1, standing: 0, waiting: 0, why: null, ...ACTS_READ, studied: 12 }))
      .toContain('by nothing. Places where the person only studied, left out: 12');
  });

  it('says why others were not read, how many places stand and how many markers wait', () => {
    expect(lifeMarkersSentence({ silent: 641, standing: 609, waiting: 1, why: 'not-configured', ...ACTS_READ }))
      .toBe('. Markers without an inscription on OpenStreetMap: 0 told by a photo on Commons, 641 by nothing. Inscriptions left unread, as no JEV_API_KEY is set: '
        + '609 on places left as they are, 1 on new markers the next run reads');
    expect(lifeMarkersSentence({ silent: 0, standing: 1, waiting: 0, why: 'spending-limit', ...ACTS_READ })).toContain('as the AI spending limit was reached');
    expect(lifeMarkersSentence({ silent: 0, standing: 0, waiting: 2, why: 'failed', ...ACTS_READ })).toContain('as Jev did not answer');
  });

  it('says of how many people it did not read what they did there', () => {
    expect(lifeMarkersSentence({ silent: 641, standing: 0, waiting: 0, why: null, ...NO_PHOTOS, actsUnread: 3, actsWhy: 'failed' }))
      .toBe('. Markers without an inscription on OpenStreetMap: 0 told by a photo on Commons, 641 by nothing. What the people did at the markers left unread, as Jev did not answer: '
        + '3, which the next run reads');
  });

  it("says nothing of another source's run", () => {
    expect(lifeMarkersSentence(undefined)).toBe('');
  });
});
