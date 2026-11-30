/**
 * Where a kind's section sits in a region's list (ADR-0217 decision 7, #2649):
 * a folded row at the very end of the kind's group, "No longer there · 1",
 * which opens the places under it — never mixed into the group's rows, and
 * counted by none of them.
 *
 * Pure: the section's state is `useNoLonger`'s, the rows are `flattenGroups`'.
 */

import type { NoLongerExperience } from '../../api/experiences';
import { noLongerSectionWords } from '../shared/noLongerWords';
import type { KindGroup } from './kindRows';

/** One kind's section, as the list draws it at the end of the kind's group. */
export interface NoLongerSection {
  kindId: number;
  /** "No longer listed" for a list kept outside the catalogue, "No longer there" otherwise. */
  heading: string;
  /** What the section holds, and that opening it shows them on the map. */
  info: string;
  count: number;
  open: boolean;
  /** Its places, by name; drawn while open. */
  places: NoLongerExperience[];
}

/** Each kind's section, by the kind's name. */
export function noLongerSections(
  rows: readonly NoLongerExperience[], open: ReadonlySet<number>,
): Map<string, NoLongerSection> {
  const sections = new Map<string, NoLongerSection>();
  for (const row of rows) {
    const section = sections.get(row.kind_name);
    if (section) {
      section.places.push(row);
      section.count += 1;
      continue;
    }
    const words = noLongerSectionWords(row.no_longer.kept_outside, row.kind_id);
    sections.set(row.kind_name, {
      kindId: row.kind_id, ...words, count: 1, open: open.has(row.kind_id), places: [row],
    });
  }
  return sections;
}

/**
 * The groups with one added for each kind only a section holds — a Dublin
 * whose Monuments today list nothing but Nelson's Pillar was there — so the
 * section has a group to end. A kind the map's view has filtered away stays
 * away, as its rows do.
 */
export function withNoLongerGroups(
  groups: KindGroup[], rows: readonly NoLongerExperience[], inRegion: ReadonlySet<string>,
): KindGroup[] {
  const names = new Set(groups.map(group => group.kindName));
  const added: KindGroup[] = [];
  for (const row of rows) {
    if (names.has(row.kind_name) || inRegion.has(row.kind_name)) continue;
    names.add(row.kind_name);
    added.push({ kindName: row.kind_name, kindPriority: row.kind_priority, experiences: [] });
  }
  if (added.length === 0) return groups;
  return [...groups, ...added].sort((a, b) => a.kindPriority - b.kindPriority);
}
