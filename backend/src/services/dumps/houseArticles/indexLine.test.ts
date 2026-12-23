import { describe, expect, it } from 'vitest';
import { shapeFindings } from '../shapeCheck.js';
import { editionStands, refuseThinEdition } from './articleBuild.js';
import { articleOfLine, INDEX_SHAPE } from './indexLine.js';

const page = (over: Record<string, unknown> = {}) => JSON.stringify({
  namespace: 0, title: 'Finca Vigía', wikibase_item: 'Q5449801', version: 12, opening_text: 'A house.', text: 'A house in Cuba.',
  redirect: [{ namespace: 0, title: 'Finca Vigia' }, { namespace: 2, title: 'A draft' }], outgoing_link: ['Ernest_Hemingway'], ...over,
});

describe('a line of a search index', () => {
  it('is an article with its item, its redirects and its links as a reader reads them', () => {
    expect(articleOfLine(page())).toEqual({
      item: 'Q5449801', title: 'Finca Vigía', redirects: ['Finca Vigia'], revision: 12, opening: 'A house.', text: 'A house in Cuba.', links: ['Ernest Hemingway'],
    });
    expect(articleOfLine(page({ opening_text: null }))?.opening).toBe('');
  });

  it('is no article where it names the next page, a redirect, another namespace or a page of no item', () => {
    for (const line of ['{"index": {"_id": 5090}}', '', page({ redirect_target: { title: 'Havana' } }), page({ namespace: 100 }), page({ wikibase_item: undefined })]) {
      expect(articleOfLine(line)).toBeNull();
    }
  });

  it('is judged by its shape: a redirect needs no text, an article does', () => {
    const sample = ['{"index": {"_id": 1}}', page(), page({ redirect_target: {}, text: undefined })];
    expect(shapeFindings(sample, INDEX_SHAPE)).toEqual([]);
    expect(shapeFindings([page({ text: undefined })], INDEX_SHAPE)[0]).toContain('in 1 of 1 records');
    expect(shapeFindings([page({ version: 'abc' })], INDEX_SHAPE)[0]).toContain('revision');
    expect(shapeFindings(['<html>'], INDEX_SHAPE)).toHaveLength(2);
  });
});

describe('what a build reads again', () => {
  const kept = { dumpDate: '2026-12-20', keptAt: new Date(), lookedFor: ['Q1', 'Q2'] };

  it('is an edition never kept, kept over four weeks before, or looked through for too few of the places of now', () => {
    expect(editionStands(undefined, '2026-12-20', [])).toBe(false);
    expect(editionStands(kept, '2027-01-17', ['Q2'])).toBe(true);
    expect(editionStands(kept, '2027-01-24', ['Q2'])).toBe(false);
    const more = (n: number) => ['Q2', ...Array.from({ length: n }, (_, i) => `Q99768${i}`)];
    expect(editionStands(kept, '2026-12-20', more(5))).toBe(true);
    expect(editionStands(kept, '2026-12-20', more(6))).toBe(false);
    // An older run than the one it was kept from is no reason either.
    expect(editionStands(kept, '2026-12-13', ['Q2'])).toBe(true);
  });

  it('is refused where more than a tenth of the places are missing, and more than a few', () => {
    expect(() => refuseThinEdition('lbwiki', 0, 5)).not.toThrow();
    expect(() => refuseThinEdition('enwiki', 900, 1000)).not.toThrow();
    expect(() => refuseThinEdition('enwiki', 899, 1000)).toThrow('held 899 of the 1000');
  });
});
