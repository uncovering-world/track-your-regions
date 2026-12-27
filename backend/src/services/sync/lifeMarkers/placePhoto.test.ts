import { describe, expect, it } from 'vitest';
import { photoOfPlace, SMALLEST_SIDE_PX } from './placePhoto.js';
import type { SizedPhoto } from './photoStore.js';

/** Every photo and category here is one of Commons', of its copy of 2026-12-20. */

const photo = (file: string, distanceM: number, categories: string[] = [], over: Partial<SizedPhoto> = {}): SizedPhoto =>
  ({ file, distanceM, categories, mime: 'image/jpeg', width: 3000, height: 2000, ...over });
const HAYDN = ['Joseph Haydn'];
const METASTASIO = ['Pietro Metastasio'];
const SVOBODA = ['Ludvík Svoboda'];

describe('the photo that shows a famous person\'s place', () => {
  it('is one that names somebody of the place in full, by its title or how it is filed', () => {
    expect(photoOfPlace([['Alan Turing']], [photo('Colonnade Hotel, London.jpg', 3), photo('106 - Alan Turing Blue Plaque.jpg', 9)])).toBe('106 - Alan Turing Blue Plaque.jpg');
    expect(photoOfPlace([HAYDN], [photo('Kohlmarkt 11.jpg', 24, ['Gedenktafel für Joseph Haydn (Wien, Kohlmarkt 11)'])])).toBe('Kohlmarkt 11.jpg');
    expect(photoOfPlace([['Oscar Wilde']], [photo('Wilde.jpg', 1), photo('34 Tite Street.jpg', 1)])).toBeNull();
    expect(photoOfPlace([], [photo('Kohlmarkt 11.jpg', 24)])).toBeNull();
  });

  it('is of several the one naming the most of its people, then the nearest, then the first by title', () => {
    const both = photo('Michaelerhaus.jpg', 40, ['Joseph Haydn', 'Pietro Metastasio']);
    const near = photo('Haydn B.jpg', 2, ['Joseph Haydn']);
    const alike = photo('Haydn A.jpg', 2, ['Joseph Haydn']);
    expect(photoOfPlace([HAYDN, METASTASIO], [near, both])).toBe('Michaelerhaus.jpg');
    expect(photoOfPlace([HAYDN], [both, near, alike])).toBe('Haydn A.jpg');
  });

  it('is no sign of a street, nor a photo that names only the street', () => {
    expect(photoOfPlace([['Claude Bernard']], [photo('Plaque Rue Claude Bernard - Paris V (FR75).jpg', 5, ['Claude Bernard'])])).toBeNull();
    expect(photoOfPlace([['José Rizal']], [photo('José Rizal marker.jpg', 5, ['Street signs in Rhein-Neckar-Kreis'])])).toBeNull();
    expect(photoOfPlace([['Irakli Abashidze']], [photo('2025-12-15 Plaque to Vakhtang Paliashvili.jpg', 29, ['Plaques at 22 Irakli Abashidze Street, Tbilisi'])])).toBeNull();
    expect(photoOfPlace([['Jean Calvin']], [photo('Genève -Rue Jean Calvin - panoramio.jpg', 19)])).toBeNull();
    // The name is said beside the street's too.
    expect(photoOfPlace([['Ludwig Erhard']], [photo('Geburtshaus Ludwig Erhard (2).jpg', 8, ['Ludwig-Erhard-Straße (Fürth)'])])).toBe('Geburtshaus Ludwig Erhard (2).jpg');
  });

  it.each([
    ['a monument in the park', 'Istvan Graf Széchényi - Denkmal.jpg', ['István Széchenyi', 'Busts of István Széchenyi']],
    ['a monument named by its category', 'Graz033 Rosegger.jpg', ['István Széchenyi', 'Peter-Rosegger-Denkmal (Graz)']],
    ['a statue', 'István Széchenyi Statue.jpg', []],
    ['a monument in English', 'István Széchenyi Monument 1.jpg', []],
    ['a monument in Russian', 'Памятник.jpg', ['István Széchenyi']],
    ['a statue in Hungarian', 'Széchenyi 01.jpg', ['István Széchenyi', 'Széchenyi István-szobor (Sopron)']],
    ['a bust in Hungarian', 'Széchenyi István mellszobra.jpg', ['István Széchenyi']],
    ['a grave', 'István Széchenyi.jpg', ['Grave of István Széchenyi']],
  ])('is not %s', (_what, file, categories) => {
    expect(photoOfPlace([['István Széchenyi']], [photo(file, 5, categories)])).toBeNull();
  });

  it('is kept where Commons files a listed house or a plaque under monuments', () => {
    for (const category of ['Cultural heritage monuments in Austria with known IDs', 'Monuments and memorials to Ludvík Svoboda', 'Images from Wiki Loves Monuments 2012', "Monuments to the People's Heroes of Yugoslavia", 'Kulturdenkmal in Fürth']) {
      expect(photoOfPlace([SVOBODA], [photo('Kroměříž, pamětní deska Ludvík Svoboda 01.jpg', 6, [category])])).not.toBeNull();
    }
  });

  it('is no portrait, and a plaque with a relief of the person stays', () => {
    const SPYRI = ['Johanna Spyri'];
    expect(photoOfPlace([SPYRI], [photo('Regula Sophie Heusser 1830-1919.jpeg', 0, ['Johanna Spyri', 'Women with finger rings'])])).toBeNull();
    expect(photoOfPlace([['Carl Gustav Jung']], [photo('Freud at Clark University in 1909 (cropped).jpg', 5, ['Portrait photographs of Carl Gustav Jung'])])).toBeNull();
    for (const category of ['Portrait reliefs', 'Reliefs of men', 'Reliefs of Johanna Spyri', '18th-century relief portraits of women', 'Women with flowers in art']) {
      expect(photoOfPlace([SPYRI], [photo('Plaque.jpg', 5, ['Johanna Spyri', category])])).toBe('Plaque.jpg');
    }
  });

  it('is no old picture kept in the museum, but the photo of the house', () => {
    expect(photoOfPlace([['Johanna Spyri']], [
      photo('Theodor Diethelm Heusser 1822-1893.jpg', 1, ['PD Old', 'Johanna Spyri']),
      photo('Cover Vrony.jpeg', 1, ['PD Old', 'Johanna Spyri book covers']),
      photo('Spyri-Museum 03.jpg', 2, ['Self-published work', 'Johanna-Spyri-Museum']),
    ])).toBe('Spyri-Museum 03.jpg');
  });

  it('is a photograph, and large enough', () => {
    expect(photoOfPlace([HAYDN], [photo('Joseph Haydn.svg', 1, [], { mime: 'image/svg+xml' })])).toBeNull();
    expect(photoOfPlace([HAYDN], [photo('Joseph Haydn.jpg', 1, [], { width: SMALLEST_SIDE_PX - 1 })])).toBeNull();
    expect(photoOfPlace([HAYDN], [photo('Joseph Haydn.jpg', 1, [], { width: SMALLEST_SIDE_PX, height: SMALLEST_SIDE_PX })])).toBe('Joseph Haydn.jpg');
  });
});
