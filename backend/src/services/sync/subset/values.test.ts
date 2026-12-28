import { describe, expect, it } from 'vitest';
import { commonsPictureUrl } from '@tyr/shared/pictures';
import { articleUrl, bestStatements, outrankedStatements, picturesOf, standingStatements, websiteOf, websitesOf, wktOf, yearOf } from './values.js';

/** The values the syncs compare, spelled as WDQS spells them (#1459); the expected spellings are WDQS's own, from the run cache. */

describe('values spelled as the live service spells them (#1459)', () => {
  it('escapes an English article as WDQS does', () => {
    expect(articleUrl('Pietà (Michelangelo)')).toBe('https://en.wikipedia.org/wiki/Piet%C3%A0_(Michelangelo)');
    expect(articleUrl('Colonne Vendôme')).toBe('https://en.wikipedia.org/wiki/Colonne_Vend%C3%B4me');
    expect(articleUrl("St. Peter's Basilica")).toBe('https://en.wikipedia.org/wiki/St._Peter%27s_Basilica');
  });

  it('writes a coordinate on Earth bare and one elsewhere with its globe', () => {
    expect(wktOf({ latitude: 48.861, longitude: 2.3358, altitude: null, precision: 0.0001, globe: 'http://www.wikidata.org/entity/Q2' }))
      .toBe('Point(2.3358 48.861)');
    expect(wktOf({ latitude: 3.66, longitude: 0.67, globe: 'http://www.wikidata.org/entity/Q405' }))
      .toBe('<http://www.wikidata.org/entity/Q405> Point(0.67 3.66)');
  });

  it('reads a year, before the common era negative', () => {
    expect(yearOf({ time: '+1890-00-00T00:00:00Z' })).toBe(1890);
    // Yazılıkaya (Q529923) is dated -1300 in the dump, and WDQS's YEAR() answered -1300 for it: no shift.
    expect(yearOf({ time: '-1300-00-00T00:00:00Z' })).toBe(-1300);
  });

  it('reads the best statements and the ones that still stand', () => {
    const louvre = { id: 'a', value: 'Q19675' };
    const ended = { id: 'b', value: 'Q1075988', qualifiers: { P582: [{ time: '+2009-00-00T00:00:00Z' }] } };
    const deprecated = { id: 'c', value: 'Q90', rank: 'deprecated' as const };
    expect(bestStatements([louvre, ended, deprecated])).toEqual([louvre, ended]);
    expect(standingStatements([louvre, ended, deprecated])).toEqual([louvre]);
    const preferred = { id: 'd', value: 'Q1', rank: 'preferred' as const };
    expect(bestStatements([louvre, preferred])).toEqual([preferred]);
  });

  it('reads the normal-rank statements a preferred one outranks, which wdt: drops (#1918)', () => {
    // The Column of Marcus Aurelius: a victory column by preference, a statue at normal rank.
    const column = { id: 'a', value: 'Q1930585', rank: 'preferred' as const };
    const statue = { id: 'b', value: 'Q179700' };
    const deprecated = { id: 'c', value: 'Q90', rank: 'deprecated' as const };
    expect(outrankedStatements([column, statue, deprecated])).toEqual([statue]);
    expect(outrankedStatements([statue, deprecated])).toEqual([]);
    expect(outrankedStatements(undefined)).toEqual([]);
  });

  it('reads every picture of the best statements, in the order the first is kept by (#1778)', () => {
    // The Art Institute of Chicago's two pictures, and a deprecated third that is no picture of it.
    const second = { id: 'g', value: 'Art Institute of Chicago, Illinois, Estados Unidos, 2012-10-20, DD 01.jpg' };
    const first = { id: 'h', value: 'Art Institute of Chicago (51575570710).jpg' };
    const deprecated = { id: 'i', value: 'Old.jpg', rank: 'deprecated' as const };
    expect(picturesOf([second, first, deprecated, first])).toEqual([commonsPictureUrl(first.value), commonsPictureUrl(second.value)]);
    expect(picturesOf(undefined)).toEqual([]);
  });

  it("reads the official website, the first of the best statements that is not the World Heritage Centre's page (#1851)", () => {
    const centre = { id: 'j', value: 'http://whc.unesco.org/en/list/710' };
    const unknown = { id: 'k', value: { somevalue: true } };
    const own = { id: 'l', value: 'https://www.casabatllo.es/ca/' };
    const other = { id: 'm', value: 'https://www.casabatllo.cn/' };
    expect(websiteOf([centre, unknown, own, other])).toBe(own.value);
    expect(websiteOf([own, { ...other, rank: 'preferred' }])).toBe(other.value);
    expect(websiteOf([centre])).toBeNull();
    expect(websitesOf([centre, unknown, own, other])).toEqual([own.value, other.value]);
    expect(websiteOf(undefined)).toBeNull();
  });

  it('names no website that has ended beside one that stands, and keeps the ended where all have', () => {
    // The Nixon Library's two addresses (Q1754354).
    const ended = { id: 'n', value: 'http://nixon.archives.gov/', qualifiers: { P582: ['2017-01-01'] } };
    const standing = { id: 'o', value: 'https://www.nixonlibrary.gov/' };
    expect(websitesOf([ended, standing])).toEqual([standing.value]);
    expect(websiteOf([ended, standing])).toBe(standing.value);
    expect(websitesOf([ended])).toEqual([ended.value]);
  });

  it('reads an end time of no value as no end, as WDQS writes it with no pq: triple', () => {
    const open = { id: 'e', value: 'Q19675', qualifiers: { P582: [{ novalue: true }] } };
    const unknownEnd = { id: 'f', value: 'Q19675', qualifiers: { P582: [{ somevalue: true }] } };
    expect(standingStatements([open, unknownEnd])).toEqual([open]);
  });
});
