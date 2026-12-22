import { describe, expect, it } from 'vitest';
import { lifeHomesSentence } from './runLog.js';
import type { LifeHomesTally } from './types.js';

const READ: LifeHomesTally = { articles: 11000, standing: 0, waiting: 0, studied: 0, articlesFailed: false, why: null, actsUnread: 0, actsWhy: null };

describe('the closing line on the houses of famous people (ADR-0293)', () => {
  it('says how many articles were read', () => {
    expect(lifeHomesSentence(READ)).toBe('. Articles read of places that may be a home: 11000');
  });

  it('says what stayed unread and why, whichever of the two did not answer', () => {
    expect(lifeHomesSentence({ ...READ, standing: 12, waiting: 340, articlesFailed: true }))
      .toBe('. Articles read of places that may be a home: 11000. Places left unread, as Wikipedia did not answer for some: '
        + '12 houses left as they are, 340 new places the next run reads');
    expect(lifeHomesSentence({ ...READ, waiting: 1, articlesFailed: true, why: 'spending-limit' }))
      .toContain('as Wikipedia did not answer for some and the AI spending limit was reached');
  });

  it('says of how many people it did not read what they did there', () => {
    expect(lifeHomesSentence({ ...READ, actsUnread: 3, actsWhy: 'failed' }))
      .toContain('. What the people did at the houses left unread, as Jev did not answer: 3, which the next run reads');
  });

  it('says how many houses were left out as places of study', () => {
    expect(lifeHomesSentence({ ...READ, studied: 4 }))
      .toBe('. Articles read of places that may be a home: 11000. Places where the person only studied, left out: 4');
  });

  it("says nothing of another source's run", () => {
    expect(lifeHomesSentence(undefined)).toBe('');
  });
});
