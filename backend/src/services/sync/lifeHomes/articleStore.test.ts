import { describe, expect, it, vi } from 'vitest';
import { articleOf } from './articleStore.js';

vi.mock('../../../db/index.js', () => ({ pool: {} }));

describe('which of its articles a place is read by', () => {
  it('is the English one, else the first of the editions read, else none', () => {
    expect(articleOf({ dewiki: 'Haus', enwiki: 'House' })).toEqual({ wiki: 'enwiki', title: 'House' });
    expect(articleOf({ ukwiki: 'Будинок', ruwiki: 'Дом' })).toEqual({ wiki: 'ruwiki', title: 'Дом' });
    expect(articleOf({ bewiki: 'Дом', ukwiki: 'Будинок' })).toEqual({ wiki: 'ukwiki', title: 'Будинок' });
    expect(articleOf({ bewiki: 'Дом' })).toBeNull();
    expect(articleOf({})).toBeNull();
  });
});
