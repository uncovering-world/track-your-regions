/**
 * The person whose face stands for a place (#3836): the one its words name first, with their
 * portrait (ADR-0313) and how many others the place names.
 *
 * One rule gives the place its title and its main picture (ADR-0331): a place called by the
 * person, "Wolfgang Amadeus Mozart: died here", is shown by the face, and the photo of its plaque
 * or house stands second; one with a name of its own, Schönbrunn Palace, keeps its photo first.
 */

import { isMadeOfLives } from '@tyr/shared/commemorates';
import type { PersonPortrait } from '../../api/experiences';

export interface PlacePerson {
  name: string;
  portrait: PersonPortrait;
  /** How many more people the place names. */
  others: number;
  /** The portrait is the main picture, since the place is called by the person. */
  leads: boolean;
}

/** Null where the place is of nobody's life, or its first person has no portrait: it is shown by its own photo then. */
export function placePersonOf(
  place: { name: string; people: readonly { qid: string; label: string }[] }, portraits: Readonly<Record<string, PersonPortrait>>,
): PlacePerson | null {
  const [first, ...others] = place.people;
  const portrait = first && portraits[first.qid];
  return portrait ? { name: first.label, portrait, others: others.length, leads: isMadeOfLives(place.name) } : null;
}

/** Whose portrait it is, where the title does not say so by itself: "Maria Theresa, one of 3 people here". Null where it does. */
export function portraitCaption({ name, others, leads }: PlacePerson): string | null {
  if (others > 0) return `${name}, one of ${others + 1} people here`;
  return leads ? null : name;
}
