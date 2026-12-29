/**
 * What the review feed's chips offer: the rows of each menu, built from the
 * server's facets and the address's own words.
 *
 * Separated from `ReviewToolbar.tsx` because it is data and arithmetic rather
 * than layout — the questions a curator may filter by, in the order they are
 * worked down, and the two rules that make a facet row readable: a region root
 * needs its world view where the name repeats, and the unplaced bucket goes
 * last. None of it counts anything: every number here is the facet the server
 * computed under the other filters.
 */

import type { QueueFacets } from '../../../api/reviewQueue';
import type { ReviewAddress } from '../../../utils/appUrl';
import type { FilterOption } from './FilterChip';
import { KIND_COLOR } from '../queueRows';

/**
 * The questions the kind chip offers, in the order a curator works down them.
 *
 * The three sub-kinds `waiting` groups are rows of their own, because "waiting
 * to be published" is three different pieces of work: an arrival nobody has
 * looked at, a change held off a published row, and contents that arrived after
 * it. `label` is the question as the page states it, `short` is what the chip
 * says once it is picked, and the swatch is the question's own colour — never
 * the object's (`KIND_COLOR`).
 */
const KIND_OPTIONS: Array<{ key: string; label: string; short: string; swatch: string }> = [
  {
    key: 'conflict',
    label: 'The source disagrees with an edit',
    short: 'disagreements',
    swatch: KIND_COLOR.conflicts,
  },
  {
    key: 'sources',
    label: 'Two sources describe a place differently',
    short: 'sources disagree',
    swatch: KIND_COLOR.sources,
  },
  {
    key: 'arrival',
    label: 'New arrivals, nobody has looked',
    short: 'new arrivals',
    swatch: KIND_COLOR.arrival,
  },
  {
    key: 'held',
    label: 'A visible row holds a change',
    short: 'holding a change',
    swatch: KIND_COLOR.waiting,
  },
  {
    key: 'contents',
    label: 'A visible row holds unread places or works',
    short: 'unread contents',
    swatch: KIND_COLOR.contents,
  },
  {
    key: 'withdrawn',
    label: 'Places these objects are made of are gone',
    short: 'lost places',
    swatch: KIND_COLOR.withdrawn,
  },
  {
    key: 'refused',
    label: 'Our own rule for this list turned these down',
    short: 'refused',
    swatch: KIND_COLOR.refused,
  },
  {
    key: 'missing',
    label: 'Gone from the source',
    short: 'gone from the source',
    swatch: KIND_COLOR.missing,
  },
  {
    key: 'component-items',
    label: 'Components with candidate Wikidata items',
    short: 'candidate items',
    swatch: KIND_COLOR['component-items'],
  },
  {
    key: 'merge-proposals',
    label: 'Near places with names alike',
    short: 'may be one place',
    swatch: KIND_COLOR['merge-proposals'],
  },
  {
    key: 'pin-question',
    label: 'Pins a run asks again about',
    short: 'questioned pins',
    swatch: KIND_COLOR['pin-question'],
  },
  {
    key: 'visit-question',
    label: 'Places with nothing to see',
    short: 'nothing to see',
    swatch: KIND_COLOR['visit-question'],
  },
  {
    key: 'approximate-points',
    label: 'Components placed only roughly',
    short: 'placed roughly',
    swatch: KIND_COLOR['approximate-points'],
  },
  {
    key: 'approximate-unhinted',
    label: 'Components placed only roughly, with no hint',
    short: 'roughly, no hint',
    swatch: KIND_COLOR['approximate-unhinted'],
  },
  {
    key: 'find-sites',
    label: 'Finds that may come from a place',
    short: 'finds from here?',
    swatch: KIND_COLOR['find-sites'],
  },
  {
    key: 'successors',
    label: 'What replaced a place',
    short: 'replaced by?',
    swatch: KIND_COLOR.successors,
  },
  {
    key: 'held-periods',
    label: 'Dates a source reads otherwise',
    short: 'dates differ',
    swatch: KIND_COLOR['held-periods'],
  },
  {
    key: 'time-proposals',
    label: 'Closed or seasonal, says OpenStreetMap',
    short: 'closed or seasonal?',
    swatch: KIND_COLOR['time-proposals'],
  },
  {
    key: 'hand-placements',
    label: 'Placed by hand in a region an admin changed',
    short: 'which region?',
    swatch: KIND_COLOR['hand-placements'],
  },
  {
    key: 'series-questions',
    label: 'One place, or a group of places?',
    short: 'a group of places?',
    swatch: KIND_COLOR['series-questions'],
  },
  {
    key: 'border-asks',
    label: 'Near a border: which side is it on?',
    short: 'which side of the border?',
    swatch: KIND_COLOR['border-asks'],
  },
  {
    key: 'unplaced-works',
    label: 'Famous works: where are they shown?',
    short: 'where is it shown?',
    swatch: KIND_COLOR['unplaced-works'],
  },
];

/** What the question chip says once a kind is picked: its short word, never the API's. */
export function kindShort(key: string): string {
  return KIND_OPTIONS.find(o => o.key === key)?.short ?? key;
}

/** The colour the question chip draws a kind in (`KIND_COLOR`), a waiting one's by its sub-kind. */
export function kindSwatch(key: string): string {
  return KIND_OPTIONS.find(o => o.key === key)?.swatch ?? KIND_COLOR.missing;
}

/** Where a kind stands in the order the chip offers them, which is the order a curator works down. */
export function kindRank(key: string): number {
  const rank = KIND_OPTIONS.findIndex(o => o.key === key);
  return rank < 0 ? KIND_OPTIONS.length : rank;
}

/** The address's `regionId` as a menu key, and back. `'none'` is the unplaced bucket. */
function regionKey(id: number | null): string {
  return id === null ? 'none' : String(id);
}

/** The sources, each with what picking it would leave. */
export function sourceOptions(facets: QueueFacets | undefined, picked: number[]): FilterOption[] {
  return (facets?.source ?? []).map(s => ({
    key: String(s.id),
    label: s.name,
    count: s.count,
    checked: picked.includes(s.id),
  }));
}

/**
 * The questions `KIND_OPTIONS` offers, counted. Empty until the facets arrive: a chip that
 * showed zeros before the first answer would be claiming a number nobody gave
 * it.
 */
export function kindOptions(facets: QueueFacets | undefined, picked: string[]): FilterOption[] {
  if (!facets) return [];
  const counts = new Map(facets.kind.map(k => [k.kind as string, k.count]));
  return KIND_OPTIONS.map(k => ({
    key: k.key,
    label: k.label,
    count: counts.get(k.key) ?? 0,
    checked: picked.includes(k.key),
    swatch: k.swatch,
  }));
}

/**
 * A root's name, plus the world view it is a root of where the name alone does
 * not identify it: two roots are called Europe (world views 2 and 5), and seven
 * of the eight continents repeat that way. Where a name is unique the world
 * view is noise, so it is not printed.
 */
function regionLabel(row: QueueFacets['region'][number], repeated: Set<string>): string {
  if (row.id === null) return 'Unplaced — in no region';
  return repeated.has(row.name) && row.worldView ? `${row.name} · ${row.worldView}` : row.name;
}

/**
 * The offered roots in the facet's own order, unplaced last because it is not
 * a place — and, first, the region the address picked where it is none of the
 * roots (#1920): a curator who narrowed the feed to Berlin, by the chip's
 * search or by an address opened directly, reads "Berlin" on the chip and
 * finds the row to clear it by. Its count is the feed's total under that very
 * filter, which the caller hands in; the row says the path too.
 */
export function regionOptions(
  facets: QueueFacets | undefined,
  picked: ReviewAddress['regionId'],
  /** The feed's total under the current filter: the picked region's own count. */
  total: number,
): FilterOption[] {
  if (!facets) return [];
  const seen = new Map<string, number>();
  facets.region.forEach(r => seen.set(r.name, (seen.get(r.name) ?? 0) + 1));
  const repeated = new Set([...seen].filter(([, n]) => n > 1).map(([name]) => name));
  const pickedKey = picked === null ? '' : String(picked);
  const placed = facets.region.filter(r => r.id !== null);
  const unplaced = facets.region.filter(r => r.id === null);
  const roots = [...placed, ...unplaced].map(r => ({
    key: regionKey(r.id),
    label: regionLabel(r, repeated),
    count: r.count,
    checked: regionKey(r.id) === pickedKey,
  }));
  const deep = facets.picked;
  if (!deep || roots.some(r => r.key === String(deep.id))) return roots;
  return [{ key: String(deep.id), label: deep.name, detail: `${deep.path} · ${deep.worldView}`, count: total, checked: true }, ...roots];
}

/** A region the search found, as a row of the chip (#1920): named with its path, and its world view beside. */
export function searchedRegionOption(
  found: { id: number; name: string; path: string; worldView: string },
  picked: ReviewAddress['regionId'],
): FilterOption {
  return {
    key: String(found.id),
    label: found.name,
    detail: `${found.path} · ${found.worldView}`,
    checked: picked === found.id,
  };
}
