import { describe, expect, it } from 'vitest';
import { readerWebsite, websiteWords } from './websites';

/** The addresses as Wikidata's items state them (copy of 2026-12-21). */
const MAURITSHUIS = [
  { url: 'https://www.mauritshuis.nl', languages: ['nl'] }, { url: 'https://www.mauritshuis.nl/en/', languages: ['en'] },
];
const FINLAND = [
  { url: 'https://www.kansallismuseo.fi/', languages: ['mul'] }, { url: 'https://www.kansallismuseo.fi/fi/', languages: ['fi'] },
  { url: 'https://www.kansallismuseo.fi/sv/', languages: ['sv'] }, { url: 'https://www.kansallismuseo.fi/en/', languages: ['en'] },
];
const HONGANJI = [
  { url: 'https://www.hongwanji.or.jp/english/hongwanji/', languages: ['en'] }, { url: 'https://www.hongwanji.kyoto/', languages: ['ja', 'en'] },
];
const RUSSIAN_CHURCH = [
  { url: 'https://eglise-russe.ch/fr/home-fr', languages: ['fr'] }, { url: 'https://eglise-russe.ch/ru/home-ru/', languages: ['ru'] },
];

describe('readerWebsite', () => {
  it.each([
    ['a reader of English', ['en'], 'https://www.mauritshuis.nl/en/', 'en'],
    ['a reader of Dutch', ['nl', 'en'], 'https://www.mauritshuis.nl', 'nl'],
    ['a reader of German, who reads English next', ['de', 'en'], 'https://www.mauritshuis.nl/en/', 'en'],
  ])("opens the Mauritshuis's own site for %s", (_, order, url, language) => {
    expect(readerWebsite('https://www.mauritshuis.nl', MAURITSHUIS, order)).toEqual({ url, language });
  });

  it('stays on the shown address where it is in the reader\'s language too, whatever comes before it', () => {
    expect(readerWebsite('https://www.hongwanji.kyoto/', HONGANJI, ['en'])).toEqual({ url: 'https://www.hongwanji.kyoto/', language: 'en' });
  });

  it('opens the shown address, named by its language, where no address is in a language of the reader', () => {
    expect(readerWebsite('https://eglise-russe.ch/fr/home-fr', RUSSIAN_CHURCH, ['en'])).toEqual({ url: 'https://eglise-russe.ch/fr/home-fr', language: 'fr' });
  });

  it('leaves an address for many languages for the one in the reader\'s, and names no language of it', () => {
    expect(readerWebsite('https://www.kansallismuseo.fi/', FINLAND, ['sv', 'en']).url).toBe('https://www.kansallismuseo.fi/sv/');
    expect(readerWebsite('https://www.kansallismuseo.fi/', FINLAND.slice(0, 3), ['en'])).toEqual({ url: 'https://www.kansallismuseo.fi/', language: null });
  });

  it('reads a language past its region and script, and the two names of Norwegian as one', () => {
    const sites = [
      { url: 'https://a.example/', languages: ['ja'] }, { url: 'https://a.example/cn', languages: ['zh-hans'] },
      { url: 'https://a.example/tw', languages: ['zh-hant'] }, { url: 'https://a.example/no', languages: ['no'] },
    ];
    expect(readerWebsite('https://a.example/', sites, ['zh', 'en']).url).toBe('https://a.example/cn');
    expect(readerWebsite('https://a.example/', sites, ['zh-hant', 'en']).url).toBe('https://a.example/tw');
    expect(readerWebsite('https://a.example/', sites, ['nb', 'en']).url).toBe('https://a.example/no');
    // The link names what it opens: the Simplified pages, where no Traditional ones are.
    expect(readerWebsite('https://a.example/', sites.slice(0, 2), ['zh-hant', 'en'])).toEqual({ url: 'https://a.example/cn', language: 'zh-hans' });
  });

  it('opens the shown website as it is where no addresses come, or it is not one of them', () => {
    expect(readerWebsite('https://bymuseet.no/', undefined, ['en'])).toEqual({ url: 'https://bymuseet.no/', language: null });
    expect(readerWebsite('https://curator.example/', MAURITSHUIS, ['en'])).toEqual({ url: 'https://curator.example/', language: null });
  });
});

describe('websiteWords', () => {
  it.each([[null, 'Official website'], ['en', 'Official website'], ['en-gb', 'Official website'], ['nl', 'Official website (Nederlands)']])(
    'words %s as "%s"', (language, words) => { expect(websiteWords(language)).toBe(words); });
});
