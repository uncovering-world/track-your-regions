/**
 * Shared constants and helpers for the ExperienceList components.
 */

import type { Experience } from '../../api/experiences';
import type { ListedPlace, PersonGroup, PlacesByPerson } from '../../utils/personRows';
import type { SectionExperience } from '../shared/sectionMarks';
import type { NoLongerSection } from './noLongerRows';
import type { TailSection } from './tailRows';

export const OUT_OF_REGION_INITIAL = 3;

/**
 * How many of an object's in-region places an open card mounts before asking.
 *
 * Twenty is more than any card a reader meets in one look and far below the
 * serial sites that made this necessary: the Historic Centre of Saint Petersburg
 * carries 112 places, and mounting them all cost 432 ms and left the card's
 * hover trailing the pointer by several rows. Discover's panel virtualises the
 * same list; here the card's height is measured by the list's own virtualiser,
 * so a cap with a way past it is the shape that fits.
 */
export const IN_REGION_INITIAL = 20;
export const ARTWORKS_INITIAL_LIMIT = 10;

/**
 * Whether a hover names an in-region place the cap is currently hiding.
 *
 * Only a hover from the *map* can: it names a place, the place's row is what
 * draws it, and a row past `IN_REGION_INITIAL` was never mounted — so without
 * this the marker for the fiftieth of the Historic Centre's ninety-three places
 * highlighted nothing, and the list centred the object's row instead of the
 * place. A hover from the list can only have come from a row already on screen.
 */
export function hoverRevealsCappedPlace(
  inRegionIds: readonly number[],
  hoveredLocationId: number | null,
  hoverSource: 'marker' | 'list' | null,
): boolean {
  if (hoverSource !== 'marker' || hoveredLocationId === null) return false;
  return inRegionIds.indexOf(hoveredLocationId) >= IN_REGION_INITIAL;
}

export function resolveLocationColor(isLocationHovered: boolean, isVisited: boolean): string {
  if (isLocationHovered) return 'primary.main';
  if (isVisited) return 'text.secondary';
  return 'text.primary';
}

/**
 * "12 more in this region — show them all", the way back from a filtered list (#553).
 *
 * The count is what the view is hiding, not what it holds: a reader who has
 * panned away from every object sees an empty list, and without a number saying
 * the region still has 47 of them that reads as "this region is empty" — which
 * contradicts the whole-region promise the product makes.
 */
export function outsideViewLabel(count: number): string {
  // Not `plural()`: "more" is invariant, and the helper would render "12 mores".
  // The singular is the only form an eye checks, which is how that got through.
  return `${count} more in this region — show ${count === 1 ? 'it' : 'them all'}`;
}

/**
 * One entry of the windowed list: a kind heading, a person's, or one experience under it.
 *
 * The list reads as groups and renders as a sequence, because a virtualiser counts
 * rows and a group is not a row.
 */
export type FlatRow =
  | { kind: 'header'; group: ExperienceGroupLike }
  | { kind: 'experience'; exp: ListedPlace }
  /** A person of Famous people's places, over the rows of theirs (`utils/personRows.ts`, #3462). */
  | { kind: 'person'; group: ExperienceGroupLike; person: PersonGroup }
  /** The selected place's card, above the groups (`kindRows.ts` `cardAboveGroups`). */
  | { kind: 'card'; exp: Experience }
  /** The folded row that ends a group whose kind leaves places out (`tailRows.ts`, #2201). */
  | { kind: 'tail'; group: ExperienceGroupLike; section: TailSection }
  /** One place of an open tail, under that row and apart from the group's own rows. */
  | { kind: 'tail-place'; exp: Experience }
  /** The folded row that ends a group whose kind holds places no longer there or no longer listed (`noLongerRows.ts`, #2649). */
  | { kind: 'gone'; group: ExperienceGroupLike; section: NoLongerSection; lead: string | null }
  /** One place of an open section, under that row. */
  | { kind: 'gone-place'; exp: SectionExperience };

/**
 * A row's identity, not its position: the virtualiser caches measured heights
 * under it, and an index shifts whenever a group or a tail above it folds.
 */
export function rowKey(row: FlatRow): string {
  switch (row.kind) {
    case 'header': return `h:${row.group.kindName}`;
    case 'tail': return `t:${row.group.kindName}`;
    case 'card': return `c:${row.exp.id}`;
    case 'tail-place': return `p:${row.exp.id}:${row.exp.kind_id}`;
    case 'gone': return `g:${row.group.kindName}:${row.section.key}`;
    case 'gone-place': return `n:${row.exp.id}:${row.exp.kind_id}`;
    case 'person': return `w:${row.person.qid}`;
    default: return `e:${row.exp.id}:${row.exp.kind_id}:${row.exp.under_person ?? ''}`;
  }
}

/**
 * A row's height before it is measured. Measured, not guessed, because in a
 * 467-row list the guess decides where a scroll lands: only the rows a reader
 * has already passed carry a real height, and every other one is this number.
 * At 72 against a real 59 the list carried some 6000 px of height that does not
 * exist, so `scrollToIndex` aimed past its row, and the total shrank as rows
 * arrived and were measured — which moves the content under a reader who is not
 * scrolling, and shows an empty panel when the position ends up beyond the
 * shrunken end.
 *
 * Measured live on Europe: a header is 46 px, a collapsed row 59 px (65 or 85
 * where the title wraps to two or three lines); a tail's folded row is one line
 * of caption. A person's head is summed from its style (`PersonHeader`): 16 px
 * of padding, a name of 20 px, a line of 16 px for who they were, and its
 * border. `measureElement` still corrects each row as it renders, and an
 * expanded row is five to fifteen times taller — no estimate could cover both,
 * which is what the measuring is for.
 */
export function rowEstimate(row: FlatRow | undefined): number {
  if (row?.kind === 'header') return 46;
  if (row?.kind === 'person') return row.person.who === null ? 37 : 53;
  if (row?.kind === 'tail' || row?.kind === 'gone') return 40;
  return 62;
}

/** Only what flattening needs, so the caller's fuller group type still fits. */
export interface ExperienceGroupLike {
  kindName: string;
  experiences: Experience[];
  /** The places by the person, where the kind is listed so (`withPeople` in `kindRows.ts`). */
  byPerson?: PlacesByPerson;
}

/** The groups the list keeps folded once a card is answered, and which card that is. */
export interface GroupExpansion {
  /** The folds to keep, or null where the card's group is open already. */
  folded: Set<string> | null;
  /** The card this answers, so a reader who then folds its group is not overruled. */
  forCard: number;
}

/**
 * Which of the reader's folds the list undoes by itself.
 *
 * **Every group is open unless the reader folded it** (#2777). The list holds
 * what is folded, never what is open, so a region opens on every group and a
 * group that joins the list later — a pan bringing a kind into view, a kind
 * only a section or a tail holds — arrives open, with its kind's pins on the
 * map.
 *
 * One rule remains: **a card the selection names is opened**. A card inside a
 * folded group is not open, whatever the address says, so the holding group's
 * fold is undone and every other fold stands. That is the path a search result
 * takes for a reader already standing in the region (#592): an address change
 * with no region change, which resets nothing.
 *
 * `forCard` is what keeps this from fighting the reader: a card is answered
 * once, so folding its group afterwards stands. Returns null where there is
 * nothing to do — no card, a card already answered, or a card no group holds
 * yet, which is answered once its rows arrive.
 */
export function expansionForSelection<T extends ExperienceGroupLike>(opts: {
  groups: T[];
  /** The card the address names, or null. */
  selectedExperienceId: number | null;
  /** The groups the reader folded. */
  folded: ReadonlySet<string>;
  /** The card the last automatic opening answered. */
  openedForCard: number | null;
}): GroupExpansion | null {
  const { groups, selectedExperienceId, folded, openedForCard } = opts;
  if (selectedExperienceId === null || openedForCard === selectedExperienceId) return null;
  const holding = groups.find(group => group.experiences.some(exp => exp.id === selectedExperienceId));
  if (!holding) return null;
  if (!folded.has(holding.kindName)) return { folded: null, forCard: selectedExperienceId };
  const next = new Set(folded);
  next.delete(holding.kindName);
  return { folded: next, forCard: selectedExperienceId };
}

/** The groups open while the reader folded `folded`: every other one. */
export function openGroups(groups: readonly ExperienceGroupLike[], folded: ReadonlySet<string>): Set<string> {
  return new Set(groups.map(group => group.kindName).filter(name => !folded.has(name)));
}

/**
 * Groups and their open experiences as one sequence, headers included.
 *
 * A collapsed group contributes its header alone. The order is the groups' own: the reader's
 * sequence must not change because the rows are now windowed.
 */
export function flattenGroups(
  groups: ExperienceGroupLike[],
  expandedGroups: Set<string>,
  cardAbove: Experience | null = null,
  /** Each group's tail by its name (`tailSections`): a row after its places, and the tail's places under it while open. */
  tails: ReadonlyMap<string, TailSection> = new Map(),
  /** Each group's sections by its name (`noLongerSections`): the last rows of the group, each one's places under it while open. */
  gone: ReadonlyMap<string, readonly NoLongerSection[]> = new Map(),
  /** The year the list is read as of, which a group with none listed then says it of. */
  year: number | null = null,
  /** Each group's places in the whole region by its name, before the view and the type chips narrow it: what "none listed" is asked of. */
  listedByKind: ReadonlyMap<string, number> = new Map(),
  /** The people whose heads are open, by their item; every one where none is said. */
  openPeople: ReadonlySet<string> | null = null,
): FlatRow[] {
  const rows: FlatRow[] = cardAbove ? [{ kind: 'card', exp: cardAbove }] : [];
  for (const group of groups) {
    rows.push({ kind: 'header', group });
    if (!expandedGroups.has(group.kindName)) continue;
    rows.push(...placeRows(group, openPeople));
    rows.push(...tailRows(group, tails.get(group.kindName)), ...goneRows(group, gone.get(group.kindName), year, listedByKind.get(group.kindName)));
  }
  return rows;
}

/** Whether a person's head folds: only one with several places. */
export const foldsPlaces = (person: PersonGroup): boolean => person.places.length > 1;

/** A group's own places: a row each, or by the person their head and, while it is open, the places of theirs, then the places that name nobody. */
function placeRows(group: ExperienceGroupLike, openPeople: ReadonlySet<string> | null): FlatRow[] {
  const placeRow = (exp: ListedPlace) => ({ kind: 'experience' as const, exp });
  if (!group.byPerson) return group.experiences.map(placeRow);
  const people = group.byPerson.people.flatMap((person): FlatRow[] => {
    const open = !foldsPlaces(person) || !openPeople || openPeople.has(person.qid);
    return [{ kind: 'person', group, person }, ...(open ? person.places.map(placeRow) : [])];
  });
  return [...people, ...group.byPerson.unnamed.map(placeRow)];
}

/** A group's tail row, and its places while open; nothing where the kind leaves none out. */
function tailRows(group: ExperienceGroupLike, section: TailSection | undefined): FlatRow[] {
  if (!section) return [];
  const places = section.open ? section.places ?? [] : [];
  return [{ kind: 'tail', group, section }, ...places.map(exp => ({ kind: 'tail-place' as const, exp }))];
}

/**
 * A group's section rows, and each one's places while open; nothing where the
 * kind holds none. A group with no place listed in the year read says so
 * above its first section: Peru's World Heritage Sites as of 1980, "None was
 * listed here in 1980. Those listed later are below."
 */
function goneRows(
  group: ExperienceGroupLike, sections: readonly NoLongerSection[] | undefined, year: number | null, listed = group.experiences.length,
): FlatRow[] {
  if (!sections) return [];
  return sections.flatMap((section, index): FlatRow[] => {
    const lead = index === 0 ? sectionsLead(year, listed, sections) : null;
    const places = section.open ? section.places : [];
    return [{ kind: 'gone', group, section, lead }, ...places.map(exp => ({ kind: 'gone-place' as const, exp }))];
  });
}

/** What a kind's group says when none of its places was listed in the year read, and some were later. */
const noneListedThen = (year: number): string => `None was listed here in ${year}. Those listed later are below.`;

/**
 * The line above a kind's sections, both lists' (#2653): as of a past year, a
 * kind that listed none of its places then and holds what was listed later
 * says so; otherwise none.
 */
export function sectionsLead(
  year: number | null, listed: number, sections: readonly { section: string }[],
): string | null {
  return year !== null && listed === 0 && sections.some(s => s.section === 'not-yet') ? noneListedThen(year) : null;
}

/**
 * Where each experience sits in the flat list.
 *
 * Every movement of the list needs it — they live in `useListScrollAnchor` —
 * because windowing means the row a map marker points at usually has no element:
 * `itemRefs` holds nothing for it, so the virtualiser has to be asked for an
 * index instead. A movement that must not answer a change of rows reads it
 * through a ref; one that depends on it carries a guard that keeps a group
 * toggled from reaching it — the arrival of a selection is brought in once per
 * selection (#917), and the re-aim after a click only inside that click's
 * flight (#553).
 */
export function rowIndexByExperienceId(rows: FlatRow[], echoes?: ReadonlySet<unknown>): Map<number, number> {
  const m = new Map<number, number>();
  rows.forEach((row, i) => {
    // A place in several kinds is aimed at by its home row, never an echo (#1245),
    // and by its card where that stands above the groups (#1262).
    if (row.kind === 'card' || (row.kind === 'experience' && !echoes?.has(row.exp))) m.set(row.exp.id, i);
  });
  // A tail's place only where the list has no row of it: a place crowded out of
  // one kind and shown in another is aimed at by its shown row (#2201).
  rows.forEach((row, i) => {
    if (row.kind === 'tail-place' && !m.has(row.exp.id)) m.set(row.exp.id, i);
  });
  // And a section's place the same way (#2649): the Rodin Gallery, closed as an
  // art museum, is aimed at by its row in another kind where it has one.
  rows.forEach((row, i) => {
    if (row.kind === 'gone-place' && !m.has(row.exp.id)) m.set(row.exp.id, i);
  });
  return m;
}

/**
 * The experiences among a set of windowed row indices.
 *
 * What makes a New-badge impression honest once the rows are windowed: the server
 * keeps the *first* impression, so reporting a row the reader never scrolled to
 * spends their personal window on it unseen.
 */
export function experienceIdsAtIndices(rows: FlatRow[], indices: number[]): number[] {
  const ids: number[] = [];
  for (const i of indices) {
    const row = rows[i];
    if (row && 'exp' in row) ids.push(row.exp.id);
  }
  return ids;
}

/**
 * The experiences the viewport actually intersects.
 *
 * Not the same set as the mounted rows: the virtualiser mounts `overscan` rows on
 * either side of the viewport deliberately, and those are below the fold. Counting
 * them as seen would be the smaller version of the mistake windowing exists to
 * fix — a reader who opens a region and never scrolls would spend a week's mark on
 * rows they never reached. `virtualizer.range` is that pre-overscan range.
 */
export function experienceIdsInVisibleRange(
  rows: FlatRow[],
  range: { startIndex: number; endIndex: number } | null,
): number[] {
  if (!range) return [];
  const indices: number[] = [];
  for (let i = range.startIndex; i <= range.endIndex; i++) indices.push(i);
  return experienceIdsAtIndices(rows, indices);
}
