import { describe, expect, it } from 'vitest';
import type { CompactStatement } from '../../dumps/wikidata/compactEntity.js';
import { portraitOf, portraitsOf } from './portraitChoice.js';

type Rank = CompactStatement['rank'];
/** The images of one item in its own order, a file or a file with its rank. */
const images = (...files: Array<string | [string, Rank]>): CompactStatement[] => files.map((file, at) => {
  const [value, rank] = typeof file === 'string' ? [file, undefined] : file;
  return { id: `Q28930$0000000${at}`, value, ...(rank ? { rank } : {}) };
});
/** The file chosen, as its name reads. */
const chosen = (...files: Parameters<typeof images>): string | null => {
  const url = portraitOf(images(...files))?.imageUrl;
  return url === undefined ? null : decodeURIComponent(url.split('Special:FilePath/')[1]);
};

describe('portraitOf (ADR-0313)', () => {
  it('takes the first image of the best rank, as the catalogue writes a Commons file, with its statement', () => {
    expect(portraitOf(images('Galina Ulanova 1968.jpg', 'Another.jpg'))).toEqual({
      imageUrl: 'http://commons.wikimedia.org/wiki/Special:FilePath/Galina%20Ulanova%201968.jpg', statement: 'Q28930$00000000',
    });
    expect(chosen('Edward Jenner statue.jpg', ['Edward Jenner by James Northcote.jpg', 'preferred'])).toBe('Edward Jenner by James Northcote.jpg');
    expect(chosen('Second.jpg', ['First.jpg', 'preferred'], ['Later.jpg', 'preferred'])).toBe('First.jpg');
  });

  it.each([
    ["WLM 2013 - Monumento a Bernardo O'Higgins 5.jpg", 'Ohiggins.jpg'],
    ['Russia-2000-stamp-Galina Ulanova.jpg', 'Galina Ulanova 1968.jpg'],
    ['John Logie Baird, Bust.jpg', 'John Logie Baird 1917.jpg'],
  ])('leaves a likeness for a face: %s', (likeness, face) => {
    expect(chosen(likeness, face)).toBe(face);
    // By name before by rank: the statue is the preferred one, and the face is taken.
    expect(chosen([likeness, 'preferred'], face)).toBe(face);
  });

  it('takes a likeness where there is nothing better, of the best rank first', () => {
    expect(chosen('Edward Jenner statue.jpg')).toBe('Edward Jenner statue.jpg');
    expect(chosen('Rus Stamp GSS-Hariton.jpg', ['Khariton monument.jpg', 'preferred'])).toBe('Khariton monument.jpg');
  });

  it.each([
    'Jacob Gade memorial plate detail.JPG', 'Grave of Karl Marx.jpg', 'Dostoevsky_tomb_2.jpg', 'Signature-of-Darwin.svg',
    'Blue PLAQUE 1.jpg', 'Coat of Arms of Isaac Newton.svg', 'Birthplace of Mozart.jpg', 'Schubert house.jpg',
  ])('never takes another thing than the person: %s', (file) => {
    expect(chosen(file)).toBeNull();
    expect(chosen([file, 'preferred'], 'Statue in the park.jpg')).toBe('Statue in the park.jpg');
    expect(chosen([file, 'preferred'], 'A face.jpg')).toBe('A face.jpg');
  });

  it.each([
    'Christian Dietrich Grabbe by Joseph Wilhelm Pero.jpg', 'Édouard Manet, en buste, de face - Nadar.jpg',
    'Robert Graves 1929.jpg', 'Arms crossed.jpg', 'Householder.jpg',
  ])('reads whole words only, so an ordinary portrait is one: %s', (file) => {
    expect(chosen(file, 'Another.jpg')).toBe(file);
  });

  it('names every one as good as the first: of its rank, and faces beside a face or likenesses beside a likeness', () => {
    const every = (...files: Parameters<typeof images>) => portraitsOf(images(...files)).map(({ statement }) => Number(statement.at(-1)));
    expect(every('A.jpg', 'His statue.jpg', 'His grave.jpg', 'B.jpg')).toEqual([0, 3]);
    expect(every('A.jpg', ['B.jpg', 'preferred'], ['His statue.jpg', 'preferred'], ['C.jpg', 'preferred'])).toEqual([1, 3]);
    expect(every(['His statue.jpg', 'preferred'], 'A.jpg', 'B.jpg')).toEqual([1, 2]);
    expect(every('His statue.jpg', 'His bust.jpg')).toEqual([0, 1]);
    expect(every('His grave.jpg')).toEqual([]);
  });

  it('passes over what is deprecated, unknown, no picture or without a statement to name', () => {
    expect(chosen(['Wrong person.jpg', 'deprecated'])).toBeNull();
    expect(chosen('Collected letters.pdf', 'Interview.webm', 'Face.jpg')).toBe('Face.jpg');
    expect(portraitOf([{ id: 'Q1$a', value: { somevalue: true } }, { id: 'not a statement', value: 'Face.jpg' }])).toBeNull();
    expect(portraitOf([])).toBeNull();
  });

  it('names a statement as the tables hold one, its item\'s letter upper case', () => {
    expect(portraitOf([{ id: 'q1268$EFA87470-32CA', value: 'Chopin, by Wodzinska.JPG' }])?.statement).toBe('Q1268$EFA87470-32CA');
  });
});
