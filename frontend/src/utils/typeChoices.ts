/**
 * The types a kind's list can be narrowed to (#589), read off the rows it holds:
 * a World Heritage list in Italy offers Cultural, Natural and Mixed, a Places of
 * worship list Cathedral, Church, Mosque…, each with how many of the list's rows
 * it keeps. A kind with no types, or a list whose rows are all of one type, offers
 * none — a filter that cannot narrow anything is no choice.
 *
 * A place of Famous people's places answers to every type its acts make it
 * (`typesOf`, ADR-0281), so the chips there may count more than the rows.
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
}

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

/** The rows of one type, or every row when no type is chosen. */
export function narrowToType<T extends TypedRow>(rows: T[], type: string | null): T[] {
  return type === null ? rows : rows.filter(row => typesOf(row).includes(type));
}
