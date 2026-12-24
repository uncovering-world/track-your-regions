/**
 * A kind's sections of a region's list (ADR-0217 decision 7, #2649): what no longer stands there
 * and, as of a past year, what was not yet listed. Each is folded, and none of the kind's counts
 * holds it. The section's state is `useNoLonger`'s.
 */

import { noLongerSectionWords } from '../shared/noLongerWords';
import { sectionKey, sectionOf, type SectionExperience, type SectionKind } from '../shared/sectionMarks';
import { inNameOrder } from '../../utils/placeKinds';

/** One of a kind's sections, as a list draws it folded. */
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
