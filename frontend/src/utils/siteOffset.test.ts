import { describe, expect, it } from 'vitest';
import { offsetWords } from './siteOffset';

// The Arch of Neutrality's old site in central Ashgabat, and a point 7 km south of it.
const OLD_SITE = [58.38, 37.9369] as const;
const SOUTH = [58.38, 37.8739] as const;

describe('how far and which way a site lies (#3044)', () => {
  it('says the old site is 7 km north of the site today, and today 7 km south of it', () => {
    expect(offsetWords(SOUTH, OLD_SITE, 'en')).toBe('7 km north');
    expect(offsetWords(OLD_SITE, SOUTH, 'en')).toBe('7 km south');
  });

  it('gives a short move in metres, to the nearest 100 m and at least 100 m', () => {
    expect(offsetWords([13.4, 52.5], [13.3941, 52.5], 'en')).toBe('400 m west');
    expect(offsetWords([13.4, 52.5], [13.4003, 52.5], 'en')).toBe('100 m east');
  });

  it('names the nearest of eight directions', () => {
    expect(offsetWords([0, 10], [1, 11], 'en')).toBe('156 km north-east');
    expect(offsetWords([0, 10], [-1, 9], 'en')).toBe('156 km south-west');
  });

  it('writes a large distance through the locale', () => {
    expect(offsetWords([0, 10], [0, 30], 'en')).toBe('2,224 km north');
  });
});
