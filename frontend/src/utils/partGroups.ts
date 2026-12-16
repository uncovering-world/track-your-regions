/**
 * How an object's parts are browsed when there are many of them (#1271).
 *
 * Prehistoric Pile Dwellings around the Alps has 111 parts in six countries;
 * Rock Art of the Mediterranean Basin on the Iberian Peninsula has 758 in one.
 * A flat list of either is a list nobody reads, so the parts are grouped by
 * **the first level of their region path at which they part ways**: the
 * countries for the pile dwellings (Switzerland 56, Italy 19, Germany 18,
 * France 11, Austria 5, Slovenia 2), the autonomous communities for the rock
 * art (Comunidad Valenciana 299, Aragón 165, …), whatever the world view calls
 * its levels. A part placed in no region is a group of its own, listed last;
 * so is a part whose path has not been read, which is not the same thing (#657).
 * Each group says how many parts have a picture of their own.
 */

export interface GroupablePart {
  /**
   * The leaf region the part lies in, with its ancestors: `Europe > Switzerland > Aargau`;
   * null for a part placed in no region, undefined while its path is not read.
   */
  regionPath: string | null | undefined;
  /** The part has a picture of its own (#1270). */
  hasPicture?: boolean;
}

export interface PartGroup<T> {
  /** What the group is called: the region at the level the parts part ways, or the unplaced. */
  label: string;
  parts: T[];
  /** How many of them have a picture of their own. */
  withPicture: number;
}

/** What the group of parts placed in no region is called. */
export const UNPLACED_GROUP = 'Not placed in a region';

/** What the group of parts whose path did not arrive is called: outside the region, and no more is known (#657). */
export const UNREAD_GROUP = 'Outside this region';

/** Placed parts first, then those whose path is not read, then those placed nowhere. */
function lastness(label: string): number {
  if (label === UNPLACED_GROUP) return 2;
  if (label === UNREAD_GROUP) return 1;
  return 0;
}

const levelsOf = (path: string | null | undefined): string[] => (path ?? '').split(' > ').map(s => s.trim()).filter(Boolean);

/** A part's group: its region at `depth`, or the unread or the unplaced. */
function labelOf(regionPath: string | null | undefined, path: readonly string[], depth: number): string {
  if (regionPath === undefined) return UNREAD_GROUP;
  if (path.length === 0) return UNPLACED_GROUP;
  return path[depth] ?? path[path.length - 1];
}

/**
 * The parts in groups, largest first, the unread and then the unplaced last; the parts keep the
 * order they arrived in within their group. One group, or none, where the parts
 * never part ways.
 */
export function groupParts<T extends GroupablePart>(parts: readonly T[]): PartGroup<T>[] {
  const levels = parts.map(part => levelsOf(part.regionPath));
  const placed = levels.filter(path => path.length > 0);
  const deepest = Math.max(0, ...placed.map(path => path.length));
  // The first level at which two placed parts name different regions; where
  // none does, the deepest level they share names the one group.
  let depth = deepest - 1;
  for (let level = 0; level < deepest; level += 1) {
    if (new Set(placed.map(path => path[level] ?? path[path.length - 1])).size > 1) {
      depth = level;
      break;
    }
  }

  const byLabel = new Map<string, PartGroup<T>>();
  parts.forEach((part, index) => {
    const path = levels[index];
    const label = labelOf(parts[index].regionPath, path, depth);
    let group = byLabel.get(label);
    if (!group) {
      group = { label, parts: [], withPicture: 0 };
      byLabel.set(label, group);
    }
    group.parts.push(part);
    if (part.hasPicture) group.withPicture += 1;
  });

  return [...byLabel.values()].sort((a, b) => {
    if (lastness(a.label) !== lastness(b.label)) return lastness(a.label) - lastness(b.label);
    return b.parts.length - a.parts.length || a.label.localeCompare(b.label);
  });
}

/**
 * The parts a search and the photo filter leave: a name or a reference holding
 * the folded search text, and a picture of the part's own where asked.
 */
export function filterParts<T extends { hasPicture?: boolean }>(
  parts: readonly T[],
  search: string,
  photoOnly: boolean,
  fold: (text: string) => string,
  textOf: (part: T) => string,
): T[] {
  const needle = fold(search.trim());
  return parts.filter(part => (!photoOnly || part.hasPicture === true)
    && (needle === '' || fold(textOf(part)).includes(needle)));
}
