/**
 * What the photos beside a marker with no words say happened there (ADR-0294).
 * Commons files a photo of a commemorative plaque by what the plaque says:
 * "Here-lived plaques in Berlin", "Here-was-born plaques in Kraków". So the
 * photo beside the board at Haberlandstraße 8 in Berlin says that Albert
 * Einstein lived there, though the map gives the board no words.
 *
 * - **A photo speaks of a person only where it names them in full**, in its
 *   title or in one of its categories. Distance decides nothing: Rudolf
 *   Breitscheid's plaque stands 9.5 m from Einstein's marker, and is his.
 * - **The act is a category's**, said in one of two ways: of the plaque
 *   ("Here-lived plaques in Berlin"), and it is then everybody's the photo
 *   names; or of one person ("William Blake lived here (blue plaque), Lambeth"),
 *   and it is then theirs alone. A photo filed under neither says nothing.
 * - **Of several photos of one person the acts are joined**, and the picture is
 *   the nearest of those that name the most of the marker's people.
 *
 * Pure: `photoStore.ts` brings the photos and `personNames.ts` the names.
 */

import { ASKED_ACTS, type AskedAct } from '@tyr/shared/commemorates';
import { commonsPictureUrl } from '@tyr/shared/pictures';
import { isCommonsPictureUrl } from '../../../types/urlSafety.js';
import type { ListedPerson } from '../../famousPeople/people.js';
import type { NearPhoto } from './photoStore.js';

/** A person whose life the photos say the place was part of, and what they did there. */
export interface PhotoLife {
  person: ListedPerson;
  /** In the order of a life; never empty. */
  acts: AskedAct[];
}

/** What a marker's photos say, where they say anything. */
export interface PhotoWord {
  lives: PhotoLife[];
  /** The photo that says it, by its title on Commons. */
  file: string;
  /** Its address as the catalogue stores a picture; null where the file is no picture. */
  imageUrl: string | null;
}

/** A title, a category or a name reduced to its words: case, accents and punctuation gone. */
export const wordsOf = (text: string): string => text
  .normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** A note in brackets that tells two articles or categories apart: "Prince (musician)". */
const withoutNote = (text: string): string => (text.endsWith(')') && text.includes('(') ? text.slice(0, text.lastIndexOf('(')) : text);

const HERE_CATEGORY = /\bhere-([a-z-]+) plaques\b/i;

/** What a category of commemorative plaques says was done where they hang: "Here-was-born plaques in Prague" is born. */
export function actsFiledAs(category: string): AskedAct[] {
  const said = new Set(HERE_CATEGORY.exec(category)?.[1].toLowerCase().split('-'));
  return ASKED_ACTS.filter(act => said.has(act));
}

/** What makes a name beside it a street's: "Irakli Abashidze Street", "Rue Jean Calvin". */
const STREET_AFTER = ['street', 'road', 'avenue', 'square', 'strasse', 'straße', 'str', 'gasse', 'platz', 'allee', 'weg', 'ring', 'utca', 'ter', 'sokak', 'caddesi'];
const STREET_BEFORE = ['rue', 'avenue', 'place', 'boulevard', 'quai', 'via', 'piazza', 'calle', 'plaza', 'ulice', 'ulica', 'namesti', 'улица', 'площадь', 'вулиця', 'площа'];

/** A text reduced to words, with a space at either end, without the streets named after somebody of these names. */
function withoutTheirStreets(text: string, names: readonly string[]): string {
  return names.reduce((left, name) => {
    if (!left.includes(` ${name} `)) return left;
    const streets = [...STREET_AFTER.map(word => ` ${name} ${word} `), ...STREET_BEFORE.map(word => ` ${word} ${name} `)];
    return streets.reduce((rest, street) => rest.replaceAll(street, ' '), left);
  }, ` ${text} `);
}

/**
 * Whether a photo names somebody in full. A name of two words or more is looked
 * for as whole words of the title or of a category. A name of one word,
 * "Barbara", is anybody's first name or surname in a longer title, so it counts
 * only where a category is that word alone. A street named after somebody names
 * the street: the plaque to an ornithologist at Kossuth Lajos utca 7 in
 * Szombathely is not Lajos Kossuth's.
 */
export function namesInFull({ file, categories }: Pick<NearPhoto, 'file' | 'categories'>, names: readonly string[]): boolean {
  const called = names.map(name => wordsOf(withoutNote(name))).filter(name => name !== '');
  if (called.length === 0) return false;
  // The longest first: "Rue Antoine de Saint-Exupéry" is his whole, before "Saint-Exupéry" is looked for in it.
  const longestFirst = [...called].sort((a, b) => b.length - a.length);
  const texts = [file.replace(/\.\w+$/, ''), ...categories].map(text => withoutTheirStreets(wordsOf(text), longestFirst));
  const about = new Set(categories.map(category => wordsOf(withoutNote(category))));
  return called.some(name => (name.includes(' ') ? texts.some(text => text.includes(` ${name} `)) : about.has(name)));
}

/** The acts once each, in the order of a life. */
const joined = (acts: readonly AskedAct[]): AskedAct[] => ASKED_ACTS.filter(act => acts.includes(act));

/** What may stand between a name and an act, or between two acts: "was born", "lived and worked here". */
const BETWEEN_ACTS: ReadonlySet<string> = new Set(['was', 'and']);

/** The acts the words right after a name say, up to the first word that is neither an act nor between two. */
function actsRightAfter(words: string): AskedAct[] {
  const said = words.split(' ');
  const end = said.findIndex(word => !ASKED_ACTS.some(act => act === word) && !BETWEEN_ACTS.has(word));
  const phrase = end === -1 ? said : said.slice(0, end);
  // "Lived near here" speaks of a house that is not this one.
  return said[phrase.length] === 'near' ? [] : ASKED_ACTS.filter(act => phrase.includes(act));
}

/**
 * What a category says of a person in one phrase, their full name and then what
 * they did: "In this house Apolinario Mabini died on 13 May 1903 historical
 * marker" is died. A name of one word counts only where the category begins with it.
 */
export function actsSaidOf(category: string, names: readonly string[]): AskedAct[] {
  const text = ` ${wordsOf(category)} `;
  return joined(names.map(name => wordsOf(withoutNote(name))).filter(name => name !== '').flatMap((name) => {
    const at = text.indexOf(` ${name} `);
    return at === -1 || (at > 0 && !name.includes(' ')) ? [] : actsRightAfter(text.slice(at + name.length + 2).trim());
  }));
}

/** The picture's address, where the file is one a page may show. */
export function pictureOfFile(file: string): string | null {
  const url = commonsPictureUrl(file);
  return isCommonsPictureUrl(url) ? url : null;
}

/** What the photos beside a marker say of the listed people it names, or null where they say nothing of any. */
export function photoWord(
  people: readonly ListedPerson[], photos: readonly NearPhoto[], names: ReadonlyMap<string, readonly string[]>,
): PhotoWord | null {
  const speaking = photos.flatMap((photo) => {
    const ofAll = photo.categories.flatMap(actsFiledAs);
    const said = new Map(people.flatMap((person) => {
      const called = names.get(person.wikidata) ?? [person.name];
      const acts = joined([
        ...(ofAll.length > 0 && namesInFull(photo, called) ? ofAll : []),
        ...photo.categories.flatMap(category => actsSaidOf(category, called)),
      ]);
      return acts.length === 0 ? [] : [[person, acts] as const];
    }));
    return said.size === 0 ? [] : [{ photo, said }];
  });
  if (speaking.length === 0) return null;
  const lives = people.flatMap((person) => {
    const acts = joined(speaking.flatMap(({ said }) => said.get(person) ?? []));
    return acts.length === 0 ? [] : [{ person, acts }];
  });
  const [{ photo: { file } }] = speaking.sort((a, b) => b.said.size - a.said.size
    || Number(pictureOfFile(b.photo.file) !== null) - Number(pictureOfFile(a.photo.file) !== null)
    || a.photo.distanceM - b.photo.distanceM || a.photo.file.localeCompare(b.photo.file));
  return { lives, file, imageUrl: pictureOfFile(file) };
}
