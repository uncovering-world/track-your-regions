/**
 * What Places of worship reads a place's uses as (#3133, `UsesKind`): each
 * dated class's type by the kind's own rule (`typeOf` over `TYPE_ROOTS` and
 * `TYPE_OVERRIDES`), Hagia Sophia's *mosque* a mosque, and which classes are
 * of worship at all, typed or not, its parts among them. A use of any other
 * class, a museum or a warehouse, is a span not in worship where no use of
 * worship overlaps it (`places/uses.ts`), a condition of the place (#3254).
 *
 * Asks only the classes the items' dated uses name, never a whole tree.
 */

import { fetchRootsOfClasses } from '../publicArt/streetArtQueries.js';
import { WORSHIP_CLASSES, WORSHIP_ROOT } from '../publicArt/classes.js';
import type { UseTypes } from '../places/uses.js';
import type { SparqlFn } from '../wikidataQueries.js';
import { TYPE_ROOTS, WORSHIP_PART_CLASSES, type WorshipType } from './classes.js';
import { SACRED_MOUNTAIN_ROOT, SACRED_PLACE_ROOT } from './holyPlaces.js';
import { typeOf } from './worshipTest.js';

/** Each use class's type and the classes of worship, read as the kind's run reads its places' types. */
export async function worshipUses(sparql: SparqlFn, classes: readonly string[]): Promise<UseTypes> {
  const typeRoots = TYPE_ROOTS.flatMap(({ roots, without }) => [...roots, ...(without ?? [])]);
  const under = await fetchRootsOfClasses(sparql, [...classes], [WORSHIP_ROOT, SACRED_PLACE_ROOT, SACRED_MOUNTAIN_ROOT, ...typeRoots]);
  // Each type's tree as far as these classes reach it, with its roots and the classes it matches directly, as the run's trees hold them.
  const reaches = (cls: string, roots: readonly string[] = []) => roots.some((root) => under.get(cls)?.includes(root));
  const trees = new Map<WorshipType, ReadonlySet<string>>(TYPE_ROOTS.map(({ type, roots, direct, without }) => [type, new Set([
    ...classes.filter((cls) => reaches(cls, roots) && !reaches(cls, without)), ...roots, ...(direct ?? []),
  ])]));
  const types = new Map<string, string>();
  const worship = new Set<string>();
  for (const cls of classes) {
    const type = typeOf([cls], { types: trees });
    if (type) types.set(cls, type);
    if (type || under.has(cls) || WORSHIP_CLASSES[cls] || WORSHIP_PART_CLASSES[cls]) worship.add(cls);
  }
  return { types, worship };
}
