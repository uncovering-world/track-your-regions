import { describe, expect, it } from 'vitest';
import { lifeHomesSentence } from './runLog.js';
import type { LifeHomesTally } from './types.js';

const READ: LifeHomesTally = {
  articles: 11000, standing: 0, waiting: 0, namesakes: 0, studied: 0, noArticle: 0, unknown: 0, why: null, actsUnread: 0,
};

describe('the closing line on the houses of famous people (ADR-0293)', () => {
  it('says how many articles were read', () => {
    expect(lifeHomesSentence(READ)).toBe('. Articles read of places that may be a home: 11000');
  });

  it('says what stayed unread, and whether the next run or a newer copy reads it', () => {
    expect(lifeHomesSentence({ ...READ, standing: 12, noArticle: 340 }))
      .toBe('. Articles read of places that may be a home: 11000. Houses left as they are, as this run could not tell whose they were: 12. '
        + 'New places whose article the copy does not hold: 340. They wait for a newer copy');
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

  it('says how many linked articles nobody was asked about', () => {
    expect(lifeHomesSentence({ ...READ, unknown: 103 }))
      .toContain('. Linked articles not asked about, as the Wikidata copy does not hold them: 103');
  });

  it('says how many houses were left out as places of study', () => {
    expect(lifeHomesSentence({ ...READ, studied: 4 }))
      .toBe('. Articles read of places that may be a home: 11000. Places where the person only studied, left out: 4');
  });

  it("says nothing of another source's run", () => {
    expect(lifeHomesSentence(undefined)).toBe('');
  });
});
