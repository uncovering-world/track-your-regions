/**
 * The address of a marker as one line a person would say (ADR-0312 decision 1),
 * put together from the parts the layer's build read (`address.ts`): "Palais
 * Wilczek, Herrengasse 5", "93 Mortimer Street". No town, no country.
 */

import type { MarkerAddress } from './address.js';

/**
 * The countries that write the house number before the street, by ISO code.
 *
 * Counted on the OpenStreetMap layer of 2026-12-22, over the objects that hold
 * the whole address (`addr:full`) beside its street and number: the number
 * stands first in 1,600 of the 1,601 that tell in the United States, all 60 in
 * France, 21 in the United Kingdom, 15 in India, 4 in Australia, 3 in Malaysia,
 * 2 in the Philippines and 2 in Mayotte, and in 8 of 9 in Haiti. It stands last
 * in Germany, Switzerland, South Korea, Chile, Estonia and Greece. Of the others
 * the layer holds too few such objects to count, and they are here because they
 * are known to write it so: Canada, Ireland, New Zealand, Luxembourg, Monaco and
 * the islands of the British Crown; Malta, Gibraltar, Bermuda and the English-speaking
 * Caribbean, with Belize and Guyana; South Africa, Zimbabwe, Ghana and Nigeria; Egypt, Morocco, Algeria
 * and Tunisia; Hong Kong, Singapore, Sri Lanka, Pakistan, Bangladesh and Vietnam;
 * and France's lands overseas. A country not here, or not known, puts the street first.
 */
const NUMBER_FIRST: ReadonlySet<string> = new Set([
  'AG', 'AI', 'AU', 'BB', 'BD', 'BL', 'BM', 'BS', 'BZ', 'CA', 'DM', 'DZ', 'EG', 'FR', 'GB', 'GD', 'GF', 'GG', 'GH', 'GI', 'GP', 'GY', 'HK',
  'HT', 'IE', 'IM', 'IN', 'JE', 'JM', 'KN', 'KY', 'LC', 'LK', 'LU', 'MA', 'MC', 'MF', 'MQ', 'MS', 'MT', 'MY', 'NC', 'NG', 'NZ', 'PF', 'PH',
  'PK', 'PM', 'RE', 'SG', 'TC', 'TN', 'TT', 'US', 'VC', 'VG', 'VI', 'VN', 'WF', 'YT', 'ZA', 'ZW',
]);

/** An address as a line: as it is written there, and in English where the map has that and it is another text. */
export interface AddressLine {
  text: string;
  textEn: string | null;
}

/** Whether every letter is a Latin one, so a reader of the English line can read it. */
const isLatin = (words: string): boolean => !/\p{L}/u.test(words.replace(/\p{Script=Latin}/gu, ''));

/** The words with no accents, case or punctuation, to tell one name written two ways. */
const folded = (words: string): string =>
  words.replaceAll('№', ' ').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * Whether a house's name says only what the street or the number says already:
 * "Villa des Arts" on Villa des Arts, "корпус №7" of the house 4 к7 in Moscow.
 * A word with a whole number is a name: a Studio 54 at number 54 is said.
 */
function repeats(name: string, street: string | null, number: string | null): boolean {
  const said = folded(name);
  if (street !== null && [street, `${street} ${number ?? ''}`, `${number ?? ''} ${street}`].some(words => folded(words) === said)) return true;
  if (number === null) return false;
  const numbered = /^(?:\p{L}+ )?(\d+)$/u.exec(said);
  if (said === folded(number)) return true;
  // Each of a house's numbers by itself, since "54, 56" are two whole ones.
  return numbered !== null && number.split(',').map(one => one.split(/\D+/).filter(Boolean)).some(parts => parts.length > 1 && parts.includes(numbered[1]));
}

/** The house's number as a line says it: the map lists two of one house with a semicolon, and may leave a comma after one. */
const numberOf = (held: string | null): string | null =>
  held?.split(/[;,]/).map(each => each.trim()).filter(each => each !== '').join(', ') || null;

/** The street with its number as the country writes them. */
function streetLine(street: string, number: string | null, numberFirst: boolean): string {
  if (number === null) return street;
  return numberFirst ? `${number} ${street}` : `${street} ${number}`;
}

const joined = (house: string | null, street: string): string => (house === null ? street : `${house}, ${street}`);

/**
 * The line of `address`, in the order of the country with the ISO code
 * `country`; null where the map gives no street. A house's name alone says no
 * address (ADR-0309): "Stalin's birthplace" is what the museum in Gori is, and
 * not where it stands.
 *
 * The English line is made of English names alone, and of a local one that is
 * in Latin letters: a house in Tbilisi with no English name is left out of
 * "Elene Akhvlediani Street 39". A street that cannot be read so leaves a house
 * with a number with no English line, since the house's name alone would lose
 * the number.
 */
export function addressLine(address: MarkerAddress, country: string | null): AddressLine | null {
  const { street, streetEn } = address;
  const number = numberOf(address.houseNumber);
  const named = address.houseName !== null && !repeats(address.houseName, street, number);
  const house = named ? address.houseName : null;
  const numberFirst = country !== null && NUMBER_FIRST.has(country);

  if (street === null) return null;
  const text = joined(house, streetLine(street, number, numberFirst));

  const readable = (english: string | null, local: string | null): string | null =>
    english ?? (local !== null && isLatin(local) ? local : null);
  const houseEn = readable(named ? address.houseNameEn : null, house);
  const roadEn = readable(streetEn, street);
  const saysEnglish = streetEn !== null || (named && address.houseNameEn !== null);
  if (!saysEnglish || (roadEn === null && number !== null)) return { text, textEn: null };
  const textEn = roadEn === null ? houseEn : joined(houseEn, streetLine(roadEn, number, numberFirst));
  return { text, textEn: textEn === text ? null : textEn };
}
