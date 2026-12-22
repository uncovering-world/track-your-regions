import { describe, expect, it } from 'vitest';
import { pictureOf } from './picture.js';

const of = (wikimediaCommons: string | null, image: string | null = null) => pictureOf({ wikimediaCommons, image });
const ADA = 'http://commons.wikimedia.org/wiki/Special:FilePath/Ada%20Lovelace%20plaque.jpg';

describe("a marker's picture (ADR-0043, ADR-0277)", () => {
  it('is the Commons file the object names, in any of the ways the map writes one', () => {
    expect(of('File:Ada Lovelace plaque.jpg')).toBe(ADA);
    expect(of('file:Ada_Lovelace_plaque.jpg')).toBe(ADA);
    expect(of(null, 'https://commons.wikimedia.org/wiki/File:Ada_Lovelace_plaque.jpg')).toBe(ADA);
    expect(of(null, 'https://commons.wikimedia.org/wiki/Special:FilePath/Ada%20Lovelace%20plaque.jpg?width=300')).toBe(ADA);
    expect(of(null, 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Ada_Lovelace_plaque.jpg')).toBe(ADA);
  });

  it('reads a title the map holds percent-encoded, and leaves one with a percent sign of its own', () => {
    // Victor Klemperer's marker in Berlin, node/4139894196.
    expect(of('File:Berliner_Gedenktafel_Dorotheenstr_1_%28Mitte%29_Victor_Klemperer.jpg'))
      .toBe('http://commons.wikimedia.org/wiki/Special:FilePath/Berliner%20Gedenktafel%20Dorotheenstr%201%20%28Mitte%29%20Victor%20Klemperer.jpg');
    expect(of('File:100% Ada.jpg')).toBe('http://commons.wikimedia.org/wiki/Special:FilePath/100%25%20Ada.jpg');
  });

  it('is the first file of several, past a category', () => {
    expect(of('Category:Ada Lovelace;File:Ada Lovelace plaque.jpg;File:Other.jpg')).toBe(ADA);
    expect(of('Category:Ada Lovelace', 'File:Ada Lovelace plaque.jpg')).toBe(ADA);
  });

  it('is none for a category, another host, or an address that is not one', () => {
    expect(of('Category:Ada Lovelace')).toBeNull();
    expect(of(null, 'https://openplaques.org/plaques/59917.jpg')).toBeNull();
    expect(of(null, 'https://commons.wikimedia.org.example.com/wiki/File:Ada_Lovelace_plaque.jpg')).toBeNull();
    expect(of(null, 'javascript:alert(1)')).toBeNull();
    expect(of(null, 'https://commons.wikimedia.org/wiki/File:%E0%A4%A')).toBeNull();
    expect(of(null)).toBeNull();
  });
});
