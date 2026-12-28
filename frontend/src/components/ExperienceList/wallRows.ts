/**
 * A region's places as the rows of its list (ADR-0314): the ones with a photograph as a wall,
 * the best known first, then the ones without as plain rows, then what is folded away.
 *
 * Pure: which places these are is `useShownPlaces`', and a virtualiser draws the rows.
 */

import { FAMOUS_PEOPLES_PLACES_KIND_ID } from '@tyr/shared/placeTypes';
import type { Experience, ExperienceLocation } from '../../api/experiences';
import { groupByPerson, showsMapAddress, type ListedPlace, type PersonGroup } from '../../utils/personRows';
import { byFame, inNameOrder, shownInKind } from '../../utils/placeKinds';
import { cardImageUrl } from '../../utils/imagePreload';

/** Places kept out of the list until asked for: a crowded city's lesser-known, what no longer stands, what a curator refused. */
export interface Fold {
  key: string;
  label: string;
  /** What they are, in a sentence. */
  note?: string;
  /** What the list says above it, where it has nothing else to show. */
  lead?: string | null;
  open: boolean;
  onToggle: () => void;
  /** Undefined while they load. */
  places: ListedPlace[] | undefined;
  failed?: boolean;
}

export type ListRow =
  /** Photographs of one height, side by side. */
  | { kind: 'tiles'; key: string; places: ListedPlace[]; height: number }
  | { kind: 'place'; key: string; place: ListedPlace }
  | { kind: 'heading'; key: string; text: string }
  | { kind: 'person'; key: string; person: PersonGroup }
  /** The map's credit, once over the rows that show the addresses it gave (ADR-0312, ADR-0059). */
  | { kind: 'map-credit'; key: string }
  | { kind: 'fold'; key: string; fold: Fold }
  /** Over the parts of an unfolded whole, how many of them are here. */
  | { kind: 'parts'; key: string; whole: ListedPlace; here: number }
  | { kind: 'part'; key: string; whole: ListedPlace; part: ExperienceLocation }
  | { kind: 'more-parts'; key: string; whole: ListedPlace; here: number; all: boolean };

/** The wholes whose parts the list shows (#3268), and what they are. */
export interface UnfoldedWholes {
  partsOf: (place: ListedPlace) => readonly ExperienceLocation[];
  open: ReadonlySet<number>;
  /** Those of them all of whose parts are asked for, not the first `PARTS_INITIAL`. */
  all: ReadonlySet<number>;
}

/** The parts of a whole the list shows before being asked for all: the Frontiers of the Roman Empire has hundreds. */
export const PARTS_INITIAL = 10;

/** Whether each place has a photograph to show, kept with its object: reading the address of every place of Europe takes longer than ordering them. */
const photographed = new WeakMap<Experience, boolean>();

function hasPhoto(place: Experience): boolean {
  const known = photographed.get(place);
  if (known !== undefined) return known;
  const has = place.has_picture ?? cardImageUrl(place.image_url) !== '';
  photographed.set(place, has);
  return has;
}

/** Each place's row in its kinds, kept for as long as the place's own object lives: a row is memoised on it. */
const kindRows = new WeakMap<Experience, Map<number, Experience>>();

/** A place as a kind shows it: the same object every time it is asked, and the place itself where that says no more. */
function rowIn(place: Experience, kindId: number): Experience {
  const kind = place.kinds?.find(entry => entry.kind_id === kindId);
  const isOwn = kind?.kind_id === place.kind_id && kind.kind_name === place.kind_name
    && kind.kind_priority === place.kind_priority && kind.type === place.type;
  if (!kind || isOwn) return place;
  const rows = kindRows.get(place) ?? new Map<number, Experience>();
  kindRows.set(place, rows);
  const row = rows.get(kindId) ?? shownInKind(place, kindId) ?? place;
  rows.set(kindId, row);
  return row;
}

/** Every kind a place is offered in, as that kind shows it. */
const inEachKind = (place: Experience): Experience[] =>
  (place.kinds?.length ?? 0) > 1 ? place.kinds.map(kind => rowIn(place, kind.kind_id)) : [place];

/**
 * How a kind that declares no crowding rule opens: on what stands here whole, before a site spread over
 * many places, the fewer the sooner, and on the museum that holds the most known works. By name after that.
 */
const withoutFame = (a: Experience, b: Experience): number =>
  Number(a.has_parts ?? false) - Number(b.has_parts ?? false)
  || (b.treasure_count ?? 0) - (a.treasure_count ?? 0)
  || (a.location_count ?? 1) - (b.location_count ?? 1);

const inKindOrder = (rows: Experience[]): Experience[] => inNameOrder(rows).sort(withoutFame).sort(byFame);

/**
 * The best known first. In one kind that is by its fame (`byFame`), and by what `withoutFame`
 * says where the kind declares no crowding rule. Fame is measured within a kind, so over several the first of each kind comes
 * first, then the second of each: Vienna opens on its Historic Centre, the Kunsthistorisches Museum,
 * St. Stephen's Cathedral and the Ring, not on its eighteen squares. Famous people's places are
 * most of a city's list and few of its sights, so they follow the rest.
 */
export function bestFirst(places: readonly Experience[], kindId: number | null): Experience[] {
  if (kindId !== null) return inKindOrder(places.map(place => rowIn(place, kindId)));
  const byKind = new Map<number, Experience[]>();
  for (const row of places.flatMap(inEachKind)) {
    const rows = byKind.get(row.kind_id);
    if (rows) rows.push(row);
    else byKind.set(row.kind_id, [row]);
  }
  const standing = new Map<number, { rank: number; priority: number }>();
  for (const rows of byKind.values()) {
    inKindOrder(rows).forEach((row, index) => {
      const at = { rank: row.kind_id === FAMOUS_PEOPLES_PLACES_KIND_ID ? places.length + index : index, priority: row.kind_priority };
      const held = standing.get(row.id);
      if (!held || at.rank < held.rank) standing.set(row.id, at);
    });
  }
  const at = (place: Experience) => standing.get(place.id)!;
  return [...places].sort((a, b) => at(a).rank - at(b).rank || at(a).priority - at(b).priority);
}

/** A list this wide or wider opens on photographs larger than the rest. */
const WIDE_LIST = 480;
/** How high a row of photographs wants to be, and the first of a wide list. */
const ROW_HEIGHT = 150;
const OPENING_HEIGHT = 210;
/** Between two photographs of a row. */
export const PHOTO_GAP = 14;
/** A photograph is shown whole while its shape is between these; a taller or a longer one is trimmed to the nearer. */
const [TALLEST, LONGEST] = [0.66, 2];
/** The shape a photograph takes while nobody has read its own. */
const UNREAD = 4 / 3;

/** The shape a photograph is drawn in, its width over its height. */
export const drawnShape = ({ image_shape }: Pick<Experience, 'image_shape'>): number =>
  Math.min(LONGEST, Math.max(TALLEST, image_shape ?? UNREAD));

/** How high a row of these stands when it fills the width. */
const filledHeight = (row: readonly ListedPlace[], width: number): number =>
  (width - PHOTO_GAP * (row.length - 1)) / row.reduce((sum, place) => sum + drawnShape(place), 0);

/**
 * How many of the places, from the first, stand in a row: as many as bring its height nearest the
 * one wanted. Its photographs are one height, each as wide as its own shape asks (#3700).
 */
function rowLength(places: readonly ListedPlace[], width: number, wanted: number): number {
  for (let count = 1; count < places.length; count++) {
    const height = filledHeight(places.slice(0, count), width);
    const withNext = filledHeight(places.slice(0, count + 1), width);
    if (withNext <= wanted) return height - wanted < wanted - withNext ? count : count + 1;
  }
  return places.length;
}

/** The places as rows of photographs across the width. The last row is no higher than the rest, so it may end short. */
function tileRows(places: readonly ListedPlace[], width: number, group: string, opensLarge: boolean): ListRow[] {
  const rows: ListRow[] = [];
  let from = 0;
  while (from < places.length) {
    const wanted = opensLarge && from === 0 && width >= WIDE_LIST ? OPENING_HEIGHT : ROW_HEIGHT;
    const row = places.slice(from, from + rowLength(places.slice(from, from + 12), width, wanted));
    from += row.length;
    const height = filledHeight(row, width);
    rows.push({ kind: 'tiles', key: `${group}:${row[0].id}:${row.length}`, places: row, height: from < places.length ? height : Math.min(height, wanted) });
  }
  return rows;
}

const placeRow = (group: string) => (place: ListedPlace): ListRow =>
  ({ kind: 'place', key: `${group}:${place.id}:${place.under_person ?? ''}`, place });

/** A set of places: a wall of the photographed, then the others, both in the order given. */
function wall(places: readonly ListedPlace[], width: number, group: string, opensLarge = false): ListRow[] {
  const pictured = places.filter(hasPhoto);
  const plain = places.filter(place => !hasPhoto(place));
  return [
    ...tileRows(pictured, width, group, opensLarge),
    ...(pictured.length > 0 && plain.length > 0 ? [{ kind: 'heading' as const, key: `${group}:plain`, text: 'Without a photo' }] : []),
    ...plain.map(placeRow(group)),
  ];
}

/** Famous people's places by the person: each once, over the places of theirs. */
function byPerson(places: readonly Experience[], foldedPeople: ReadonlySet<string>): ListRow[] {
  const grouped = groupByPerson(places);
  const { people, unnamed } = grouped;
  return [
    ...(showsMapAddress(grouped) ? [{ kind: 'map-credit', key: 'map-credit' } as const] : []),
    ...people.flatMap((person): ListRow[] => [
      { kind: 'person', key: `w:${person.qid}`, person },
      ...(foldedPeople.has(person.qid) ? [] : person.places.map(placeRow(person.qid))),
    ]),
    ...unnamed.map(placeRow('unnamed')),
  ];
}

/** Each row, and after it the parts of the wholes it holds that are unfolded. */
function withParts(rows: ListRow[], { partsOf, open, all }: UnfoldedWholes): ListRow[] {
  if (open.size === 0) return rows;
  return rows.flatMap((row): ListRow[] => [row, ...placesOf(row).filter(place => open.has(place.id)).flatMap((whole): ListRow[] => {
    const parts = partsOf(whole);
    const key = `${row.key}:${whole.id}`;
    const shown = all.has(whole.id) ? parts : parts.slice(0, PARTS_INITIAL);
    return parts.length === 0 ? [] : [
      { kind: 'parts', key: `${key}:parts`, whole, here: parts.length },
      ...shown.map((part): ListRow => ({ kind: 'part', key: `${key}:part:${part.id}`, whole, part })),
      ...(parts.length > PARTS_INITIAL ? [{ kind: 'more-parts' as const, key: `${key}:more`, whole, here: parts.length, all: all.has(whole.id) }] : []),
    ];
  })]);
}

export function listRows({ places, kindId, width, folds, foldedPeople, wholes }: {
  places: readonly Experience[];
  /** The one kind on screen, or null for all of them. */
  kindId: number | null;
  /** The list's width, which its rows of photographs fill. */
  width: number;
  folds: readonly Fold[];
  foldedPeople: ReadonlySet<string>;
  wholes: UnfoldedWholes;
}): ListRow[] {
  const ordered = bestFirst(places, kindId);
  const main = kindId === FAMOUS_PEOPLES_PLACES_KIND_ID ? byPerson(ordered, foldedPeople) : wall(ordered, width, 'main', true);
  return withParts([
    ...main,
    ...folds.flatMap((fold): ListRow[] => [
      { kind: 'fold', key: fold.key, fold }, ...(fold.open ? wall(fold.places ?? [], width, fold.key) : []),
    ]),
  ], wholes);
}

/** The places a row draws: what a reader who has it on screen has seen. */
export function placesOf(row: ListRow | undefined): readonly ListedPlace[] {
  if (row?.kind === 'tiles') return row.places;
  return row?.kind === 'place' ? [row.place] : [];
}

/** A row's height before it is measured: photographs stand over two or three lines of words. */
export function rowHeight(row: ListRow | undefined): number {
  switch (row?.kind) {
    case 'tiles': return row.height + 66;
    case 'person': return 57;
    case 'fold': return 56;
    case 'heading': return 52;
    case 'map-credit': return 28;
    case 'parts': return 32;
    case 'part': case 'more-parts': return 45;
    default: return 64;
  }
}
