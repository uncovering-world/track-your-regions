/**
 * A place in the group of every kind it is offered in (ADR-0084, #1245).
 *
 * A place belongs to no kind, so the region's list shows it under each of its
 * kinds as an equal: the Capitoline Museums under Art Museums and under
 * Archaeology, each row in that kind's colour and with that kind's type
 * (`shownInKind`), and each group's count is the rows it holds, which is what the
 * kind's count says.
 *
 * One of a place's rows is its **home**: the row its card opens in, the one the
 * list scrolls to and keeps a reference to. It is the row of the kind the reader
 * opened the card from, and otherwise the place's first kind in display order.
 * Its other rows are **echoes**: they stay folded, and a click on one moves the
 * card there. A place in one kind, every place until a merge (#1247), has a home
 * row and no echo, so the list reads exactly as it did.
 *
 * **A place of two people is the same case one level down** (#3462). Famous
 * people's places are listed by the person (`utils/personRows.ts`), so such a
 * place is a row under each of its people: one is home, the person's it was
 * opened under or otherwise the first it names, and the others are echoes. The
 * group's `experiences` hold the place once, so its count is of places.
 *
 * **Rows keep their identity.** `ExperienceListItem` is memoised on its row, and
 * the groups are rebuilt on every pan, so a row is the place's own object where
 * the kind is its own kind, and otherwise one object per place and kind, kept
 * for as long as the place's own object lives. Which rows are echoes is a set
 * apart from the groups, so opening a card rebuilds no row.
 */

import type { Experience } from '../../api/experiences';
import { peopleOfKind, type ListedPlace, type PlacesByPerson } from '../../utils/personRows';
import { byFame, inNameOrder, shownInKind } from '../../utils/placeKinds';

export interface KindGroup {
  kindName: string;
  kindPriority: number;
  /** The kind's places, each once: what its count says. */
  experiences: Experience[];
  /** The same places as the list draws them where the kind is listed by the person (`withPeople`). */
  byPerson?: PlacesByPerson;
}

/** The groups with Famous people's places by the person, once each group is narrowed: a person with no place left has no head. */
export function withPeople(groups: KindGroup[]): KindGroup[] {
  return groups.map((group) => {
    const byPerson = peopleOfKind(group.experiences);
    return byPerson ? { ...group, byPerson } : group;
  });
}

/** The rows a group draws its places in: one a place, or by the person one under each of its people. */
export function rowsOf({ experiences, byPerson }: Pick<KindGroup, 'experiences' | 'byPerson'>): ListedPlace[] {
  return byPerson ? [...byPerson.people.flatMap(person => person.places), ...byPerson.unnamed] : experiences;
}

/**
 * The kinds a row is listed under: its offered kinds — never empty on a listed
 * row, since the list holds a place only where a membership offers it (#1275)
 * — or its own where it carries no field at all, a row cached from an answer
 * older than the field.
 */
function kindsOf(exp: Experience): Array<{ kind_id: number; kind_name: string; kind_priority: number }> {
  return exp.kinds ?? [{ kind_id: exp.kind_id, kind_name: exp.kind_name, kind_priority: exp.kind_priority }];
}

/** Each place's rows in its other kinds, kept for as long as the place's own object lives. */
const shownRows = new WeakMap<Experience, Map<number, Experience>>();

/** The place as one of its kinds shows it, the same object every time it is asked. */
function rowIn(exp: Experience, kindId: number): Experience {
  const kind = exp.kinds?.find(entry => entry.kind_id === kindId);
  const isOwn = kind !== undefined && kind.kind_id === exp.kind_id && kind.kind_name === exp.kind_name
    && kind.kind_priority === exp.kind_priority && kind.type === exp.type;
  if (kind === undefined || isOwn) return exp;
  let rows = shownRows.get(exp);
  if (!rows) {
    rows = new Map();
    shownRows.set(exp, rows);
  }
  let row = rows.get(kindId);
  if (!row) {
    row = shownInKind(exp, kindId) ?? exp;
    rows.set(kindId, row);
  }
  return row;
}

/**
 * The kind a place's card opens in: the one the reader opened it from where the
 * place is offered in it, otherwise its first kind.
 */
export function homeKindOf(exp: Experience, openedKindId: number | null): number {
  const kinds = kindsOf(exp);
  if (openedKindId !== null && kinds.some(kind => kind.kind_id === openedKindId)) return openedKindId;
  return kinds[0].kind_id;
}

/** The person a place's card opens under: the one the reader opened it under where the place still names them, otherwise the first it names. */
function homePersonOf(row: ListedPlace, openedPerson: string | null): string | undefined {
  const people = row.marked_lives ?? [];
  return (people.find(({ qid }) => qid === openedPerson) ?? people[0])?.qid;
}

/**
 * The groups, in the kinds' display order, with every place under each of its
 * kinds, the best known first within each (`byFame`) and otherwise by the name
 * the kind calls it (`inNameOrder`).
 */
export function groupByEveryKind(listed: Experience[]): KindGroup[] {
  const byName = new Map<string, KindGroup>();
  for (const exp of listed) {
    for (const kind of kindsOf(exp)) {
      const row = rowIn(exp, kind.kind_id);
      const name = row.kind_name || 'Experiences';
      if (!byName.has(name)) {
        byName.set(name, { kindName: name, kindPriority: row.kind_priority ?? 100, experiences: [] });
      }
      byName.get(name)!.experiences.push(row);
    }
  }
  for (const group of byName.values()) group.experiences = inNameOrder(group.experiences).sort(byFame);
  return [...byName.values()].sort((a, b) => a.kindPriority - b.kindPriority);
}

/**
 * The selected place's card when it opens above the groups (#1262): a place in
 * several kinds whose card was not opened from one of its rows — a click on its
 * pin, or an address naming it. No kind of it is the primary one, so its card
 * stands over all of them, and each group's row of it says it is selected. A
 * click on one of those rows moves the card into that kind (`openFrom`). Null
 * for a place in one kind, whose card opens in its row as it always has, and
 * for a card opened from a row.
 */
export function cardAboveGroups(
  listed: Experience[],
  selectedExperienceId: number | null,
  openedKindId: number | null,
): Experience | null {
  if (selectedExperienceId === null || openedKindId !== null) return null;
  const place = listed.find(exp => exp.id === selectedExperienceId);
  return place && (place.kinds?.length ?? 0) >= 2 ? place : null;
}

/**
 * The rows that are echoes rather than homes. `openedKindId` is the kind the
 * selected place was opened from and `openedPerson` the person it was opened
 * under, and they move only that place's home; with its card above the groups
 * (`cardAbove`), every row of it is an echo.
 */
export function echoRows(
  groups: KindGroup[],
  selectedExperienceId: number | null,
  openedKindId: number | null,
  cardAbove = false,
  openedPerson: string | null = null,
): Set<Experience> {
  const echoes = new Set<Experience>();
  for (const row of groups.flatMap(rowsOf)) {
    const opened = row.id === selectedExperienceId ? { kindId: openedKindId, person: openedPerson, above: cardAbove } : NOT_OPENED;
    if (isEcho(row, opened)) echoes.add(row);
  }
  return echoes;
}

/** Where a place's card was opened, and whether it stands above the groups. */
interface Opened {
  kindId: number | null;
  person: string | null;
  above: boolean;
}

/** Every place but the selected one. */
const NOT_OPENED: Opened = { kindId: null, person: null, above: false };

/** Whether one row of a place is an echo rather than its home; see `echoRows`. */
function isEcho(row: ListedPlace, opened: Opened): boolean {
  if ((row.kinds?.length ?? 0) >= 2 && (opened.above || row.kind_id !== homeKindOf(row, opened.kindId))) return true;
  return row.under_person !== undefined && row.under_person !== homePersonOf(row, opened.person);
}

/** The groups with each one's home rows alone: where the list opens a place's card by itself, and whose fold it undoes for it. */
export function homeGroupsOf(groups: KindGroup[], echoes: ReadonlySet<Experience>): KindGroup[] {
  return groups.map(({ byPerson, ...group }) => ({
    ...group, experiences: rowsOf({ ...group, byPerson }).filter(row => !echoes.has(row)),
  }));
}

/** How many rows each kind holds, by its name: a place counts once in each of its kinds. */
export function rowsByKindName(experiences: Experience[]): Map<string, number> {
  const totals = new Map<string, number>();
  for (const exp of experiences) {
    for (const kind of kindsOf(exp)) {
      const name = kind.kind_name || 'Experiences';
      totals.set(name, (totals.get(name) ?? 0) + 1);
    }
  }
  return totals;
}
