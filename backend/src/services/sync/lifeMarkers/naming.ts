/**
 * What a marker is called in the catalogue: whose it is and what it is, in
 * English, since most markers carry no name of their own and their inscription
 * is in the language of the street. "Ada Lovelace blue plaque"; "Karl Marx and
 * Friedrich Engels plaque" where a marker marks both lives.
 */

import type { ListedPerson } from '../../famousPeople/people.js';
import type { MarkerKind } from './candidates.js';

const KIND_WORDS: Readonly<Record<MarkerKind, string>> = {
  plaque: 'plaque',
  blue_plaque: 'blue plaque',
  stone: 'memorial stone',
  stele: 'stele',
  tablet: 'tablet',
};

/** "A", "A and B", "A, B and C". */
function joined(names: readonly string[]): string {
  if (names.length < 2) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

export function markerName(kind: MarkerKind, people: readonly Pick<ListedPerson, 'name'>[]): string {
  return `${joined(people.map(person => person.name))} ${KIND_WORDS[kind]}`;
}
