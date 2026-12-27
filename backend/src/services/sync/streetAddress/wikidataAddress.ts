/**
 * The address Wikidata gives a place (ADR-0312, #1193): its stated street
 * address (P6375), else the street it is on (P669) with the house's number
 * there (P670), as one line, and the same address in English where Wikidata
 * has that.
 *
 * Never a deprecated statement, and preferred ones first. Of several addresses
 * alike in rank, one in a language the place's own town is named in there comes
 * first, then one in any language but English, then the lowest statement id, so
 * that a run answers what the last one did. That is the town's own name as
 * Wikidata states it (P1705, P1448), never the languages of a country (#1905).
 * The next is asked where one names no street, or is in letters the town does
 * not write its own name in.
 */

import type { CompactStatement, CompactValue } from '../../dumps/wikidata/compactEntity.js';
import { addressLine, type AddressLine } from '../lifeMarkers/addressLine.js';
import { foldName, plainName, statedLine, type AddressedPlace, type RefusedAs } from './statedLine.js';

/** A street as the subset holds it. */
export interface StreetFacts {
  labels: Readonly<Record<string, string>>;
  /** The titles of its articles, by Wikipedia. */
  articles: Readonly<Record<string, string>>;
  /** What it is called there: its native label and its official names (P1705, P1448). */
  ownNames: readonly CompactStatement[];
}

/** What the subset holds of a place that its address is read from. */
export interface AddressFacts extends AddressedPlace {
  /** The street addresses its item states (P6375). */
  stated: readonly CompactStatement[];
  /** The streets it is on (P669). */
  onStreet: readonly CompactStatement[];
  streets: ReadonlyMap<string, StreetFacts>;
  /** The languages its town's own name of today is stated in, by their first part: `de` for `de-ch`. */
  spokenAs: ReadonlySet<string>;
  /** That name in every form stated, whose letters say how the town writes; empty where none is stated. */
  townNames: readonly string[];
  /** The ISO code of the country it stands in, for the order of street and number; null where none is known. */
  country: string | null;
}

/** Why an item with a statement of its address gives none. */
export type NoAddress = RefusedAs | 'not-text' | 'foreign-letters' | 'deprecated' | 'no-number' | 'street-name-unsure';

/** What was read of one item: its line, or why each of its statements gave none. */
export interface ReadAddress {
  line: AddressLine | null;
  /** Whether the line is a stated address or a street with its number. */
  from: 'P6375' | 'P669' | null;
  refused: NoAddress[];
}

const languageOf = (language: string): string => language.split('-')[0];

const isMonolingual = (value: CompactValue): value is { text: string; language: string } =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && typeof value.text === 'string' && typeof value.language === 'string';

const byRankThen = <T extends CompactStatement>(statements: readonly T[], weight: (statement: T) => number): T[] =>
  statements.filter(({ rank }) => rank !== 'deprecated').sort((a, b) =>
    Number(b.rank === 'preferred') - Number(a.rank === 'preferred') || weight(a) - weight(b) || (a.id < b.id ? -1 : 1));

/**
 * Of the names stated of a place by one property, those it goes by today: the preferred ones where
 * it has any, and none it has lost. Kyiv states "Киев" until 1991 and "Kyiv" for its name in Latin
 * letters beside the preferred "Київ", and an Italian address there is in neither's.
 */
export function namesToday(stated: readonly CompactStatement[]): CompactStatement[] {
  const kept = stated.filter(({ rank, qualifiers }) => rank !== 'deprecated' && !qualifiers?.P582);
  const preferred = kept.filter(({ rank }) => rank === 'preferred');
  return preferred.length > 0 ? preferred : kept;
}

interface Stated {
  line: string;
  language: string;
}

/** The Russian letters after a house's number, as English writes them. */
const LETTERS: Readonly<Record<string, string>> = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e' };

/** The numbers an address holds with the letter each has, in their order: a door is the same one where they are, and 19a is not 19b. */
const doorOf = (line: string): string =>
  (line.toLowerCase().match(/\d+(?:[ -]?\p{L}(?![\p{L}\p{M}]))?/gu) ?? []).map(number => number.replace(/[ -]/, '').replace(/\p{L}$/u, letter => LETTERS[letter] ?? letter)).join(' ');

const SCRIPTS = [
  /\p{Script=Latin}/u, /\p{Script=Cyrillic}/u, /\p{Script=Greek}/u, /\p{Script=Georgian}/u, /\p{Script=Armenian}/u, /\p{Script=Hebrew}/u, /\p{Script=Arabic}/u,
  /\p{Script=Devanagari}/u, /\p{Script=Bengali}/u, /\p{Script=Thai}/u, /\p{Script=Hangul}/u, /\p{Script=Han}/u, /\p{Script=Hiragana}/u, /\p{Script=Katakana}/u,
];

/**
 * Whether the words hold no letter the town writes its own name in, as a Russian
 * name of a street in Baghdati does. False where the town's own name is not known.
 */
function inForeignLetters(words: string, { townNames }: AddressFacts): boolean {
  const written = SCRIPTS.filter(script => townNames.some(name => script.test(name)));
  return written.length > 0 && !written.some(script => script.test(words));
}

/** The stated addresses that make a line, the first the place's. */
function statedLines(facts: AddressFacts, refused: NoAddress[]): Stated[] {
  const weight = ({ value }: CompactStatement): number => {
    if (!isMonolingual(value)) return 3;
    const language = languageOf(value.language);
    if (facts.spokenAs.has(language)) return 0;
    return language === 'en' ? 2 : 1;
  };
  return byRankThen(facts.stated, weight).flatMap(({ value }) => {
    if (!isMonolingual(value)) {
      refused.push('not-text');
      return [];
    }
    if (languageOf(value.language) !== 'en' && inForeignLetters(value.text, facts)) {
      refused.push('foreign-letters');
      return [];
    }
    const read = statedLine(value.text, value.language, facts);
    if (read.line === undefined) {
      refused.push(read.refused);
      return [];
    }
    return [{ line: read.line, language: languageOf(value.language) }];
  });
}

const sameName = (a: string, b: string): boolean => foldName(a) === foldName(b);

/**
 * What the street is called there, or null where that cannot be told from a
 * translation: "Moyka embankment" and "quai de la Moïka" are two of those. Its
 * one own name; else the name for every language; else the one two languages
 * share, or one in two languages that others hold by halves ("Rue Esseghem -
 * Esseghemstraat"); else the title of the only Wikipedia that writes about it.
 */
export function localName({ labels, articles, ownNames }: StreetFacts): string | null {
  const own = [...new Map(byRankThen(ownNames.filter(({ qualifiers }) => !qualifiers?.P582), () => 0)
    .flatMap(({ value }) => (isMonolingual(value) ? [[foldName(value.text), plainName(value.text)] as const] : []))).values()];
  if (own.length === 1) return own[0];
  if (labels.mul) return plainName(labels.mul);
  const names = Object.values(labels).map(plainName);
  const shared = names.find((name, n) => names.some((other, m) => m > n && sameName(name, other)));
  if (shared) return shared;
  const twofold = names.find((name) => {
    const halves = name.split(' - ');
    return halves.length === 2 && halves.every(half => names.some(other => sameName(half, other)));
  });
  if (twofold) return twofold;
  if (own.length > 1) return own[0];
  const only = Object.entries(articles);
  return only.length === 1 ? plainName(only[0][1]) : null;
}

/** What a street is called by in English, after its name. */
const ENGLISH_TYPE = /\s(?:street|road|square|lane|avenue|boulevard|embankment|alley)$/i;

const numbersOf = ({ qualifiers }: CompactStatement): string[] => (qualifiers?.P670 ?? []).filter(number => typeof number === 'string');

/** Whether the name is a translation or a transcript, by what the town is called there: "Pamėnkalnio Street" in Vilnius, "Doroga k Shalashu" in Russia. */
function isTranslated(name: string, facts: AddressFacts): boolean {
  const { spokenAs } = facts;
  return inForeignLetters(name, facts) || spokenAs.size > 0 && !spokenAs.has('en') && ENGLISH_TYPE.test(name);
}

/** The line of one street and the number there, or why it makes none. */
function lineOn(on: CompactStatement, facts: AddressFacts): AddressLine | NoAddress {
  const houseNumber = numbersOf(on).join(', ');
  if (houseNumber === '') return 'no-number';
  const street = typeof on.value === 'string' ? facts.streets.get(on.value) : undefined;
  const name = street ? localName(street) : null;
  if (!street || !name || isTranslated(name, facts)) return 'street-name-unsure';
  const english = street.labels.en ? plainName(street.labels.en).replace(/ in \p{Lu}.*$/u, '') : null;
  const streetEn = english && !sameName(english, name) ? english : null;
  const line = addressLine({ street: name, streetEn, houseNumber, houseName: null, houseNameEn: null, readFrom: null }, facts.country);
  return line && !facts.names.has(foldName(line.text)) ? line : 'own-name';
}

/** The street the place is on, with its number there, in the order of its country. */
function streetLine(facts: AddressFacts, refused: NoAddress[]): AddressLine | null {
  for (const on of byRankThen(facts.onStreet, statement => Number(numbersOf(statement).length === 0))) {
    const line = lineOn(on, facts);
    if (typeof line !== 'string') return line;
    refused.push(line);
  }
  return null;
}

/** The address Wikidata gives the place, or why it gives none. */
export function wikidataAddress(facts: AddressFacts): ReadAddress {
  const refused: NoAddress[] = [];
  if ([...facts.stated, ...facts.onStreet].some(({ rank }) => rank === 'deprecated')) refused.push('deprecated');
  const [first, ...others] = statedLines(facts, refused);
  if (!first) {
    const line = streetLine(facts, refused);
    return { line, from: line ? 'P669' : null, refused };
  }
  // The same door in English, said by a value or by the street's own label.
  const door = doorOf(first.line);
  const street = streetLine(facts, []);
  const english = first.language === 'en' ? undefined
    : [...others.filter(({ language }) => language === 'en').map(({ line }) => line), street?.textEn].find(line => line && door !== '' && doorOf(line) === door);
  return { line: { text: first.line, textEn: english && !sameName(english, first.line) ? english : null }, from: 'P6375', refused };
}
