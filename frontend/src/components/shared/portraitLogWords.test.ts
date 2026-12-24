/** How a place's history reads a curator's change of a famous person's portrait (ADR-0316). */

import { describe, expect, it } from 'vitest';
import { formatPortraitChanged, portraitChange } from './portraitLogWords';

const at = (file: string) => `http://commons.wikimedia.org/wiki/Special:FilePath/${file}`;
const WIKIDATAS = { imageUrl: at('Khariton%20stamp.jpg'), chosen: false };
const CHOSEN = { imageUrl: at('Khariton%20%281930%29.jpg'), chosen: true };
const NONE = { imageUrl: null, chosen: true };
const act = (old: unknown, next: unknown) => ({ item: 'Q559844', person: 'Yulii Khariton', portrait: { old, new: next } });

describe('a changed portrait in the history', () => {
  it.each([
    ['another picture', WIKIDATAS, CHOSEN, 'Portrait of Yulii Khariton: "Khariton stamp.jpg from Wikidata" → "Khariton (1930).jpg"'],
    ['none', CHOSEN, NONE, 'Portrait of Yulii Khariton: "Khariton (1930).jpg" → "no portrait"'],
    ['Wikidata\'s again', NONE, WIKIDATAS, 'Portrait of Yulii Khariton: "no portrait" → "Khariton stamp.jpg from Wikidata"'],
    ['Wikidata\'s, which has none', CHOSEN, null, 'Portrait of Yulii Khariton: "Khariton (1930).jpg" → "none from Wikidata"'],
  ])('reads %s', (_what, old, next, words) => {
    expect(formatPortraitChanged(act(old, next))).toBe(words);
  });

  it('names a file whose address does not decode as it stands', () => {
    expect(portraitChange(act(null, { imageUrl: at('100%.jpg'), chosen: true }))?.after).toBe('100%.jpg');
  });

  it('reads nothing of details of another shape', () => {
    expect(formatPortraitChanged({ person: 'Yulii Khariton' })).toBeNull();
    expect(formatPortraitChanged({ portrait: { old: null, new: null } })).toBeNull();
    expect(portraitChange({ person: 'Yulii Khariton', portrait: { old: null } })).toBeNull();
  });
});
