import { describe, expect, it } from 'vitest';
import { lifeHomesSentence } from './runLog.js';
import type { LifeHomesTally } from './types.js';

const READ: LifeHomesTally = {
  articles: 11000, standing: 0, waiting: 0, namesakes: 0, posts: 0, undrawn: 0, studied: 0, noArticle: 0, unknown: 0, why: null, actsUnread: 0,
  addresses: { wikidata: { gained: 0, changed: 0, lost: 0 }, osm: { gained: 0, changed: 0, lost: 0 } }, calls: 0, usd: 0, limitUsd: 0.5,
  photos: { given: 18, unread: 0 },
};
const PHOTOS_GIVEN = '. Places shown by a photo of Commons, as their source names no picture: 18';
const NOTHING_ASKED = `. Jev was asked nothing${PHOTOS_GIVEN}`;

describe('the closing line on the houses of famous people (ADR-0293)', () => {
  it('says how many articles were read, and that Jev was asked nothing', () => {
    expect(lifeHomesSentence(READ)).toBe(`. Articles read of places that may be a home: 11000${NOTHING_ASKED}`);
  });

  it('says what stayed unread, and whether the next run or a newer copy reads it', () => {
    expect(lifeHomesSentence({ ...READ, standing: 12, noArticle: 340 }))
      .toBe('. Articles read of places that may be a home: 11000. Houses left as they are, as this run could not tell whose they were: 12. '
        + `New places whose article the copy does not hold: 340. They wait for a newer copy${NOTHING_ASKED}`);
    expect(lifeHomesSentence({ ...READ, waiting: 2, why: 'spending-limit' }))
      .toContain('. New places left unread, as the AI spending limit was reached: 2, which the next run reads');
    expect(lifeHomesSentence({ ...READ, standing: 12, why: 'not-configured' }))
      .toContain('could not tell whose they were: 12. Articles left unread, as no JEV_API_KEY is set');
  });

  it('says of how many people it did not read what they did there', () => {
    const line = lifeHomesSentence({ ...READ, actsUnread: 3, why: 'failed' });
    expect(line).toContain('. What the people did at the houses left unread, as Jev did not answer: 3, which the next run reads');
    expect(line).not.toContain('Articles left unread');
  });

  it('says how often an article meant a namesake (ADR-0317)', () => {
    expect(lifeHomesSentence({ ...READ, namesakes: 85 })).toContain(". Times an article meant somebody else of a person's name: 85");
    expect(lifeHomesSentence(READ)).not.toContain('somebody else');
  });

  it('says how often somebody was left out as there for a post alone (ADR-0327)', () => {
    expect(lifeHomesSentence({ ...READ, posts: 22 })).toContain('. Times somebody on no list was left out, as there for a post alone: 22');
    expect(lifeHomesSentence(READ)).not.toContain('post');
  });

  it('says how many houses were left out as nobody there draws a traveller (ADR-0328)', () => {
    expect(lifeHomesSentence({ ...READ, undrawn: 241 }))
      .toContain('. Houses left out, as nobody there is on a list or draws a traveller by what they did: 241');
    expect(lifeHomesSentence(READ)).not.toContain('draws');
  });

  it('says how many calls the run made, what they cost, and that it stopped at its own limit', () => {
    expect(lifeHomesSentence({ ...READ, calls: 5300, usd: 0.4049 })).toMatch(/\. Jev was asked 5300 times for \$0\.40, of the \$0\.50 a run may spend\. Places shown/);
    expect(lifeHomesSentence({ ...READ, calls: 1, usd: 0.00004 })).toContain('. Jev was asked 1 time for less than $0.01, of');
    // Twelve calls that failed.
    expect(lifeHomesSentence({ ...READ, calls: 12, usd: 0 })).toContain('12 times for $0.00');
    expect(lifeHomesSentence({ ...READ, waiting: 700, why: 'run-limit', calls: 9000, usd: 0.5 }))
      .toContain('. New places left unread, as this run spent all it may: 700, which the next run reads. Jev was asked 9000 times for $0.50');
  });

  it('says how many linked articles nobody was asked about', () => {
    expect(lifeHomesSentence({ ...READ, unknown: 103 }))
      .toContain('. Linked articles not asked about, as the Wikidata copy does not hold them: 103');
  });

  it('says how many houses were left out as places of study', () => {
    expect(lifeHomesSentence({ ...READ, studied: 4 }))
      .toBe(`. Articles read of places that may be a home: 11000. Places where the person only studied, left out: 4${NOTHING_ASKED}`);
  });

  it('says what it changes of the addresses, by who gives them (#1193)', () => {
    expect(lifeHomesSentence({ ...READ, addresses: { wikidata: { gained: 865, changed: 0, lost: 2 }, osm: { gained: 0, changed: 0, lost: 0 } } }))
      .toBe(`. Articles read of places that may be a home: 11000. Addresses from Wikidata: 865 new, 0 changed, 2 removed${NOTHING_ASKED}`);
    expect(lifeHomesSentence({ ...READ, addresses: { ...READ.addresses, osm: { gained: 0, changed: 1, lost: 0 } } }))
      .toContain('. Addresses from the map: 0 new, 1 changed, 0 removed');
    expect(lifeHomesSentence(READ)).not.toContain('Addresses');
  });

  it("says nothing of another source's run", () => {
    expect(lifeHomesSentence(undefined)).toBe('');
  });
});
