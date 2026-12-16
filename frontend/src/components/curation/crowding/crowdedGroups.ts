/**
 * The crowded cities' list on the review page's *Crowded cities* tab (#2282,
 * #3084): a group's name and address word, what it shows and shadows, and its
 * Region and Kind filters, each counted the way the queue's chips are — the
 * places in the shadow picking a value would leave, under the other filter. The Region filter is the server's (#2349): the list
 * is read again within the region picked, and the Kind filter is kept here.
 */

import type { CrowdedGroup } from '../../../api/crowding';
import { crowdGroupOf, crowdKeyOf, type CrowdGroupRef } from '../../../utils/appUrl';
import { typePluralWord } from '../../../utils/experienceTypes';
import type { FilterOption } from '../feed/FilterChip';
import type { Staging } from './crowdingStaging';

/** "Berlin · squares": the group's region and its type's plural, as its line in the list names it. */
export function groupName(group: CrowdedGroup): string {
  return `${group.regionName ?? 'No region'} · ${typePluralWord(group.kindId, group.kindName, group.type).toLowerCase()}`;
}

/** The tab's two filters: a region (one at most, as the queue's region chip) and any number of kinds. */
export interface CrowdFilters {
  /** `crowdKeyOf`'s region word: an id, or `none`. */
  region: string | null;
  /**
   * The row of the region picked by the chip's search (#2349), which no group
   * may be listed under (Berlin, where the groups name its districts), so the
   * chip says it and its menu holds the row to clear it by. Null for a region
   * picked from the list.
   */
  searched: FilterOption | null;
  kinds: string[];
}

export const NO_CROWD_FILTERS: CrowdFilters = { region: null, searched: null, kinds: [] };

/**
 * The region the read is asked for (#2349): the server keeps the groups whose
 * region lies within it, as the queue's Region chip reads "within", so a city
 * or a country holds the groups of every region under it and a leaf its own.
 */
export function regionAsked(filters: CrowdFilters): number | 'none' | undefined {
  if (filters.region === null) return undefined;
  return filters.region === 'none' ? 'none' : Number(filters.region);
}

const regionWord = (group: CrowdedGroup) => String(group.regionId ?? 'none');
const kindWord = (group: CrowdedGroup) => String(group.kindId);

const inKinds = (filters: CrowdFilters) => (group: CrowdedGroup) =>
  filters.kinds.length === 0 || filters.kinds.includes(kindWord(group));

/** The groups the Kind filter keeps of those read within the region, in the server's order. */
export function filterGroups(within: readonly CrowdedGroup[], filters: CrowdFilters): CrowdedGroup[] {
  return within.filter(inKinds(filters));
}

/**
 * Every group the tab has read, the whole list's first. A group read within a
 * region is one of the whole list's unless another world view groups it there,
 * and it is known by name all the same.
 */
export function everyGroup(
  all: readonly CrowdedGroup[], within: readonly CrowdedGroup[],
): CrowdedGroup[] {
  const keys = new Set(all.map(crowdKeyOf));
  return [...all, ...within.filter(group => !keys.has(crowdKeyOf(group)))];
}

/** How many places of a group the rule keeps off its region's page: published in the shadow, or arriving into it. */
export function inShadow(group: CrowdedGroup): number {
  return group.shadowed + group.arrivals;
}

/** How many places the groups keep in the shadow, the arrivals among them, as the tab's head says them. */
export function shadowTotals(groups: readonly CrowdedGroup[]): { shadowed: number; arrivals: number } {
  return groups.reduce(
    (sum, group) => ({ shadowed: sum.shadowed + group.shadowed, arrivals: sum.arrivals + group.arrivals }),
    { shadowed: 0, arrivals: 0 });
}

/**
 * What a group's line says after its kind: "10 shown · 23 in the shadow ·
 * 4 new", the new arrivals the rule would shadow named only where some wait.
 */
export function groupFigures(group: CrowdedGroup): string {
  const figures = [`${group.shown.toLocaleString('en')} shown`, `${group.shadowed.toLocaleString('en')} in the shadow`];
  if (group.arrivals > 0) figures.push(`${group.arrivals.toLocaleString('en')} new`);
  return figures.join(' · ');
}

/**
 * Every value of one filter among `listed`, first seen first, each counting the
 * places in the shadow of the `counted` groups it names (`inShadow`): a value
 * that leaves none is listed at zero, which the chip dims, rather than dropped.
 */
function options(
  listed: readonly CrowdedGroup[],
  counted: readonly CrowdedGroup[],
  word: (group: CrowdedGroup) => string,
  label: (group: CrowdedGroup) => string,
  checked: (key: string) => boolean,
): FilterOption[] {
  const byKey = new Map<string, FilterOption & { count: number }>();
  for (const group of listed) {
    const key = word(group);
    if (!byKey.has(key)) byKey.set(key, { key, label: label(group), count: 0, checked: checked(key) });
  }
  for (const group of counted) {
    const option = byKey.get(word(group));
    if (option) option.count += inShadow(group);
  }
  return [...byKey.values()];
}

/**
 * The Region chip's rows: the regions of the whole list, counted under the
 * Kind filter, the most places in the shadow first; and, above them, the region
 * the search picked where it is none of them (#2349), counting the places in
 * the shadow within it that the Kind filter keeps, once the read within it has
 * answered. A listed row counts only the places the whole list groups under it,
 * each under the leaf of the first world view that places it, so where several
 * world views place one, picking the row can show more than it counts.
 */
export function regionOptions(
  all: readonly CrowdedGroup[], within: readonly CrowdedGroup[] | undefined, filters: CrowdFilters,
): FilterOption[] {
  const label = (group: CrowdedGroup) => group.regionName ?? 'No region';
  const rows = options(all, all.filter(inKinds(filters)), regionWord, label, key => key === filters.region)
    .sort((a, b) => (b.count ?? 0) - (a.count ?? 0));
  const { searched } = filters;
  if (!searched || rows.some(row => row.checked)) return rows;
  const count = within && filterGroups(within, filters).reduce((sum, group) => sum + inShadow(group), 0);
  return [{ ...searched, count, checked: true }, ...rows];
}

/**
 * The Kind chip's rows: the kinds of the whole list, in the server's order,
 * counted within the region. None until the read within it has answered: a
 * chip that showed zeros meanwhile would claim a number nobody gave it.
 */
export function kindOptions(
  all: readonly CrowdedGroup[], within: readonly CrowdedGroup[] | undefined, filters: CrowdFilters,
): FilterOption[] {
  if (!within) return [];
  return options(all, within, kindWord, group => group.kindName, key => filters.kinds.includes(key));
}

/**
 * The group the window shows: the one the address names where the chips keep
 * it, or where the whole list does not hold it at all (#2358) — a link to any
 * group, or one whose last shadowed place was answered, still has its region's list.
 * A group the chips hide gives way to the first one they keep, so a chip
 * changes what is open, and the window is never empty while the list holds a
 * group.
 */
export function groupShown(
  visible: readonly CrowdedGroup[], groups: readonly CrowdedGroup[], key: string | null,
): CrowdGroupRef | undefined {
  const named = crowdGroupOf(key);
  if (named) {
    const namedKey = crowdKeyOf(named);
    const kept = visible.some(group => crowdKeyOf(group) === namedKey);
    const listed = groups.some(group => crowdKeyOf(group) === namedKey);
    if (kept || !listed) return named;
  }
  return visible[0];
}

/**
 * The answers staged on the tab, by group (`crowdKeyOf`): a window's Apply
 * sends its own group's only, and a group left keeps its answers for the
 * curator's return, so nothing staged in Berlin goes with Rome's Apply.
 */
export type GroupStagings = ReadonlyMap<string, Staging>;

const NOTHING_STAGED: Staging = new Map();

/** What is staged in one group. */
export function stagingIn(stagings: GroupStagings, key: string): Staging {
  return stagings.get(key) ?? NOTHING_STAGED;
}

/** The stagings with one group's replaced; a group with nothing staged is dropped. */
export function withStaging(stagings: GroupStagings, key: string, staging: Staging): GroupStagings {
  const next = new Map(stagings);
  if (staging.size > 0) next.set(key, staging);
  else next.delete(key);
  return next;
}

/** How many answers are staged across the groups. */
export function stagedCount(stagings: GroupStagings): number {
  return [...stagings.values()].reduce((sum, staging) => sum + staging.size, 0);
}

/** A group other than the one on screen that holds staged answers, named as its line is, or by none where the list no longer holds it. */
export interface StagedElsewhere {
  key: string;
  count: number;
  group: CrowdedGroup | undefined;
}

/** The groups other than `shownKey` with answers staged, in the list's order, a group the list no longer holds last. */
export function stagedElsewhere(
  stagings: GroupStagings, groups: readonly CrowdedGroup[], shownKey: string | null,
): StagedElsewhere[] {
  const byKey = new Map(groups.map(group => [crowdKeyOf(group), group]));
  return [...stagings]
    .filter(([key, staging]) => key !== shownKey && staging.size > 0)
    .map(([key, staging]) => ({ key, count: staging.size, group: byKey.get(key) }))
    .sort((a, b) => (a.group ? groups.indexOf(a.group) : groups.length) - (b.group ? groups.indexOf(b.group) : groups.length));
}
