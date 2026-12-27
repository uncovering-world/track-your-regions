import { describe, expect, it } from 'vitest';
import { lettersOf, longestOfEach, proseOf } from './length.js';

/** How long an article about somebody is, and which two are kept (ADR-0336 decision 3). */

const prose = (wikitext: string) => proseOf(wikitext).replace(/\s+/g, ' ').trim();

describe('the length of an article', () => {
  it('counts letters of any script alike, never bytes: Cyrillic does not win by taking two to a letter', () => {
    const [russian, english] = ['Родился в Москве', 'He was born in Moscow'];
    expect(Buffer.byteLength(russian)).toBeGreaterThan(Buffer.byteLength(english));
    expect(lettersOf(russian)).toBe(14);
    expect(lettersOf(english)).toBe(17);
    expect(lettersOf('Málaga, 1881 — [[Mougins]]!')).toBe(13);
  });

  it('leaves out references, templates, tables and comments, whatever stands inside them', () => {
    expect(prose('Born<ref name="a">In {{cite|x}}</ref> in<ref name="a" /> Málaga<!-- {{ or <ref> -->.')).toBe('Born in Málaga .');
    expect(prose('{{Infobox|name=Picasso|born={{birth date|1881}}|}}He painted.')).toBe('He painted.');
    expect(prose('Before {| class="x"\n| cell {{!}} [[a]]\n{| inner |}\n|} after <REF>x</Ref>')).toBe('Before after');
    expect(prose('<references /> stays')).toBe('<references /> stays');
  });

  it('keeps the article after a part nobody closed, and an end that ends nothing', () => {
    expect(prose('One {{never closed two')).toBe('One {{never closed two');
    expect(prose('One <!-- never closed {{gone}} two')).toBe('One <!-- never closed two');
    expect(prose('{{outer {| open}} One }} two </ref>')).toBe('One }} two </ref>');
  });

  it('reads a page of nothing but marks in time', () => {
    const started = performance.now();
    lettersOf('{{'.repeat(200_000) + '|} '.repeat(200_000) + '<!--'.repeat(100_000) + '<ref '.repeat(100_000));
    expect(performance.now() - started).toBeLessThan(5000);
  });
});

describe('the two articles kept of a person', () => {
  const article = (person: string, wiki: 'enwiki' | 'ruwiki' | 'dewiki' | 'ukwiki', letters: number) => ({ person, wiki, letters });

  it('are the longest, whatever the edition, and one where there is one', () => {
    expect(longestOfEach([
      article('Q5593', 'enwiki', 50), article('Q5593', 'ruwiki', 10), article('Q5593', 'dewiki', 90), article('Q991', 'ukwiki', 1),
    ])).toEqual([article('Q5593', 'dewiki', 90), article('Q5593', 'enwiki', 50), article('Q991', 'ukwiki', 1)]);
  });

  it('are those of the editions named first where they are equally long', () => {
    expect(longestOfEach([article('Q991', 'ukwiki', 7), article('Q991', 'dewiki', 7), article('Q991', 'enwiki', 7)]).map(({ wiki }) => wiki)).toEqual(['enwiki', 'dewiki']);
  });
});
