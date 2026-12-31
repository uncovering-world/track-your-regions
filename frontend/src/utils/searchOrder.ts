/** The answers of the search box in the order they are shown: what bears the typed name comes first. */

import type { ExperienceSearchResult } from '../api/experiences';

/** Letters Unicode does not take apart into a plain one and its accent. */
const PLAIN: Readonly<Record<string, string>> = { ł: 'l', ø: 'o', đ: 'd', ð: 'd', ı: 'i', ß: 'ss', æ: 'ae', œ: 'oe', þ: 'th' };

/** A name without its case, accents and punctuation: "Al-Hirah" and "al hirah" are one name. */
function plainName(name: string): string {
  return name.toLowerCase().normalize('NFD')
    .replace(/[\p{M}'’ʻʼʾʿ]/gu, '')
    .replace(/[łøđðıßæœþ]/g, letter => PLAIN[letter])
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** A place as the search answers: by which name, and whether that name is the typed one, the server says. */
type FoundPlace = Pick<ExperienceSearchResult, 'name' | 'also_called' | 'bears_name'>;

export type SearchGroupKind = 'regions' | 'places' | 'similar';

export interface SearchOrder<Region> {
  /** The groups from the top down. */
  groups: SearchGroupKind[];
  regions: Region[];
  /** Regions only spelt like the typed words, held back from `regions` while a place's name contains them. */
  similar: Region[];
}

/**
 * Regions come before places but for two cases (#3882): a place that bears the typed name stands above
 * regions that do not, and a region that is only spelt like it stands below places that contain it.
 */
export function searchOrder<Region extends { name: string }>(
  query: string,
  regions: readonly Region[],
  places: readonly FoundPlace[],
): SearchOrder<Region> {
  const typed = plainName(query);
  const words = typed.split(' ');
  // From the start of a word: "Al Qahirah" has "hirah" in it and is no answer to "Al-Hirah".
  const holdsWords = (name: string) => {
    const plain = ` ${plainName(name)}`;
    return typed !== '' && words.every(word => plain.includes(` ${word}`));
  };
  const isAnswer = (place: FoundPlace) => place.bears_name || holdsWords(place.name) || holdsWords(place.also_called ?? '');

  if (!places.some(isAnswer)) return { groups: ['regions', 'places'], regions: [...regions], similar: [] };
  const placeFirst = places.some(place => place.bears_name) && !regions.some(region => plainName(region.name) === typed);
  return {
    groups: placeFirst ? ['places', 'regions', 'similar'] : ['regions', 'places', 'similar'],
    regions: regions.filter(region => holdsWords(region.name)),
    similar: regions.filter(region => !holdsWords(region.name)),
  };
}
