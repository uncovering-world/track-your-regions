import { describe, expect, it } from 'vitest';
import { articleYearsSentence } from './runLog.js';

/** What a run's closing line says of the articles on when its places were finished (#3477). */
describe('the articles on when places were finished', () => {
  it('are named only where some were not read, with the cause', () => {
    expect(articleYearsSentence(undefined)).toBe('');
    expect(articleYearsSentence({ places: 7606, unread: 0, why: null })).toBe('');
    expect(articleYearsSentence({ places: 7606, unread: 106, why: 'requests' })).toBe(
      '. Places whose Wikipedia article was not read for the year they were finished, as this run asked Wikipedia as often as it may: '
      + '106 of 7606. They keep their dates, and the next run reads the articles');
  });
});
