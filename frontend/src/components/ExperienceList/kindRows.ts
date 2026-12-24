/**
 * A place in the group of every kind it is offered in (ADR-0084, #1245).
 *
 * A place belongs to no kind, so the region's list shows it under each of its
 * kinds as an equal: the Capitoline Museums under Art Museums and under
 * Archaeology, each row in that kind's colour and with that kind's type
 * (`shownInKind`), and each group's count is the rows it holds, which is what the
 * kind's count says.
 *
 * A place in one kind, every place until a merge (#1247), has one row.
 *
 * **A place of two people is the same case one level down** (#3462). Famous
 * people's places are listed by the person (`utils/personRows.ts`), so such a
 * place is a row under each of its people. The group's `experiences` hold the
 * place once, so its count is of places.
 *
 * **Rows keep their identity.** `ExperienceListItem` is memoised on its row, and
 * the groups are rebuilt on every pan, so a row is the place's own object where
 * the kind is its own kind, and otherwise one object per place and kind, kept
 * for as long as the place's own object lives.
 */

import type { Experience } from '../../api/experiences';
import { peopleOfKind, type PlacesByPerson } from '../../utils/personRows';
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
