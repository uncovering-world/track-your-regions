/**
 * A list of Famous people's places by the person (#3462): each person once,
 * with the places of theirs the list shows under them. Vienna's Franz Schubert
 * heads six places, where the list by place named him six times.
 *
 * A place of two people is a row under each, and still one place: Franz
 * Grillparzer and Joseph von Eichendorff lived in one house in Vienna. A person
 * is told by their Wikidata item, since two people may share a name.
 *
 * And which places of the region are one person's, for the map to show them
 * together (`peopleOfSeveralPlaces`).
 *
 * Pure, and about which rows stand where alone. What a row says is
 * `wordsUnderPerson` (`components/shared/lifeWords.ts`), and drawing it is each
 * list's own.
 */

import { FAMOUS_PEOPLES_PLACES_KIND_ID } from '@tyr/shared/placeTypes';
import type { Experience } from '../api/experiences';
import { byFame, nameInKind } from './placeKinds';

/** A place as a list shows it: under a person, named by their item, or by itself. */
export interface ListedPlace extends Experience {
  under_person?: string;
}

/** One person and the places of theirs a list shows. */
export interface PersonGroup {
  /** Their Wikidata item, the group's identity. */
  qid: string;
  name: string;
  /** Who they were, as the answer says it: "Austrian composer". Null where none of the places says. */
  who: string | null;
  /** They are on the world list (ADR-0277), as far as the places tell (`saysOfThemAlone`). */
  worldwide: boolean;
  /** Their places, by the year they were first there, those with no year last. */
  places: ListedPlace[];
}

/** A kind's places by the person, and those that name nobody, as they came. */
export interface PlacesByPerson {
  people: PersonGroup[];
  unnamed: Experience[];
}

/** Each place's row under each of its people, kept for as long as the place's own object lives: a row is memoised on it. */
const personRows = new WeakMap<Experience, Map<string, ListedPlace>>();

function rowUnder(place: Experience, qid: string): ListedPlace {
  const rows = personRows.get(place) ?? new Map<string, ListedPlace>();
  personRows.set(place, rows);
  const row = rows.get(qid) ?? { ...place, under_person: qid };
  rows.set(qid, row);
  return row;
}

/** The year the row's person was first there, or the only one said; those with none come last. */
function firstYear(row: ListedPlace): number {
  const life = row.marked_lives?.find(({ qid }) => qid === row.under_person);
  return life?.from_year ?? life?.until_year ?? Infinity;
}

const byYearThenName = (a: ListedPlace, b: ListedPlace): number => {
  const [ya, yb] = [firstYear(a), firstYear(b)];
  return ya === yb ? nameInKind(a).localeCompare(nameInKind(b)) : ya - yb;
};

/**
 * Whether the place says its person is known worldwide. It says so of itself, so
 * of a place of two people it does not tell which of them it is, and its card
 * says it instead.
 */
const saysOfThemAlone = (row: ListedPlace): boolean => row.person_known_worldwide === true && row.marked_lives?.length === 1;

/** The best known of a person's places, which is where they stand among the others (`byFame`). */
const bestKnown = (places: ListedPlace[]): ListedPlace => places.reduce((best, row) => (byFame(row, best) < 0 ? row : best));

/**
 * The places by their people: the best known first, as a list of places is
 * (`byFame`), and otherwise by the person's name.
 */
export function groupByPerson(places: readonly Experience[]): PlacesByPerson {
  const people = new Map<string, PersonGroup>();
  const unnamed: Experience[] = [];
  for (const place of places) {
    if (!place.marked_lives?.length) unnamed.push(place);
    for (const { qid, label, who } of place.marked_lives ?? []) {
      const person = people.get(qid) ?? { qid, name: label, who: null, worldwide: false, places: [] };
      people.set(qid, person);
      person.who ??= who ?? null;
      person.places.push(rowUnder(place, qid));
    }
  }
  for (const person of people.values()) {
    person.worldwide = person.places.some(saysOfThemAlone);
    person.places.sort(byYearThenName);
  }
  const ordered = [...people.values()].sort((a, b) =>
    byFame(bestKnown(a.places), bestKnown(b.places)) || a.name.localeCompare(b.name));
  return { people: ordered, unnamed };
}

/** A kind's places by the person where the kind is Famous people's places, null in every other. */
export function peopleOfKind(places: readonly Experience[]): PlacesByPerson | null {
  return places[0]?.kind_id === FAMOUS_PEOPLES_PLACES_KIND_ID ? groupByPerson(places) : null;
}

/** A person with several places, and the ids of them all. */
export interface PersonPlaces {
  name: string;
  placeIds: ReadonlySet<number>;
}

/**
 * The people with several of the places, by their item: whose places the map can show together. `places`
 * are the kind's in the whole region as the reader narrowed it, wherever the map stands. Nobody with one
 * place is here: their row takes the map to it already.
 */
export function peopleOfSeveralPlaces(places: readonly Experience[]): ReadonlyMap<string, PersonPlaces> {
  const people = new Map<string, { name: string; placeIds: Set<number> }>();
  for (const place of places) {
    for (const { qid, label } of place.marked_lives ?? []) {
      const person = people.get(qid) ?? { name: label, placeIds: new Set() };
      people.set(qid, person);
      person.placeIds.add(place.id);
    }
  }
  return new Map([...people].filter(([, { placeIds }]) => placeIds.size > 1));
}

/** Whether a row under a person shows an address read from OpenStreetMap, whose credit the list then carries (ADR-0312). A row under nobody shows no address. */
export const showsMapAddress = (byPerson: PlacesByPerson | undefined): boolean =>
  byPerson?.people.some(({ places }) => places.some(({ address }) => address?.from_map === true)) ?? false;
