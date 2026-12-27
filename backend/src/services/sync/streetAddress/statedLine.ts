/**
 * One stated address, as Wikidata holds it (P6375), made the line a person says
 * (ADR-0312 decision 1): "Via Giuseppe Verdi 31, 29010 Villanova Sull'Arda" is
 * "Via Giuseppe Verdi 31".
 *
 * Whoever typed it wrote it as they liked: the town first or last, the number
 * before or after the street, a district, a region, a postcode, a floor. So the
 * line is not what is left once the town is cut off, which would leave a
 * district the town's name does not say. It is found: the part that names a
 * street, by a street's word or a house's number, with the number beside it and
 * the house's own name before it. The words are kept as they were typed. A
 * value of which no part is one says no address.
 */

import { namesHouse, namesStreet, opensAsStreet, streetBeginsInside } from './streetWords.js';

/** Why a stated value gives no line. */
export type RefusedAs =
  /** Several addresses in one value, as a palace and its park have. */
  | 'several-addresses'
  /** Only the town, a district or the name of the place's own ground: "3400 Hillerød", "Isola Caprera, La Maddalena". */
  | 'no-street'
  /** A number that may be the street's or the village's: "Hauptstraße, Kierling 187". */
  | 'number-unsure'
  /** The town with a number: "Żarnowiec 133". */
  | 'town-and-number'
  /** Only the place's own name: "Hampton Court Palace, East Molesey KT8 9AU". */
  | 'own-name';

export type StatedLine = { line: string; refused?: undefined } | { line?: undefined; refused: RefusedAs };

/** What is known of the place whose address it is. */
export interface AddressedPlace {
  /** The place's own names, folded, which its address never repeats. */
  names: ReadonlySet<string>;
  /** The towns, districts and regions it lies in, by every name they have, folded (`foldName`). */
  towns: ReadonlySet<string>;
  /** The postcodes its item states. */
  postcodes: ReadonlySet<string>;
}

/** A name with no accents, case or punctuation, to tell one written two ways. */
export const foldName = (name: string): string =>
  name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/ß/g, 'ss').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** A name without what tells it from another's: "Улица Льва Толстого (Москва)", "Lordship Lane, Haringey". */
export const plainName = (name: string): string =>
  name.replace(/\([^()]*\)/g, '').split(',')[0].replace(/[\u200e\u200f]/g, '').replace(/\s+/g, ' ').trim();

/** A value this long lists several doors. */
const LONGEST = 160;

const UK_POSTCODE = /(?:^|\s)[A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2}(?=\s|$)/g;
/** A Portuguese postcode typed with spaces around its hyphen, which would divide it in two: "1249 - 017". */
const SPACED_POSTCODE = /(?<=^|[\s,])(\d{4}) [-–] (\d{3})(?=[\s,]|$)/gu;
/** A postcode inside a part, with the town after it or the end: "rue Vauquelin 14000", "Montmorency" after 95160, "L-1728 Luxembourg". */
const INNER_POSTCODES = [/ (?:[A-Z]{1,2}-\d{4,6}|\d{5}|\d{2}-\d{3})(?: \p{L}.*)?$/u, / \d{4}-\d{3}(?: \p{L}.*)?$/u, / \d{4} \p{Lu}.*$/u];
/** What stands before a house's number as its sign: "д. 100", "No: 24", "бр. 5". */
const NUMBER_SIGN = /^(?:д|дом|буд|будинок|б|no|nr|n|№|бр|nº|n\.º)[.:]?\s?(?=\d)/iu;
/** What a house's number is written with, one word at a time: "20 bis et 22", "39/12", "95-б", "10 տուն". */
const NUMBER_WORD = /^(?:\d{1,5}\p{L}?|\p{L}|bis|ter|and|et|տուն)$/iu;

/** Whether the text is a house's number and nothing more. Read word by word, so that a long one costs no more than its length. */
function isHouseNumber(text: string): boolean {
  const number = text.replace(NUMBER_SIGN, '');
  return /^\d/.test(number) && number.split(/[\s–/-]+/).every(word => word === '' || NUMBER_WORD.test(word));
}

/** Whether the part is a name with a house's number after it: "Londres 247", "Hoża 42", "Скадарска бр. 5", "Presbítero Carballo 5042 (Calle 111)". */
function endsInNumber(part: string): boolean {
  if (/^\d/.test(part) || !/\p{L}{2}/u.test(part)) return false;
  const words = part.replace(/ \([^()]*\)$/, '').replace(/\.(?=\d)/g, '. ').split(' ');
  return words.some((_, n) => n > 0 && isHouseNumber(words.slice(n).join(' ')));
}

/** The building behind a number: "литера А", "строение 1". */
const BUILDING_PART = /^(?:строение|стр\.|корпус|корп\.|к\.|литера?|лит\.)\s*[\p{L}\d]{1,3}$/iu;
/** A number with a name after it, which is a postcode and its town where the number is long. */
const NUMBER_AND_NAME = /^(?:no\.\s*)?\d{1,3}[a-z]?(?:[-–]\d{1,4}[a-z]?)?\s+\p{L}/iu;
const POSTCODE_AND_TOWN = /^(?:[A-Z]{1,2}-)?\d{4,6}\s+\p{L}/u;
/** Beside something, and not at it. */
const BESIDE = /^(?:near|nr|nr\.|off|bei|opposite|behind|возле|près|între)\s/iu;
/** Counted in something other than houses: a road's kilometre, a parcel of the land register, a flat, a post office box. */
const NO_HOUSE_NUMBER = /(?:^(?:km|cp|кв|apt|p\.?\s?o\.?\s?box)[.\s])|cadastr/iu;
/** A street with an ordinal for its number, "12e Avenue" and "1-ին փողոց", which is no house's. */
const ORDINAL_STREET = /^\d+(?:-?(?:e|er|ère|st|nd|rd|th|й|я|ին))\s/iu;

/** The parts the value is written in, without what is never a part of a line: a label, wiki marks, "no number". */
function partsOf(value: string): string[] {
  return value
    .replace(/[[\]]/g, '').replace(/^(?:osoite|adresse|address|indirizzo)\s*:\s*/iu, '').replace(/^c\/o\s+/i, '')
    .replace(/(?:^|[\s,])(?:s\/n|s\.?n\.?c\.?|n\.n\.)(?=$|[\s,.])/giu, ' ')
    .replace(SPACED_POSTCODE, '$1-$2')
    .split(/[,;،]|\s[-–‒—](?=\s|$)/u)
    .map(part => part.replace(/\s+/g, ' ').trim().replace(UK_POSTCODE, '').trim())
    .map(part => INNER_POSTCODES.reduce((left, postcode) => left.replace(postcode, ''), part))
    // A full stop ends a number or a long word, and shortens a short one: "Main St.".
    .map(part => part.replace(/(?<=\d|(?:\p{L}{5}))\.$/u, ''))
    // The rest of a postcode a country's letters open, "SE-170 79", and a Portuguese one by itself, "1249-017".
    .filter(part => part !== '' && !/^(?:[A-Z]{1,2}-\d[\d ]+|\d{4}-\d{3})$/.test(part));
}

/** The words by which a town, a village, a district or a region is called one: "г. Таганрог", "municipiul Iași", "Kec. Depok". */
const TOWN_WORDS = new Set([
  'isola', 'г', 'гр', 'град', 'город', 'м', 'місто', 'с', 'село', 'пос', 'посёлок', 'область', 'обл', 'район', 'р-н', 'município', 'municipiul',
  'oraș', 'comuna', 'city', 'town', 'kota', 'kec', 'kab', 'şəhəri', 'գյուղ',
]);
const withoutTownWords = (part: string): string => part.split(' ').filter(word => !TOWN_WORDS.has(word.toLowerCase().replace(/\.$/, ''))).join(' ');

const isTown = (part: string, { towns }: AddressedPlace): boolean => {
  const named = foldName(part);
  return towns.has(named) || towns.has(foldName(withoutTownWords(part)));
};

/** The quarter of the town a street of Washington or Miami is in, which its name ends in. */
const DIRECTION = /^(?:NE|NW|SE|SW|N|S|E|W)$/;

const ENGLISH_TYPES = new Set(['st', 'street', 'road', 'rd', 'ave', 'avenue', 'lane', 'drive']);

/** The part with no town after its street: "30 Mouat St Fremantle". */
function withoutTownAfter(part: string, place: AddressedPlace): string {
  const words = part.split(' ');
  for (let kept = words.length - 1; kept >= 2; kept -= 1) {
    const street = words.slice(0, kept);
    // A street's own name may be the town's, "29 rue Descartes" in Descartes: the type has to stand after a name.
    const after = words.slice(kept).join(' ');
    if (!DIRECTION.test(after) && isTown(after, place) && ENGLISH_TYPES.has(street.at(-1)!.toLowerCase().replace(/\.$/, ''))
      && street.slice(0, -1).some(word => /^\p{L}{2}/u.test(word))) return street.join(' ');
  }
  return part;
}

/** The part without the place's own name before its street: "Museo Czartoryski ul. Św. Jana 19". The name stays where no street's word follows it. */
function withoutOwnNameBefore(part: string, { names }: AddressedPlace): string {
  const words = part.split(' ');
  const from = words.findIndex((_, n) => n > 0 && names.has(foldName(words.slice(0, n).join(' '))) && opensAsStreet(words.slice(n).join(' ')));
  return from > 0 ? words.slice(from).join(' ') : part;
}

/** Which part the street is: one with a street's word, else one with a house's number. */
function streetAt(parts: readonly string[], place: AddressedPlace, german: boolean): number {
  const usable = parts.map(part => !BESIDE.test(part) && !NO_HOUSE_NUMBER.test(part) && !isHouseNumber(part) && !BUILDING_PART.test(part) && !place.names.has(foldName(part)) && !isTown(part, place));
  const byWord = parts.findIndex((part, n) => usable[n] && namesStreet(part, german)
    // "92318 Neumarkt": a long number before one word is a postcode.
    && !/^\d{4,6}\s+\S+$/u.test(part));
  if (byWord >= 0) return byWord;
  return parts.findIndex((part, n) => usable[n] && !POSTCODE_AND_TOWN.test(part) && (
    endsInNumber(part) || (n === 0 && NUMBER_AND_NAME.test(part))
    || (/\p{L}{2}/u.test(part) && [parts[n + 1], n === 1 ? parts[0] : undefined].some(beside => isNumber(beside, place) && !/\d{5}/.test(beside!)))
  ));
}

const isNumber = (part: string | undefined, { postcodes }: AddressedPlace): boolean =>
  part !== undefined && isHouseNumber(part) && !postcodes.has(part);

/** Whether the part holds the house's number already, after the street or before it. */
const holdsNumber = (part: string): boolean =>
  endsInNumber(part) || (/^(?:no\.\s*)?\d\S*\s+\p{L}/iu.test(part) && !ORDINAL_STREET.test(part));

/** The number the street has in the parts after it, and what of a building stands with it. */
function numbersAfter(parts: readonly string[], at: number, place: AddressedPlace): string[] {
  const taken: string[] = [];
  let numbered = holdsNumber(parts[at]);
  for (const part of parts.slice(at + 1)) {
    if (isNumber(part, place) && (!numbered || /^\D*\d{1,3}\D*$/.test(part))) numbered = true;
    else if (!(numbered && BUILDING_PART.test(part)) && !(taken.length === 0 && DIRECTION.test(part))) break;
    taken.push(part);
  }
  return taken;
}

/** The numbers that stand before the street: "84, rue Claude-Monet", "2, 4 And 6, North Parade". */
function numbersBefore(parts: readonly string[], at: number, place: AddressedPlace): string[] {
  if (holdsNumber(parts[at])) return [];
  let from = at;
  while (from > 0 && isNumber(parts[from - 1], place)) from -= 1;
  return parts.slice(from, at);
}

/** A number with a town's name before it, where the street before it has none: "Obere Hauptstraße, Rohrau 25". */
function villageNumber(after: string | undefined, place: AddressedPlace, german: boolean): { number: string } | 'unsure' | null {
  if (after === undefined || !endsInNumber(after) || namesStreet(after, german)) return null;
  const [, name, number] = /^(.*\p{L})\s+(\d.*)$/u.exec(after) ?? [];
  return name && [...place.towns].some(town => town === foldName(name) || town.startsWith(`${foldName(name)} `)) ? { number } : 'unsure';
}

/** The part before the street, where it is the name of the house and not of the place: "Water House, Lloyd Park". */
const houseBefore = (part: string | undefined, place: AddressedPlace): string[] =>
  (part !== undefined && namesHouse(part) && !/museum|gallery/i.test(part) && !BESIDE.test(part) && !place.names.has(foldName(part)) && !isTown(part, place) ? [part] : []);

/** A postcode before the town: "〒921-8023", "921-8023", "810000", "104 台北市". A shorter number is the house's: "12 皇后大道中". */
const EAST_ASIAN_POSTCODES = [/^〒\s*[\d-]+/u, /^\d{3}-\d{4}(?!\d)/u, /^\d{5,6}(?!\d)/u, /^\d{3}(?=\s?\p{L}{1,3}[市縣])/u];
const EAST_ASIAN_COUNTRIES = ['中国', '中國', '日本', '대한민국'];

/** The line of an address in a script written with no spaces, or its town first: 東京都台東区池之端1-4-24 is 池之端1-4-24. */
function eastAsianLine(value: string): StatedLine {
  // Of the parts a comma divides, the street's is the first with a number: the country and the storey have a part of their own.
  const parts = EAST_ASIAN_POSTCODES.reduce((left, postcode) => left.replace(postcode, ''), value)
    .split(/[,，、]/u).map(part => part.trim().replace(/\d{1,3}[樓楼階层層]$/u, '').trim());
  const words = (parts.find(part => /\d/.test(part)) ?? '').split(/\s+/);
  const said = (words.length > 1 && EAST_ASIAN_COUNTRIES.includes(words.at(-1)!) ? words.slice(0, -1) : words).join(' ');
  const line = /\p{Script=Hangul}/u.test(said)
    ? said.split(/\s+/).filter(word => !/[시도군구]$/u.test(word)).join(' ')
    : [/^(?:中国|中國|日本)/u, /^\p{L}{1,3}?[省県縣都府道]/u, /^\p{L}{1,5}?[市郡]/u, /^\p{L}{1,4}?[区區]/u].reduce((left, division) => left.replace(division, ''), said);
  return /^\p{L}.*\d|^\d{1,4}\s*\p{L}{2}/u.test(line) ? { line } : { refused: 'no-street' };
}

/** The line a person says of the address `value`, written in `language`, of `place`. */
export function statedLine(value: string, language: string, place: AddressedPlace): StatedLine {
  if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(value)) return eastAsianLine(value);
  if (value.length > LONGEST) return { refused: 'several-addresses' };
  const german = /^de\b/.test(language);
  const parts = partsOf(value).map(part => withoutOwnNameBefore(withoutTownAfter(part, place), place)).map((part) => {
    const from = streetBeginsInside(part);
    return from > 0 ? part.slice(from) : part;
  });
  const at = streetAt(parts, place, german);
  if (at < 0) return { refused: parts.some(part => place.names.has(foldName(part))) ? 'own-name' : 'no-street' };

  const before = numbersBefore(parts, at, place);
  const after = numbersAfter(parts, at, place);
  const village = before.length + after.length === 0 && !holdsNumber(parts[at]) ? villageNumber(parts[at + 1], place, german) : null;
  if (village === 'unsure') return { refused: 'number-unsure' };
  const street = village ? `${parts[at]} ${village.number}` : parts[at];
  if (after.length > 0 ? isTown(street, place) : isTown(street.replace(/ \d.*$/u, ''), place) && !namesStreet(street, german)) return { refused: 'town-and-number' };

  const line = [...houseBefore(parts[at - before.length - 1], place), ...before, street, ...after].join(', ');
  return place.names.has(foldName(line)) ? { refused: 'own-name' } : { line };
}
