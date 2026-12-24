/**
 * The types a kind's list can be narrowed to (#589), read off the rows it holds:
 * a World Heritage list in Italy offers Cultural, Natural and Mixed, a Places of
 * worship list Cathedral, Church, Mosque…, each with how many of the list's rows
 * it keeps. A kind with no types, or a list whose rows are all of one type, offers
 * none — a filter that cannot narrow anything is no choice.
 *
 * A place of Famous people's places answers to every type its acts make it
 * (`typesOf`, ADR-0281), so the chips there may count more than the rows. Its
 * list narrows a second way as well, to the places of people known worldwide
 * (#3361), and the two hold together (`Narrowing`).
 */

import { FAMOUS_PEOPLES_PLACES_KIND_ID, typesOfActs } from '@tyr/shared/placeTypes';
import { typeWordFor } from './experienceTypes';

export interface TypeChoice {
  type: string;
  count: number;
}

/** A place as one kind shows it: that kind, its type there, and whose life it was part of. */
export interface TypedRow {
  kind_id: number;
  type?: string | null;
  marked_lives?: ReadonlyArray<{ acts?: readonly string[] | null }> | null;
  person_known_worldwide?: boolean;
}

/** What a kind's list is narrowed to: one type, or every type with null, and the places of people known worldwide alone. */
export interface Narrowing {
  type: string | null;
  worldwide: boolean;
}

/**
 * How a list opens (#3487): of every type, and of people known worldwide alone where it
 * offers that. They are enough to fill a rich city, and a visitor from abroad knows few of
 * its other names. A town with nobody known worldwide, and every other kind, offers no
 * such switch and opens whole.
 */
export const AS_OPENED: Narrowing = { type: null, worldwide: true };

/**
 * The types a place is found under in its kind: the one its membership holds, or
 * in Famous people's places one for each act of the lives it marks. The house in
 * Sofia where Elin Pelin lived, worked and died is a residence, a workplace and
 * a place of death.
 */
export function typesOf(row: TypedRow): readonly string[] {
  if (row.kind_id === FAMOUS_PEOPLES_PLACES_KIND_ID && row.marked_lives?.length) return typesOfActs(row.marked_lives);
  return row.type ? [row.type] : [];
}

/** The words of every type the place is found under in the kind (`typesOf`): "Residence", "Place of death". */
export const typeWordsOf = (row: TypedRow): string[] => typesOf(row).map(type => typeWordFor(row.kind_id, type));

/** The types present, the most common first, ties by name; empty when fewer than two. */
export function typeChoices(rows: ReadonlyArray<TypedRow>): TypeChoice[] {
  const counts = new Map<string, number>();
  for (const type of rows.flatMap(typesOf)) counts.set(type, (counts.get(type) ?? 0) + 1);
  const choices = [...counts].map(([type, count]) => ({ type, count }))
    .sort((a, b) => b.count - a.count || a.type.localeCompare(b.type));
  return choices.length > 1 ? choices : [];
}

/** The chosen type while the choices still offer it, else none: a choice with no chip left to take it back narrows nothing. */
export function offeredType(choices: ReadonlyArray<TypeChoice>, type: string | null): string | null {
  return choices.some(choice => choice.type === type) ? type : null;
}

/**
 * Whether the row is of a person known worldwide (ADR-0277 decision 2), as its
 * kind shows it: Casa Azul is, among Famous people's places, and nothing of the
 * sort among art museums.
 */
export const ofKnownWorldwide = (row: Pick<TypedRow, 'kind_id' | 'person_known_worldwide'>): boolean =>
  row.kind_id === FAMOUS_PEOPLES_PLACES_KIND_ID && row.person_known_worldwide === true;

/** How many rows are of people known worldwide, or null where that is none of them or all: a switch that changes nothing is no choice. */
export function worldwideCount(rows: ReadonlyArray<TypedRow>): number | null {
  const count = rows.filter(ofKnownWorldwide).length;
  return count > 0 && count < rows.length ? count : null;
}

/** Whether a list so narrowed keeps the row. */
export const keeps = ({ type, worldwide }: Narrowing, row: TypedRow): boolean =>
  (!worldwide || ofKnownWorldwide(row)) && (type === null || typesOf(row).includes(type));

/** The rows a list so narrowed keeps, the same array where it is not narrowed. */
export function narrowed<T extends TypedRow>(rows: T[], by: Narrowing): T[] {
  return by.type === null && !by.worldwide ? rows : rows.filter(row => keeps(by, row));
}

/** What a list offers to narrow by, as it is narrowed now. */
export interface NarrowingOffer {
  /** The types, each with how many places it keeps of those the switch leaves. */
  types: TypeChoice[];
  /** How many places the switch leaves, for the "All" chip. */
  size: number;
  /** How many places are of people known worldwide; null where the switch would change nothing. */
  worldwide: number | null;
  /** How many places the list holds, narrowed by nothing. */
  total: number;
  /** What was chosen, as far as it is still offered: a choice with nothing left to take it back narrows nothing. */
  active: Narrowing;
}

/** What `rows` offer to narrow by, given what the reader chose. */
export function narrowingOffer(rows: TypedRow[], chosen: Narrowing): NarrowingOffer {
  const worldwide = worldwideCount(rows);
  const bySwitch: Narrowing = { type: null, worldwide: chosen.worldwide && worldwide !== null };
  const left = narrowed(rows, bySwitch);
  const types = typeChoices(left);
  return { types, size: left.length, worldwide, total: rows.length, active: { ...bySwitch, type: offeredType(types, chosen.type) } };
}
