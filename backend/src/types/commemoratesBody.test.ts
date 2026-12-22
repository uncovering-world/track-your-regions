/**
 * What a curator's list of whom a place commemorates may hold (#2144): the
 * shape the runs store, and nothing a card would render as a link it should
 * not be.
 */

import { describe, expect, it } from 'vitest';
import { editExperienceBodySchema } from './index.js';
import { isWikipediaArticleUrl } from './urlSafety.js';

// The Lincoln Memorial commemorates Abraham Lincoln (Q91).
const LINCOLN = { item: 'Q91', label: 'Abraham Lincoln', articleUrl: 'https://en.wikipedia.org/wiki/Abraham_Lincoln' };

const parse = (commemorates: unknown) => editExperienceBodySchema.safeParse({ commemorates });

describe("a curator's list of whom a place commemorates", () => {
  it('takes subjects in the shape a run stores, an article or none, and the empty list', () => {
    expect(parse([LINCOLN, { item: 'Q15193', label: 'Alexander I of Russia', articleUrl: null }]).success).toBe(true);
    // India Gate with every stray subject removed: the curator's word that it names nobody.
    expect(parse([]).data).toEqual({ commemorates: [] });
  });

  it('stores the label tidied, as every name is', () => {
    expect(parse([{ ...LINCOLN, label: '  Abraham   Lincoln ' }]).data?.commemorates?.[0].label).toBe('Abraham Lincoln');
  });

  it('takes who somebody was, as the search showed it (#3363)', () => {
    expect(parse([{ ...LINCOLN, description: ' president of  the United States ' }]).data?.commemorates?.[0].description).toBe('president of the United States');
  });

  it.each([
    ['an item that is not one', { ...LINCOLN, item: 'Lincoln' }],
    ['a property', { ...LINCOLN, item: 'P91' }],
    ['an item with a leading zero', { ...LINCOLN, item: 'Q091' }],
    ['no label', { ...LINCOLN, label: '   ' }],
    ['a label longer than Wikidata allows', { ...LINCOLN, label: 'A'.repeat(251) }],
    ['an article on another site', { ...LINCOLN, articleUrl: 'https://example.com/wiki/Abraham_Lincoln' }],
    ['a page of no edition', { ...LINCOLN, articleUrl: 'https://www.wikipedia.org/wiki/Abraham_Lincoln' }],
    ['an article over plain http', { ...LINCOLN, articleUrl: 'http://en.wikipedia.org/wiki/Abraham_Lincoln' }],
    ['a page that is not an article', { ...LINCOLN, articleUrl: 'https://en.wikipedia.org/w/index.php?title=Abraham_Lincoln' }],
    ['a javascript: address', { ...LINCOLN, articleUrl: 'javascript:alert(1)' }],
    ['a javascript: address with a tab in its scheme', { ...LINCOLN, articleUrl: 'java\tscript:alert(1)//en.wikipedia.org/wiki/X' }],
    ['a description longer than Wikidata allows', { ...LINCOLN, description: 'p'.repeat(251) }],
    ['an empty description', { ...LINCOLN, description: ' ' }],
    ['a key the stored value does not have', { ...LINCOLN, via: 'curator' }],
  ])('refuses %s', (_name, subject) => {
    expect(parse([subject]).success).toBe(false);
  });

  it('takes the form a figure is shown in, tidied and without the "as" the card adds (#2485)', () => {
    // The Lady Godiva equestrian statue depicts Lady Godiva (Q106077) as an equestrian.
    const godiva = { item: 'Q106077', label: 'Lady Godiva', articleUrl: null };
    expect(parse([{ ...godiva, role: '  as  equestrian ' }]).data?.commemorates).toEqual([{ ...godiva, role: 'equestrian' }]);
    expect(parse([godiva]).data?.commemorates).toEqual([godiva]);
    expect(parse([{ ...godiva, role: 'e'.repeat(61) }]).success).toBe(false);
    expect(parse([{ ...godiva, role: 7 }]).success).toBe(false);
  });

  it('refuses one subject named twice', () => {
    expect(parse([LINCOLN, { ...LINCOLN, label: 'Lincoln' }]).success).toBe(false);
  });

  it("refuses an item or an article longer than the subject's row holds, rather than failing the write (#2650)", () => {
    expect(parse([{ ...LINCOLN, item: `Q${'1'.repeat(15)}` }]).success).toBe(true);
    expect(parse([{ ...LINCOLN, item: `Q${'1'.repeat(16)}` }]).success).toBe(false);
    // A fragment passes as an article, and is kept with it.
    const fragment = (length: number) => `${LINCOLN.articleUrl}#${'a'.repeat(length - LINCOLN.articleUrl.length - 1)}`;
    expect(parse([{ ...LINCOLN, articleUrl: fragment(1000) }]).success).toBe(true);
    expect(parse([{ ...LINCOLN, articleUrl: fragment(1001) }]).success).toBe(false);
  });
});

describe('a Wikipedia article', () => {
  it.each([
    ['https://en.wikipedia.org/wiki/Abraham_Lincoln', true],
    ['https://en.wikipedia.org/wiki/Bardo_National_Museum_(Tunis)', true],
    ['https://de.wikipedia.org/wiki/Istv%C3%A1n_Fekete', true],
    ['https://be-tarask.wikipedia.org/wiki/X', true],
    ['https://www.wikipedia.org/wiki/Abraham_Lincoln', false],
    ['https://en.m.wikipedia.org/wiki/Abraham_Lincoln', false],
    ['https://en.wikipedia.org/wiki/', false],
    ['https://en.wikipedia.org.example.com/wiki/Abraham_Lincoln', false],
    ['https://user@en.wikipedia.org/wiki/Abraham_Lincoln', false],
    ['https://en.wikipedia.org:8443/wiki/Abraham_Lincoln', false],
    ['JAVASCRIPT:alert(1)', false],
    ['/wiki/Abraham_Lincoln', false],
  ])('%s → %s', (value, expected) => {
    expect(isWikipediaArticleUrl(value)).toBe(expected);
  });
});

describe("a curator's correction of a famous person's marker (ADR-0279)", () => {
  // Giacomo Leopardi (Q172599) died at the house his marker in Naples stands on.
  const LEOPARDI = { item: 'Q172599', label: 'Giacomo Leopardi', articleUrl: null };

  it('takes what each person did there from the closed list, and only on Commemorates', () => {
    expect(parse([{ ...LEOPARDI, acts: ['died'], near: false }]).success).toBe(true);
    expect(parse([{ ...LEOPARDI, acts: [] }]).success).toBe(true);
    expect(parse([{ ...LEOPARDI, acts: ['died'], untilYear: 1837 }]).success).toBe(true);
    expect(parse([{ ...LEOPARDI, acts: ['lived'], fromYear: 1837, untilYear: 1833 }]).success).toBe(false);
    expect(parse([{ ...LEOPARDI, acts: ['lived'], fromYear: 0 }]).success).toBe(false);
    expect(parse([{ ...LEOPARDI, acts: [], fromYear: 1833 }]).success).toBe(true);
    expect(parse([{ ...LEOPARDI, fromYear: 1833 }]).success).toBe(false);
    expect(parse([{ ...LEOPARDI, untilYear: 1837 }]).success).toBe(false);
    expect(parse([{ ...LEOPARDI, acts: ['married'] }]).success).toBe(false);
    expect(editExperienceBodySchema.safeParse({ depicts: [{ ...LEOPARDI, acts: ['died'] }] }).success).toBe(false);
  });

  it('takes an inscription longer than the map keeps, trimmed, and an emptied one', () => {
    expect(editExperienceBodySchema.safeParse({ inscription: ` ${'a'.repeat(400)}\n` }).data).toEqual({ inscription: 'a'.repeat(400) });
    expect(editExperienceBodySchema.safeParse({ inscription: '' }).data).toEqual({ inscription: '' });
    expect(editExperienceBodySchema.safeParse({ inscription: 'a'.repeat(2001) }).success).toBe(false);
  });
});

// Big Vishnu (Q12498977) shows Vishnu (Q11380) riding Garuda (Q188676).
const VISHNU = { item: 'Q11380', label: 'Vishnu', articleUrl: 'https://en.wikipedia.org/wiki/Vishnu' };
const GARUDA = { item: 'Q188676', label: 'Garuda', articleUrl: 'https://en.wikipedia.org/wiki/Garuda' };

describe("a curator's list of the figures a work depicts (#2421)", () => {
  it('takes the same shape as whom a place commemorates, and the empty list', () => {
    expect(editExperienceBodySchema.safeParse({ depicts: [VISHNU, GARUDA] }).success).toBe(true);
    expect(editExperienceBodySchema.safeParse({ depicts: [] }).data).toEqual({ depicts: [] });
    expect(editExperienceBodySchema.safeParse({ depicts: [{ ...VISHNU, articleUrl: 'javascript:alert(1)' }] }).success).toBe(false);
  });

  it('takes a subject moved from one line to the other, and refuses one on both', () => {
    expect(editExperienceBodySchema.safeParse({ commemorates: [LINCOLN], depicts: [VISHNU] }).success).toBe(true);
    const both = editExperienceBodySchema.safeParse({ commemorates: [VISHNU], depicts: [VISHNU, GARUDA] });
    expect(both.success).toBe(false);
    expect(both.error?.issues[0].path).toEqual(['depicts']);
  });
});
