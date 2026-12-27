import { describe, expect, it } from 'vitest';
import type { ListedPerson } from '../../famousPeople/people.js';
import type { NearPhoto } from './photoStore.js';
import { actsFiledAs, actsSaidOf, namesInFull, photoWord } from './photoLives.js';

/** Every photo and category here is one of Commons', read on 2026-12-22. */

const person = (wikidata: string, name: string): ListedPerson => ({ wikidata, name, list: 'world' });
const EINSTEIN = person('Q937', 'Albert Einstein');
const HEMINGWAY = person('Q23434', 'Ernest Hemingway');
const TORRENTE = person('Q318481', 'Gonzalo Torrente Ballester');
const photo = (file: string, distanceM: number, ...categories: string[]): NearPhoto => ({ file, distanceM, categories });
const NAMES = new Map([EINSTEIN, HEMINGWAY, TORRENTE].map(each => [each.wikidata, [each.name]]));

describe('what a category says was done where the plaque hangs', () => {
  it('reads each of the five acts, one or more of them, whatever stands around', () => {
    expect(actsFiledAs('Here-lived plaques in Berlin')).toEqual(['lived']);
    expect(actsFiledAs('Here-was-born plaques in Kraków')).toEqual(['born']);
    expect(actsFiledAs('1870 here-died plaques')).toEqual(['died']);
    expect(actsFiledAs('Here-lived-and-worked plaques in Prague')).toEqual(['lived', 'worked']);
  });

  it('reads none of a stay, a visit or any other category', () => {
    for (const other of ['Here-stayed plaques in Meran', 'Here-has-been plaques', 'Plaques to Franz Kafka', 'Buildings in Berlin']) expect(actsFiledAs(other)).toEqual([]);
  });
});

describe('what a category says of one person', () => {
  it('reads the act right after their full name', () => {
    expect(actsSaidOf('William Blake lived here (blue plaque), Lambeth', ['William Blake'])).toEqual(['lived']);
    expect(actsSaidOf('In this house Apolinario Mabini died on 13 May 1903 historical marker', ['Apolinario Mabini'])).toEqual(['died']);
    expect(actsSaidOf('Noël Coward was born and lived here', ['Noel Coward'])).toEqual(['born', 'lived']);
  });

  it('reads nothing of somebody else, of another verb, or of a house near by', () => {
    expect(actsSaidOf('Charles Bridgeman lived here (blue plaque), Westminster', ['John Snow'])).toEqual([]);
    expect(actsSaidOf('Dr John Snow researched cholera near here (blue plaque), Westminster', ['John Snow'])).toEqual([]);
    expect(actsSaidOf('John Snow lived near here (blue plaque)', ['John Snow'])).toEqual([]);
    expect(actsSaidOf('Plaque to William Blake, who lived here', ['William Blake'])).toEqual([]);
  });

  it('takes a name of one word only where the category begins with it', () => {
    expect(actsSaidOf('Voltaire died here', ['Voltaire'])).toEqual(['died']);
    expect(actsSaidOf('Rue Voltaire died here', ['Voltaire'])).toEqual([]);
  });
});

describe('a photo that names somebody', () => {
  it('names them in full in its title or a category, accents and case aside', () => {
    expect(namesInFull(photo('Petőfi Sándor plaque Kossuth Lajos street.jpg', 1), ['Sándor Petőfi', 'Petőfi Sándor'])).toBe(true);
    expect(namesInFull(photo('Weißer Hirsch 07.jpg', 1, 'Martin Andersen Nexø'), ['Martin Andersen Nexø'])).toBe(true);
    expect(namesInFull(photo('GEDENKTAFEL ALBERT EINSTEIN.JPG', 1), ['Albert Einstein'])).toBe(true);
  });

  it('does not by a street named after them, unless it names them beside it', () => {
    const kossuth = ['Lajos Kossuth', 'Kossuth Lajos'];
    const ornithologist = photo('Gedenktafel Gál, Kossuth Lajos Straße 7, 2026 Szombathely.jpg', 4, 'Kossuth Lajos utca 7, Szombathely', 'Here-was-born plaques in Szombathely');
    expect(namesInFull(ornithologist, kossuth)).toBe(false);
    expect(namesInFull(photo('Genève -Rue Jean Calvin - panoramio.jpg', 19), ['Jean Calvin'])).toBe(false);
    expect(namesInFull({ ...ornithologist, categories: [...ornithologist.categories, 'Plaques to Kossuth Lajos'] }, kossuth)).toBe(true);
  });

  it('does not by the surname alone, nor by a part of a longer word', () => {
    expect(namesInFull(photo('Schild Einstein.JPG', 0, 'Einstein family'), ['Albert Einstein'])).toBe(false);
    expect(namesInFull(photo('Carl Jungmann.jpg', 0), ['Carl Jung'])).toBe(false);
  });

  it('counts a name of one word only where a category is that word', () => {
    expect(namesInFull(photo('Rue Voltaire.jpg', 0, 'Boulevard Voltaire'), ['Voltaire'])).toBe(false);
    expect(namesInFull(photo('A plaque.jpg', 0, 'Voltaire'), ['Voltaire'])).toBe(true);
    expect(namesInFull(photo('A plaque.jpg', 0, 'Prince (musician)'), ['Prince'])).toBe(true);
  });
});

describe('what the photos beside a marker say (ADR-0294)', () => {
  const HERE = 'Here-lived plaques in Berlin';

  it('says nothing of a marker whose neighbour the photo shows, however near', () => {
    const breitscheid = photo('Gedenktafel Haberlandstr 8 (Schöb) Rudolf Breitscheid.JPG', 9.5, HERE, 'Rudolf Breitscheid');
    expect(photoWord([EINSTEIN], [breitscheid], NAMES)).toBeNull();
    const einstein = photo('Gedenktafel Haberlandstr 8 (Schöb) Albert Einstein.JPG', 40, HERE);
    expect(photoWord([EINSTEIN], [breitscheid, einstein], NAMES)).toEqual({
      lives: [{ person: EINSTEIN, acts: ['lived'] }], file: einstein.file,
      imageUrl: 'http://commons.wikimedia.org/wiki/Special:FilePath/Gedenktafel%20Haberlandstr%208%20%28Sch%C3%B6b%29%20Albert%20Einstein.JPG',
    });
  });

  it('says nothing by a photo that names them and is filed under no act', () => {
    expect(photoWord([EINSTEIN], [photo('Albert Einstein bust.jpg', 1, 'Busts of Albert Einstein')], NAMES)).toBeNull();
  });

  it('joins the acts of several photos and shows the nearest', () => {
    const word = photoWord([EINSTEIN], [
      photo('Albert Einstein 2.jpg', 5, 'Here-died plaques'), photo('Albert Einstein 1.jpg', 2, 'Here-lived plaques'),
    ], NAMES);
    expect(word).toMatchObject({ lives: [{ acts: ['lived', 'died'] }], file: 'Albert Einstein 1.jpg' });
  });

  it('shows the photo that names the most of the people', () => {
    const both = photo('Placa da residencia de Ernest Hemingway e Gonzalo Torrente Ballester.jpg', 30, 'Here-lived plaques in Spain');
    const word = photoWord([HEMINGWAY, TORRENTE], [photo('Ernest Hemingway.jpg', 1, 'Here-lived plaques'), both], NAMES);
    expect(word?.file).toBe(both.file);
    expect(word?.lives.map(life => life.person)).toEqual([HEMINGWAY, TORRENTE]);
  });

  it('keeps an act said of one person from the other the photo names', () => {
    const word = photoWord([HEMINGWAY, TORRENTE], [
      photo('Ernest Hemingway and Gonzalo Torrente Ballester.jpg', 1, 'Ernest Hemingway lived here (blue plaque)'),
    ], NAMES);
    expect(word?.lives).toEqual([{ person: HEMINGWAY, acts: ['lived'] }]);
  });

  it('shows no picture where the file is none', () => {
    expect(photoWord([EINSTEIN], [photo('Albert Einstein.pdf', 1, HERE)], NAMES)).toMatchObject({ file: 'Albert Einstein.pdf', imageUrl: null });
  });
});
