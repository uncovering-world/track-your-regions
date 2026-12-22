/**
 * Where a kind's section sits in a region's list (ADR-0217 decision 7, #2649):
 * a folded row at the very end of the kind's group, "No longer there · 1"
 * (and, as of a past year, "Not yet listed · 11" after it),
 * which opens the places under it — never mixed into the group's rows, and
 * counted by none of them.
 *
 * Pure: the section's state is `useNoLonger`'s, the rows are `flattenGroups`'.
 */

import { noLongerSectionWords } from '../shared/noLongerWords';
import { sectionKey, sectionOf, type SectionExperience, type SectionKind } from '../shared/sectionMarks';
import { inNameOrder } from '../../utils/placeKinds';
import type { KindGroup } from './kindRows';

/** One of a kind's sections, as the list draws it at the end of the kind's group. */
export interface NoLongerSection {
  kindId: number;
  /** The section's key (`sectionKey`): what it is opened and folded by. */
  key: string;
  section: SectionKind;
  /** "No longer listed" for a list kept outside the catalogue, "No longer there" otherwise; "Not yet listed". */
  heading: string;
  /** What the section holds, and that opening it shows them on the map. */
  info: string;
  count: number;
  open: boolean;
  /** Its places, by the name the kind calls them; drawn while open. */
  places: SectionExperience[];
}

/**
 * Each kind's sections, by the kind's name: what no longer stands or is
 * listed, then, as of a past `year`, what was not yet listed. The rows come
 * in that order (`sectionRows`), and so do a kind's sections.
 */
export function noLongerSections(
  rows: readonly SectionExperience[], open: ReadonlySet<string>, year: number | null = null,
): Map<string, NoLongerSection[]> {
  const sections = new Map<string, NoLongerSection[]>();
  for (const row of rows) {
    const which = sectionOf(row.no_longer);
    const key = sectionKey(row.kind_id, which);
    const kind = sections.get(row.kind_name) ?? [];
    sections.set(row.kind_name, kind);
    const section = kind.find(entry => entry.key === key);
    if (section) {
      section.places.push(row);
      section.count += 1;
      continue;
    }
    const words = noLongerSectionWords(row.no_longer.kept_outside, row.kind_id, which, year);
    kind.push({ kindId: row.kind_id, key, section: which, ...words, count: 1, open: open.has(key), places: [row] });
  }
  for (const section of [...sections.values()].flat()) section.places = inNameOrder(section.places);
  return sections;
}

/**
 * The groups with one added for each kind only a section holds — a Dublin
 * whose Monuments today list nothing but Nelson's Pillar was there — so the
 * section has a group to end. The rows have already been filtered to the view:
 * a section in view needs its group even when today's places are off screen.
 */
export function withNoLongerGroups(
  groups: KindGroup[], rows: readonly SectionExperience[],
): KindGroup[] {
  const names = new Set(groups.map(group => group.kindName));
  const added: KindGroup[] = [];
  for (const row of rows) {
    if (names.has(row.kind_name)) continue;
    names.add(row.kind_name);
    added.push({ kindName: row.kind_name, kindPriority: row.kind_priority, experiences: [] });
  }
  if (added.length === 0) return groups;
  return [...groups, ...added].sort((a, b) => a.kindPriority - b.kindPriority);
}
