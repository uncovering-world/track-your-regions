/**
 * Which of the markers read become places (ADR-0277): one per person within
 * 150 m, and none of a marker nothing is known about.
 *
 * - **A marker enters for each person its inscription reads "life" of**, and a
 *   marker of several people is one place with several subjects.
 * - **A marker with no words enters for each person a photo beside it says
 *   lived, worked, was born or died there** (ADR-0294, `photoLives.ts`). One whose
 *   photos say nothing is left.
 * - **A held marker one of whose people is unread stands as it is.** Nothing
 *   is known of it this run, so the run neither writes nor removes it; a new
 *   one waits for the next run.
 * - **One marker per person within 150 m.** A town often marks one stay with a
 *   plaque on the house and a stone before it. The one the source already
 *   offers stays, so a place keeps its visits from one run to the next; then
 *   one a curator refused, so a refusal is not answered with its neighbour;
 *   then one with a picture, the surer reading, the lower object id. A held
 *   marker that stands unread keeps its neighbours out too.
 * - **None beside the person's house** (ADR-0293 decision 6): where Famous
 *   people's houses offers it, the marker is that place, and `houses.ts` has
 *   joined them. A house a curator refused keeps new markers out, and one
 *   already offered stays.
 */

import { distanceMeters } from '@tyr/shared/moves';
import type { LifeAct } from '@tyr/shared/commemorates';
import type { ListedPerson } from '../../famousPeople/people.js';
import { pairKey } from './pairs.js';
import type { LifeMarker } from './candidates.js';
import type { PhotoWord } from './photoLives.js';
import { pictureOf } from './picture.js';
import { admits, type PairReading } from './reading.js';

/** Within this of one another, one person's markers are one place. */
export const ONE_PLACE_METERS = 150;

/** How the source holds a marker: offered now, or refused by a curator. */
export type Held = 'admitted' | 'refused-by-curator';

/** A person whose life a marker marks, and how sure the reading was. */
export interface MarkedLife {
  person: ListedPerson;
  confidence: number;
  /** What they did there, as the photo of a marker with no words is filed; absent where its own words are read. */
  filedAs?: LifeAct[];
}

/** A marker that becomes a place. */
export interface ChosenMarker {
  marker: LifeMarker;
  lives: MarkedLife[];
  imageUrl: string | null;
  /** The photo that says whose life it marks, by its title on Commons; absent where the marker's own words do. */
  photo?: string;
}

/** What is read of the photos beside each marker with no words, by its ref: null where they say nothing. One that could not be read is missing. */
export type PhotoWords = ReadonlyMap<string, PhotoWord | null>;

/** Why the rule leaves a marker out: nothing says a life was lived there, or another place of the same person is beside it. */
export type LeftFor = { why: 'no-words' | 'no-life' } | { why: 'beside'; place: Placed };

export interface Choice {
  chosen: ChosenMarker[];
  /** The markers read and left out, by ref, each with why. */
  left: ReadonlyMap<string, LeftFor>;
  /** Held markers that could not be read: they stand. */
  standing: LifeMarker[];
  /** New markers whose words could not be read: they wait for the next run. */
  waiting: number;
  /** New markers with no words whose photos were not read: they are left out. */
  photosWaiting: number;
  /** Markers with no words of which no photo says anything. */
  silent: number;
}

/** What a chosen marker, or one that stands, keeps its neighbours out by: where it is, and the record it is known by. */
export interface Placed {
  lon: number;
  lat: number;
  ref: string;
  /** The place it is, of a house of the kind. */
  placeId?: number;
}

/** A house of the kind, as it keeps markers out. */
export interface PlacedHouse extends Omit<Placed, 'ref'> {
  placeId: number;
  externalId: string;
  people: readonly string[];
  /** Offered now; false for one a curator refused. */
  admitted: boolean;
}

/** What is known besides the markers' own words. */
export interface Beside {
  photos?: PhotoWords;
  houses?: readonly PlacedHouse[];
  /** By a marker's ref, the places a curator said it is not: such a house keeps it out of nothing. */
  apart?: ReadonlyMap<string, readonly number[]>;
}

const TYPE_ORDER = ['node', 'way', 'relation'];

/** The order of two object ids: nodes, ways, relations, each by number. */
export function compareRefs(a: string, b: string): number {
  const [[typeA, idA], [typeB, idB]] = [a.split('/'), b.split('/')];
  return TYPE_ORDER.indexOf(typeA) - TYPE_ORDER.indexOf(typeB) || Number(idA) - Number(idB);
}

const surest = (chosen: ChosenMarker): number => Math.max(...chosen.lives.map(life => life.confidence));

/** Which of two markers is kept first. */
function byPreference(held: ReadonlyMap<string, Held>): (a: ChosenMarker, b: ChosenMarker) => number {
  const rank = ({ marker }: ChosenMarker) => {
    const how = held.get(marker.ref);
    if (how === 'admitted') return 0;
    return how === 'refused-by-curator' ? 1 : 2;
  };
  return (a, b) => rank(a) - rank(b)
    || Number(a.photo !== undefined) - Number(b.photo !== undefined)
    || Number(b.imageUrl !== null) - Number(a.imageUrl !== null)
    || surest(b) - surest(a)
    || compareRefs(a.marker.ref, b.marker.ref);
}

/** Where each person already has a place, for asking whether another marker of theirs is the same one. */
class PlacesByPerson {
  private readonly places = new Map<string, Placed[]>();

  add(person: string, at: Placed): void {
    this.places.set(person, [...(this.places.get(person) ?? []), at]);
  }

  near(person: string, at: Placed, apartFrom: readonly number[]): Placed | undefined {
    return (this.places.get(person) ?? [])
      .find(place => !(place.placeId !== undefined && apartFrom.includes(place.placeId)) && distanceMeters(place.lon, place.lat, at.lon, at.lat) <= ONE_PLACE_METERS);
  }
}

/** One marker's people by what was read of them, or null where any of them is unread. */
function livesOf(marker: LifeMarker, inscription: string, readings: ReadonlyMap<string, PairReading>): MarkedLife[] | null {
  const lives: MarkedLife[] = [];
  for (const person of marker.people) {
    const reading = readings.get(pairKey(person.wikidata, inscription));
    if (!reading) return null;
    if (admits(reading)) lives.push({ person, confidence: reading.confidence });
  }
  return lives;
}

/** A marker with no words as the photo beside it speaks for it; the picture the map names comes first. */
const bySpeakingPhoto = (marker: LifeMarker, { lives, file, imageUrl }: PhotoWord): ChosenMarker => ({
  marker,
  // The photo names them in full and is filed by the act, so there is nothing to be unsure of.
  lives: lives.map(({ person, acts }) => ({ person, confidence: 1, filedAs: acts })),
  imageUrl: pictureOf(marker) ?? imageUrl,
  photo: file,
});

/** Files one marker with no words by what its photos say. */
function sortByPhoto(sorted: Sorted, marker: LifeMarker, word: PhotoWord | null | undefined, held: ReadonlyMap<string, Held>): void {
  if (word) sorted.candidates.push(bySpeakingPhoto(marker, word));
  else if (word === null) {
    sorted.silent += 1;
    sorted.left.set(marker.ref, { why: 'no-words' });
  }
  else if (held.has(marker.ref)) sorted.standing.push(marker);
  else sorted.photosWaiting += 1;
}

/** The markers by what is known of each, before any is weighed against its neighbours. */
type Sorted = Omit<Choice, 'chosen' | 'left'> & { candidates: ChosenMarker[]; left: Map<string, LeftFor> };

function sortByReading(
  markers: readonly LifeMarker[], readings: ReadonlyMap<string, PairReading>, held: ReadonlyMap<string, Held>, photos: PhotoWords,
): Sorted {
  const sorted: Sorted = { candidates: [], left: new Map(), standing: [], waiting: 0, photosWaiting: 0, silent: 0 };
  for (const marker of markers) {
    if (marker.inscription === null) {
      sortByPhoto(sorted, marker, photos.get(marker.ref), held);
      continue;
    }
    const lives = livesOf(marker, marker.inscription, readings);
    if (lives === null && held.has(marker.ref)) sorted.standing.push(marker);
    else if (lives === null) sorted.waiting += 1;
    else if (lives.length > 0) sorted.candidates.push({ marker, lives, imageUrl: pictureOf(marker) });
    else sorted.left.set(marker.ref, { why: 'no-life' });
  }
  return sorted;
}

/**
 * The markers that become places, given what was read (`readings`, by
 * `pairKey`), how the source holds each marker it knows (`held`, by ref) and
 * what the photos beside those with no words say, and the houses of the kind.
 */
export function chooseMarkers(
  markers: readonly LifeMarker[], readings: ReadonlyMap<string, PairReading>, held: ReadonlyMap<string, Held>,
  { photos = new Map(), houses = [], apart = new Map() }: Beside = {},
): Choice {
  const { candidates, ...known } = sortByReading(markers, readings, held, photos);
  const placed = new PlacesByPerson();
  const refused = new PlacesByPerson();
  for (const house of houses) {
    for (const person of house.people) (house.admitted ? placed : refused).add(person, { ...house, ref: house.externalId });
  }
  for (const marker of known.standing) {
    for (const person of marker.people) placed.add(person.wikidata, marker);
  }
  const chosen: ChosenMarker[] = [];
  for (const candidate of candidates.sort(byPreference(held))) {
    const { marker, lives } = candidate;
    // Kept where it is the first of any one of its people here: the others' names stay on it.
    const offered = held.get(marker.ref) === 'admitted';
    const apartFrom = apart.get(marker.ref) ?? [];
    const beside = lives.map(({ person }) => placed.near(person.wikidata, marker, apartFrom)
      ?? (offered ? undefined : refused.near(person.wikidata, marker, apartFrom)));
    const [first] = beside;
    if (first && beside.every(place => place !== undefined)) {
      known.left.set(marker.ref, { why: 'beside', place: first });
      continue;
    }
    for (const { person } of lives) placed.add(person.wikidata, marker);
    chosen.push(candidate);
  }
  return { ...known, chosen };
}
