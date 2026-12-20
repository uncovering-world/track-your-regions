import { describe, expect, it } from 'vitest';
import { articleEdition, editionHost, wikiOfHost } from './wikipedia.js';

describe('articleEdition (#1964)', () => {
  it('reads an English article, its title decoded and spaced', () => {
    expect(articleEdition('https://en.wikipedia.org/wiki/Statue_of_Liberty'))
      .toEqual({ host: 'en', language: 'en', wiki: 'enwiki', title: 'Statue of Liberty' });
  });

  it('decodes a URL-encoded title', () => {
    // Ephesus's World Heritage item links this one article, in Turkish (Q64699469).
    expect(articleEdition('https://tr.wikipedia.org/wiki/Efes_(D%C3%BCnya_Miras%C4%B1)'))
      .toEqual({ host: 'tr', language: 'tr', wiki: 'trwiki', title: 'Efes (Dünya Mirası)' });
    expect(articleEdition('https://en.wikipedia.org/wiki/Sculptural_Ensemble_of_Constantin_Br%C3%A2ncu%C8%99i_at_T%C3%A2rgu_Jiu')?.title)
      .toBe('Sculptural Ensemble of Constantin Brâncuși at Târgu Jiu');
  });

  it('reads Simple English as English, on its own edition', () => {
    expect(articleEdition('https://simple.wikipedia.org/wiki/Mona_Lisa'))
      .toEqual({ host: 'simple', language: 'en', wiki: 'simplewiki', title: 'Mona Lisa' });
  });

  it("reads Alemannic's host as Alemannic, never as Albanian", () => {
    expect(articleEdition('https://als.wikipedia.org/wiki/Basel'))
      .toEqual({ host: 'als', language: 'gsw', wiki: 'alswiki', title: 'Basel' });
  });

  it('names the Taraškievica edition as its sitelinks do', () => {
    expect(articleEdition('https://be-tarask.wikipedia.org/wiki/%D0%9C%D1%96%D0%BD%D1%81%D0%BA'))
      .toEqual({ host: 'be-tarask', language: 'be-tarask', wiki: 'be_x_oldwiki', title: 'Мінск' });
  });

  it('keeps an old host a browser cannot name as its own code', () => {
    expect(articleEdition('https://zh-min-nan.wikipedia.org/wiki/T%C3%A2i-o%C3%A2n'))
      .toEqual({ host: 'zh-min-nan', language: 'zh-min-nan', wiki: 'zh_min_nanwiki', title: 'Tâi-oân' });
  });

  it('reads the mobile site as the same edition', () => {
    expect(articleEdition('https://de.m.wikipedia.org/wiki/K%C3%B6lner_Dom'))
      .toEqual({ host: 'de', language: 'de', wiki: 'dewiki', title: 'Kölner Dom' });
  });

  it('reads the article an address names however it is written', () => {
    // A curator's address without the s, a section, a revision, a capital host, a space around it.
    for (const url of [
      'http://en.wikipedia.org/wiki/Petra',
      'https://en.wikipedia.org/wiki/Petra#History',
      'https://en.wikipedia.org/wiki/Petra?oldid=1',
      'https://EN.Wikipedia.org/wiki/Petra',
      ' https://en.wikipedia.org/wiki/Petra ',
    ]) expect(articleEdition(url), url).toEqual({ host: 'en', language: 'en', wiki: 'enwiki', title: 'Petra' });
  });

  it('reads nothing off an address that is no Wikipedia article', () => {
    for (const url of [
      'https://en.wikivoyage.org/wiki/Petra',
      'https://en.wikipedia.org.example.com/wiki/Petra',
      'https://user@en.wikipedia.org/wiki/Petra',
      'https://en.wikipedia.org:8443/wiki/Petra',
      'ftp://en.wikipedia.org/wiki/Petra',
      'https://www.wikidata.org/wiki/Special:GoToLinkedPage/enwiki/Q12418',
      'https://en.wikipedia.org/w/index.php?title=Petra',
      'https://en.wikipedia.org/wiki/',
      'https://en.wikipedia.org/wiki/Petra|Jerash',
      'https://en.wikipedia.org/wiki/%E0%A4',
      'not a url',
      '',
    ]) expect(articleEdition(url), url).toBeNull();
    expect(articleEdition(null)).toBeNull();
    expect(articleEdition(undefined)).toBeNull();
  });
});

describe('wikiOfHost and editionHost', () => {
  it('turn a host into its site and back', () => {
    for (const [host, wiki] of [['ru', 'ruwiki'], ['zh-classical', 'zh_classicalwiki'], ['be-tarask', 'be_x_oldwiki'], ['zh-min-nan', 'zh_min_nanwiki']]) {
      expect(wikiOfHost(host)).toBe(wiki);
      expect(editionHost(wiki)).toBe(host);
    }
  });
});
