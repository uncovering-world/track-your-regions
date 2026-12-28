/**
 * The address Wikidata gives a place (ADR-0312, #1193): its stated street
 * address (P6375), else the street it is on (P669) with the house's number
 * there (P670), as one line, and the same address in English where Wikidata
 * has that.
 *
 * Never a deprecated statement or one that ended, and preferred ones first. Of
 * several addresses alike in rank, one in a language the place's own town is
 * named in there comes first, then one in any language but English. Of those
 * equally good the line given before stands (`heldValues.ts`, ADR-0341), else
 * the lowest statement id's. A town is named there as Wikidata states its own
 * name (P1705, P1448), never by the languages of a country (#1905).
 * The next is asked where one names no street, or is in letters the town does
 * not write its own name in.
 */

import type { CompactStatement, CompactValue } from '../../dumps/wikidata/compactEntity.js';
import { heldOrPicked } from '../heldValues.js';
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
  /** Those streets, and the streets and squares it is said to lie in, by item. */
  streets: ReadonlyMap<string, StreetFacts>;
  /** The languages its town's own name of today is stated in, by their first part: `de` for `de-ch`. */
  spokenAs: ReadonlySet<string>;
  /** That name in every form stated, whose letters say how the town writes; empty where none is stated. */
  townNames: readonly string[];
  /** The ISO code of the country it stands in, for the order of street and number; null where none is known. */
  country: string | null;
  /** Whether a street with no number is an answer too, as a monument's or a sculpture's square is. */
  streetAlone: boolean;
}

/** Why an item with a statement of its address gives none. */
export type NoAddress = RefusedAs | 'not-text' | 'foreign-letters' | 'deprecated' | 'ended' | 'no-number' | 'street-name-unsure';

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

/** Whether the statement says the address was the place's until a day: Stalinplatz in Vienna, until 1956. */
const hasEnded = ({ qualifiers }: CompactStatement): boolean => Boolean(qualifiers?.P582);

type Weight = (statement: CompactStatement) => number;

/** Which of two statements a rank or a weight sets before the other; zero for two equally good ones. */
const better = (a: CompactStatement, b: CompactStatement, weight: Weight): number =>
  Number(b.rank === 'preferred') - Number(a.rank === 'preferred') || weight(a) - weight(b);

const byRankThen = <T extends CompactStatement>(statements: readonly T[], weight: Weight): T[] =>
  statements.filter(({ rank }) => rank !== 'deprecated').sort((a, b) => better(a, b, weight) || (a.id < b.id ? -1 : 1));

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
  statement: CompactStatement;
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

/** How far a stated address's language is from the town's own. */
const awayFromTheTown = ({ spokenAs }: AddressFacts): Weight => ({ value }) => {
  if (!isMonolingual(value)) return 3;
  const language = languageOf(value.language);
  if (spokenAs.has(language)) return 0;
  return language === 'en' ? 2 : 1;
};

/** The stated addresses that make a line, the best first. */
function statedLines(facts: AddressFacts, refused: NoAddress[]): Stated[] {
  return byRankThen(facts.stated.filter(statement => !hasEnded(statement)), awayFromTheTown(facts)).flatMap((statement) => {
    const { value } = statement;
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
    return [{ statement, line: read.line, language: languageOf(value.language) }];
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

const numbersOf = ({ qualifiers }: CompactStatement): string[] => (qualifiers?.P670 ?? []).filter((number): number is string => typeof number === 'string' && /\d/.test(number));

/** A numbered street with no side of the town, whose doors are twice: 20 East and 20 West 34th Street in New York. */
const NO_SIDE = /^\d+(?:st|nd|rd|th) Street$/;

/** Whether the name is a translation or a transcript, by what the town is called there: "Pamėnkalnio Street" in Vilnius, "Doroga k Shalashu" in Russia. */
function isTranslated(name: string, facts: AddressFacts): boolean {
  const { spokenAs } = facts;
  return inForeignLetters(name, facts) || spokenAs.size > 0 && !spokenAs.has('en') && ENGLISH_TYPE.test(name);
}

/** The street's English label with nothing that tells it from another: "Koszykowa Street in Warsaw". */
const englishName = ({ labels }: StreetFacts): string | null => (labels.en ? plainName(labels.en).replace(/ in \p{Lu}.*$/u, '') : null);

/** Whether one name holds the other, so that beside it it tells a reader nothing: "Rue au Beurre - Boterstraat" beside "Boterstraat". */
const holdsTheOther = (a: string, b: string): boolean => foldName(a).includes(foldName(b)) || foldName(b).includes(foldName(a));

/** The line of one street and the number there, or why it makes none; `alone` takes a street with no number. */
function lineOn(on: CompactStatement, facts: AddressFacts, alone: boolean): AddressLine | NoAddress {
  const houseNumber = numbersOf(on).join(', ') || null;
  if (houseNumber === null && !alone) return 'no-number';
  const street = typeof on.value === 'string' ? facts.streets.get(on.value) : undefined;
  const name = street ? localName(street) : null;
  if (!street || !name || isTranslated(name, facts) || NO_SIDE.test(name)) return 'street-name-unsure';
  const english = englishName(street);
  const isSame = houseNumber === null ? holdsTheOther : sameName;
  const streetEn = english && !isSame(english, name) ? english : null;
  const line = addressLine({ street: name, streetEn, houseNumber, houseName: null, houseNameEn: null, readFrom: null }, facts.country);
  return line && !facts.names.has(foldName(line.text)) ? line : 'own-name';
}

/** A street with a number goes before one without. */
const withoutNumber: Weight = statement => Number(numbersOf(statement).length === 0);

/**
 * The street the place is on, with its number there, in the order of its country; one with no number only where that is an answer and none has
 * one. Every line as good as the first, which is the one to take; what is refused is said of those before it.
 */
function streetLines(facts: AddressFacts, refused: NoAddress[]): AddressLine[] {
  const streets = byRankThen(facts.onStreet.filter(statement => !hasEnded(statement)), withoutNumber);
  for (const alone of facts.streetAlone ? [false, true] : [false]) {
    const read = streets.map(on => ({ on, line: lineOn(on, facts, alone) }));
    const first = read.findIndex(({ line }) => typeof line !== 'string');
    refused.push(...(first < 0 ? read : read.slice(0, first)).flatMap(({ line }) => (typeof line === 'string' ? [line] : [])));
    if (first < 0) continue;
    return read.slice(first).flatMap(({ on, line }) => (typeof line !== 'string' && better(on, read[first].on, withoutNumber) === 0 ? [line] : []));
  }
  return [];
}

/** Every name the street has, folded. */
const namesOfStreet = ({ labels, articles, ownNames }: StreetFacts): string[] =>
  [...Object.values(labels), ...Object.values(articles), ...ownNames.flatMap(({ value }) => (isMonolingual(value) ? [value.text] : []))]
    .map(name => foldName(plainName(name))).filter(name => name !== '');

/** Whether the line names the street the place has a number on. */
const onOneStreet = (line: string, { onStreet, streets }: AddressFacts): boolean => onStreet.some((on) => {
  const street = numbersOf(on).length > 0 && typeof on.value === 'string' ? streets.get(on.value) : undefined;
  return street !== undefined && namesOfStreet(street).some(name => ` ${foldName(line)} `.includes(` ${name} `));
});

/** What a line that is only a street's name is in English, by the street's own label: ميدان التحرير is Tahrir Square. */
function streetInEnglish(line: string, { streets }: AddressFacts): string | null {
  const its = [...streets.values()].find(street => street.labels.en && namesOfStreet(street).includes(foldName(line)));
  const english = its ? englishName(its) : null;
  return english && !holdsTheOther(english, line) ? english : null;
}

/** The stated line's address in English: the same door by an English value or by the street's label, or a street alone by its own. */
function inEnglish(first: Stated, others: readonly Stated[], street: AddressLine | null, facts: AddressFacts): string | null {
  if (first.language === 'en') return null;
  const door = doorOf(first.line);
  const english = door === '' ? streetInEnglish(first.line, facts)
    : [...others.filter(({ language }) => language === 'en').map(({ line }) => line), street?.textEn].find(line => line && doorOf(line) === door);
  return english && !sameName(english, first.line) ? english : null;
}

/** An address and which statement gave it. */
type Answer = Pick<ReadAddress, 'from'> & { line: AddressLine };

/** The address a stated line comes to: the line with its English, or, of a street alone, the street's with its number there. */
function answersOf(first: Stated, lines: readonly Stated[], streets: readonly AddressLine[], facts: AddressFacts): Answer[] {
  // The street alone is said, and its number is known by the other statement: "Široká ulice" is Široká 3.
  if (streets.length > 0 && doorOf(first.line) === '' && onOneStreet(first.line, facts)) return streets.map(line => ({ line, from: 'P669' }));
  const others = lines.filter(line => line !== first);
  return [{ line: { text: first.line, textEn: inEnglish(first, others, streets[0] ?? null, facts) }, from: 'P6375' }];
}

/**
 * The address Wikidata gives the place, or why it gives none. `held` is the line it gave before, which stands while an equally good statement
 * comes to it.
 */
export function wikidataAddress(facts: AddressFacts, held: string | null = null): ReadAddress {
  const refused: NoAddress[] = [];
  if ([...facts.stated, ...facts.onStreet].some(({ rank }) => rank === 'deprecated')) refused.push('deprecated');
  if ([...facts.stated, ...facts.onStreet].some(hasEnded)) refused.push('ended');
  const lines = statedLines(facts, refused);
  const streets = lines.length === 0 ? streetLines(facts, refused) : streetLines({ ...facts, streetAlone: false }, []);
  const best = lines.filter(({ statement }) => better(statement, lines[0].statement, awayFromTheTown(facts)) === 0);
  const answers: Answer[] = lines.length === 0 ? streets.map(line => ({ line, from: 'P669' })) : best.flatMap(first => answersOf(first, lines, streets, facts));
  const line = heldOrPicked('address', answers[0]?.line ?? null, answers.map(answer => answer.line), held === null ? null : { text: held });
  return { line, from: answers.find(answer => answer.line === line)?.from ?? null, refused };
}
