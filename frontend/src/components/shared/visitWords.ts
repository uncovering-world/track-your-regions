import type { RegionVisitHow, VisitedStatus, WholeProgress } from '@tyr/shared/visits';
import type { Experience } from '../../api/experiences';
import { formatApproximateDate, type ApproximateDay } from '../../utils/dateFormat';

/**
 * What a place's own visit button reads (#2120). It is a place of no parts, so it is visited or not.
 */
export const VISIT_BUTTON_LABEL: Record<VisitedStatus, string> = {
  not_visited: 'I was here',
  visited: 'Been here',
};

/**
 * Whether the traveller named a place of the whole (ADR-0206): "1 of 34", not
 * "Some of 34 places" or a whole they have not been to.
 */
export function placesNamed(progress: WholeProgress | undefined): boolean {
  return (progress?.visited ?? 0) > 0;
}

/**
 * Whether a place's card offers "Visited, not sure which part" (#2120): a
 * whole whose detail read says it shows no pin of its own. On a whole that
 * does, such as the City of Graz, a tick on that pin is the whole's own
 * visit, so its checkbox in the list of places says it, and more precisely.
 * Not while the detail read is on its way. Once the traveller named a place
 * of it, "1 of 34", it is not offered either, unless the whole's own tick
 * stands (`ticked`), which stays to be taken back (#2121).
 */
export function offersWholeTick(
  place: { has_parts: boolean; cast_group?: boolean },
  details: { has_own_pin: boolean } | undefined,
  visit: { ticked: boolean; progress: WholeProgress | undefined },
): boolean {
  // A work cast more than once is ticked at the cast the traveller stood under:
  // there is no "not sure which" of a work every cast of which is the work.
  if (place.cast_group && !visit.ticked) return false;
  return place.has_parts && details?.has_own_pin === false && (visit.ticked || !placesNamed(visit.progress));
}

/** A count as a row, a card or a list header shows it, and the name it is read out by. */
export interface VisitCount {
  /** What the screen shows: "1 of 34", "Some of 34 places", "0 of 34" or "34 places". */
  text: string;
  /** What a screen reader says for it. */
  name: string;
  /** How much of it is visited, 0 to 1, for a bar: nothing where no place is named. */
  share: number;
}

/** "34 places": how many places a place is made of, with no visit in it. */
export function placesCount(total: number): VisitCount {
  const text = `${total.toLocaleString()} places`;
  return { text, name: text, share: 0 };
}

/** What the visit read answers of one place (`useVisitedExperiences`). */
interface VisitsRead {
  progressOf: (placeId: number) => WholeProgress | undefined;
  visitedStatusOf: (placeId: number) => VisitedStatus;
  isWholeTicked: (placeId: number) => boolean;
}

/**
 * How far through a whole the traveller is, over the places its row holds. The
 * visit read answers over today's places; a row of a list as of a past year
 * names the counted ones that joined it later (`later_counted`, #3775), which
 * are in neither number: somebody who saw Casa Milà and the Church of Colònia Güell is
 * at 1 of 3 of Works of Antoni Gaudí as of 1995, and at 2 of 7 today.
 */
export function progressInRow(
  place: Pick<Experience, 'id' | 'leaf_count' | 'later_counted'>, visits: VisitsRead,
): WholeProgress | undefined {
  const progress = visits.progressOf(place.id);
  if (!progress || !place.later_counted) return progress;
  const total = place.leaf_count ?? 0;
  if (progress.visited === null) return { visited: null, total };
  const seenLater = place.later_counted.filter(id => visits.visitedStatusOf(id) === 'visited').length;
  const visited = Math.min(Math.max(progress.visited - seenLater, 0), total);
  // Their own tick on the whole, which names no place, still says they were at some of it.
  return { visited: visited === 0 && visits.isWholeTicked(place.id) ? null : visited, total };
}

/**
 * A whole's count (ADR-0206), one wording for the list's row,
 * the open card's visit chip and its list of places: `leafCount` is the row's
 * `leaf_count`, `progress` the traveller's entry in the visit read, absent for a
 * whole they have not been to. The Struve Geodetic Arc reads "1 of 34" after
 * one station, in Moldova's list as in Finland's, "Some of 34 places" ticked
 * without naming a station (ADR-0338), "0 of 34" before any visit, and "34 places" to a visitor
 * who is not signed in. A whole of one offered leaf, or none, shows no count:
 * "Some of 1 place" says nothing a traveller needs.
 */
export function wholeCountLabel(
  leafCount: number | null, progress: WholeProgress | undefined, signedIn: boolean,
): VisitCount | null {
  const total = progress?.total ?? leafCount;
  if (total == null || total < 2) return null;
  if (!signedIn) return placesCount(total);
  const of = total.toLocaleString();
  const visited = progress ? progress.visited : 0;
  if (visited == null) {
    // "Some of 2 places" reads as neither one nor both.
    return { text: `${total === 2 ? 'At least 1' : 'Some'} of ${of} places`, name: `Visited, not said which of ${of} places`, share: 0 };
  }
  const text = `${visited.toLocaleString()} of ${of}`;
  return { text, name: `${text} places visited`, share: visited / total };
}

/**
 * The count on a place's open card: none for
 * a work cast more than once, seen at any one cast (ADR-0232 decision 4); a
 * whole's over its leaves, from the visit read; and over its points for any
 * other place shown at more than one.
 */
export function cardVisitCount(
  place: { has_parts: boolean; leaf_count: number | null; cast_group: boolean },
  progress: WholeProgress | undefined,
  points: { visited: number; total: number },
): VisitCount | null {
  if (place.cast_group) return null;
  if (place.has_parts) return wholeCountLabel(place.leaf_count, progress, true);
  return wholeCountLabel(points.total, points.visited > 0 ? points : undefined, true);
}

/**
 * How many places a work cast more than once stands in, in the words its card
 * and its row read (ADR-0232 decision 4): "stands in 4 places" for *Maman*,
 * never "4 casts", since a traveller goes to a place and finds the work there.
 * The count is what the catalogue holds, not how many casts exist.
 */
export function standsInWords(places: number): string {
  return places === 1 ? 'stands in 1 place' : `stands in ${places.toLocaleString()} places`;
}

/**
 * The count a work cast more than once shows on its row and its card: how many
 * places it stands in, "4 places", with no visit in it, since each is the
 * work. None for one place.
 */
export function castGroupCount(places: number | null): VisitCount | null {
  return places != null && places > 1 ? placesCount(places) : null;
}

/** Before the work's name on a cast's own card: "One of 5 casts of", or "A cast of" where no other is known. */
export function castOfWords(casts: number): string {
  return casts > 1 ? `One of ${casts.toLocaleString()} casts of` : 'A cast of';
}

/** What a work cast more than once says once the traveller stood under one cast: "You have seen Maman". */
export function seenWorkWords(name: string): string {
  return `You have seen ${name}`;
}

/**
 * The state a card's chip reads: "Visited" or "Not visited", and on a work
 * cast more than once seen at one cast, "You have seen Maman" (`seenWorkWords`).
 */
export function visitedLabel(place: { name: string; cast_group: boolean }, visited: boolean): string {
  if (!visited) return 'Not visited';
  return place.cast_group ? seenWorkWords(place.name) : 'Visited';
}

/**
 * What a region's row and the map's hover box say of the traveller's visit
 * there (ADR-0219 decisions 3 to 5, #2653): "Visited" where it counts, and
 * where they were somewhere in it without saying where on the counting layer,
 * the region by name, "Somewhere in France". Null where they have not been.
 */
export function regionVisitWords(how: RegionVisitHow | null, name: string): string | null {
  if (how === 'counted') return 'Visited';
  if (how === 'somewhere') return `Somewhere in ${name}`;
  return null;
}

/**
 * What a closed region's row says, under "No longer exist" (#2891, ADR-0219
 * decision 6): when it ended, and the traveller's visit kept there. Artsakh
 * ticked: "Visited · existed until 1 Jan 2024"; not ticked: "Existed until 1
 * Jan 2024". The end carries its year, since it is rarely this one.
 */
export function closedRegionWords(until: ApproximateDay, visited: boolean): string {
  const end = formatApproximateDate(until, true);
  return visited ? `Visited · existed until ${end}` : `Existed until ${end}`;
}

/**
 * The count over a list of regions, the level on screen: how many the
 * traveller has been to, and how many of those are not yet placed on the
 * counting layer, said only where there are any (ADR-0219 decision 3's "30
 * countries, 12 of them not yet placed"). Europe after Toscana and France:
 * "Visited 2 of 48 · 1 not yet placed"; Italy after Toscana: "Visited 1 of 20".
 */
export function regionVisitCount(hows: (RegionVisitHow | null)[]): string {
  const visited = hows.filter(how => how !== null).length;
  const notPlaced = hows.filter(how => how === 'somewhere').length;
  const count = `Visited ${visited.toLocaleString()} of ${hows.length.toLocaleString()}`;
  return notPlaced > 0 ? `${count} · ${notPlaced.toLocaleString()} not yet placed` : count;
}

/** How many of the other casts a line names before it counts the rest. */
const CASTS_NAMED = 4;

/** Where the other casts of a museum's work stand: "The others: Calais, Stanford University, and 7 more.". */
export function otherCastsWords(standsAt: readonly string[]): string {
  const named = standsAt.slice(0, CASTS_NAMED);
  const rest = standsAt.length - named.length;
  const word = standsAt.length === 1 ? 'The other' : 'The others';
  const more = rest > 0 ? `, and ${rest} more` : '';
  return `${word}: ${named.join(', ')}${more}.`;
}
