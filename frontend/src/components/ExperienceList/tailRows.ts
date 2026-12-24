/**
 * A crowded city's tail in the region's list (ADR-0172, #2201): a folded row for each kind that
 * leaves places out, "37 shadowed churches", which opens them as a list of its own, counted by
 * nothing above it. The tail's state is `useRegionTail`'s.
 */

import type { Experience } from '../../api/experiences';
import type { CrowdedOutCount } from '../../hooks/useRegionTail';
import type { Narrowing } from '../../utils/typeChoices';
import { tailLabel, type TailCount } from '../shared/tailNotice';

/** One kind's tail, as a list draws it folded. */
export interface TailSection {
  kindId: number;
  /** "37 shadowed churches", counted over the type the group is narrowed to. */
  label: string;
  open: boolean;
  /** The open tail's places of that type, best known first; undefined while they load, empty while folded. */
  places: Experience[] | undefined;
  /** The open tail could not be read. */
  failed: boolean;
}

/** An unknown count must not display the previous view's number. */
function sectionLabel(
  kindId: number, name: string, ofType: readonly TailCount[], ofKind: readonly TailCount[],
  keepsCard: boolean, state: 'ready' | 'pending' | 'failed' = 'ready',
): string | null {
  const label = tailLabel(kindId, name, ofType)
    ?? (keepsCard ? tailLabel(kindId, name, ofKind) ?? 'Shadowed place outside this view' : null);
  if (label === null) return null;
  if (state === 'pending') return 'Counting shadowed places in this view…';
  if (state === 'failed') return 'Shadowed places could not be counted';
  return label;
}

/**
 * Each group's tail, by the group's name: the label counted over the type its
 * chips chose, and, while open, the tail's places of that type. The place
 * `keepId` names stays whatever its type, as in the list (`useShownPlaces`), and
 * keeps its tail's row where the type leaves the tail nothing else.
 */
export function tailSections(opts: {
  groupNames: readonly string[];
  kindIdOf: ReadonlyMap<string, number>;
  counts: readonly CrowdedOutCount[];
  kindNarrowings: ReadonlyMap<string, Pick<Narrowing, 'type'>>;
  open: ReadonlySet<number>;
  places: ReadonlyMap<number, Experience[]>;
  /** The open kinds whose tail could not be read. */
  failed?: ReadonlySet<number>;
  keepId: number | null;
  countState?: 'ready' | 'pending' | 'failed';
}): Map<string, TailSection> {
  const { groupNames, kindIdOf, counts, kindNarrowings, open, places, failed, keepId } = opts;
  const sections = new Map<string, TailSection>();
  for (const name of groupNames) {
    const kindId = kindIdOf.get(name);
    if (kindId === undefined) continue;
    const ofKind = counts.filter(entry => entry.kindId === kindId);
    const type = kindNarrowings.get(name)?.type ?? undefined;
    const ofType = type === undefined ? ofKind : ofKind.filter(entry => entry.type === type);
    const loaded = open.has(kindId) ? places.get(kindId) : [];
    const rows = loaded?.filter(exp => type === undefined || exp.type === type || exp.id === keepId);
    const label = sectionLabel(kindId, name, ofType, ofKind, rows?.some(exp => exp.id === keepId) ?? false, opts.countState);
    if (label === null) continue;
    sections.set(name, { kindId, label, open: open.has(kindId), places: rows, failed: failed?.has(kindId) ?? false });
  }
  return sections;
}
