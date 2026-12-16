/**
 * A State Party's own table of a serial site's components, matched to the
 * site's parts (#3110). The list gives many parts a point only to the whole
 * minute; a State Party that publishes its nomination's table gives each a
 * point of its own (the measurement on Dacia is in
 * `docs/sources/heritage/ro-limes-romania.md`).
 *
 * The rows are matched to the parts, both in their own order:
 * 1. by the component's reference, where the table states it;
 * 2. by the name, the same name once on each side, or the same name the same
 *    number of times on each side, paired in order;
 * 3. by the order: a part left between two matched parts is matched to the
 *    row between their rows that shares most of its words, where one does
 *    and no other part claims it.
 * Consecutive rows of one name and one register code are one component in
 * sub-areas (Berzovia's four), and their first row with a point stands for it.
 * A part matched to no row, or claimed with another part, gets no row.
 */

/** One row of a published component table, as its reader parsed it. */
export interface TableRow {
  /** The row's own number in the table, in its order (`1.5.1`). */
  id: string;
  /** The component's reference in the World Heritage list, where the table states it. */
  componentRef: string | null;
  name: string;
  /** The row's code in a national register (RAN `54519.01`), where it has one. */
  code: string | null;
  /** The row's point, where it gives one. */
  point: { latitude: number; longitude: number } | null;
  /** The row's own page: its register record, or the table. */
  href: string;
}

/** A part of the site, by its record. */
export interface TablePart {
  recordId: number;
  ref: string;
  name: string;
}

/** How a part found its row. */
export type MatchedBy = 'reference' | 'name' | 'order';

export interface TableMatch {
  recordId: number;
  row: TableRow;
  by: MatchedBy;
}

export interface TableMatching {
  matches: TableMatch[];
  /** The parts no row was matched to, or whose row another part claimed too. */
  unmatched: TablePart[];
}

/** How much of the shorter name's words the two names share for a match by order. */
export const ORDER_OVERLAP = 0.5;

/** A name folded for comparison: no diacritics, no case, words split on anything else. */
export function foldName(name: string): string {
  return name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/** A name's telling words: three letters or more, so `II` and `1` say nothing. */
function words(name: string): Set<string> {
  return new Set(foldName(name).split(' ').filter(word => word.length > 2));
}

/** The share of the shorter name's words the two names share. */
export function overlap(a: string, b: string): number {
  const wa = words(a);
  const wb = words(b);
  if (wa.size === 0 || wb.size === 0) return 0;
  let shared = 0;
  for (const word of wa) if (wb.has(word)) shared++;
  return shared / Math.min(wa.size, wb.size);
}

/** Consecutive rows of one name and one register code: one component in sub-areas. */
function groupRows(rows: TableRow[]): TableRow[][] {
  const groups: TableRow[][] = [];
  for (const row of rows) {
    const last = groups.at(-1);
    if (last && foldName(last[0].name) === foldName(row.name) && last[0].code !== null && last[0].code === row.code) {
      last.push(row);
    } else {
      groups.push([row]);
    }
  }
  return groups;
}

/** The indexes of each key's entries. */
function indexBy<T>(items: T[], key: (item: T) => string | null): Map<string, number[]> {
  const index = new Map<string, number[]>();
  items.forEach((item, i) => {
    const k = key(item);
    if (k !== null) index.set(k, [...(index.get(k) ?? []), i]);
  });
  return index;
}

/** Pair parts and groups that carry one key the same number of times on each side, in order. */
function pairByKey(
  parts: TablePart[], groups: TableRow[][], found: Map<number, [number, MatchedBy]>,
  partKey: (part: TablePart) => string | null, groupKey: (group: TableRow[]) => string | null, by: MatchedBy,
): void {
  const groupsByKey = indexBy(groups, groupKey);
  const used = new Set([...found.values()].map(([g]) => g));
  for (const [key, partIndexes] of indexBy(parts, partKey)) {
    const groupIndexes = groupsByKey.get(key) ?? [];
    if (groupIndexes.length !== partIndexes.length) continue;
    partIndexes.forEach((p, k) => {
      if (!found.has(p) && !used.has(groupIndexes[k])) found.set(p, [groupIndexes[k], by]);
    });
  }
}

/**
 * The matches that keep both orders, longest first: the anchors a match by
 * order stands between. Two parts whose rows stand in the other order stay
 * matched by name, but neither bounds a gap.
 */
function anchorsOf(found: Map<number, [number, MatchedBy]>): [number, number][] {
  const pairs = [...found].map(([p, [g]]) => [p, g] as [number, number]).sort((a, b) => a[0] - b[0]);
  const length = pairs.map(() => 1);
  const before = pairs.map(() => -1);
  pairs.forEach(([, g], i) => {
    for (let j = 0; j < i; j++) {
      if (pairs[j][1] < g && length[j] + 1 > length[i]) {
        length[i] = length[j] + 1;
        before[i] = j;
      }
    }
  });
  const chain: [number, number][] = [];
  for (let i = length.indexOf(Math.max(0, ...length)); i >= 0; i = before[i]) chain.unshift(pairs[i]);
  return chain;
}

/**
 * The row between `from` and `to` (exclusive) that shares most of the part's
 * words, past `ORDER_OVERLAP`, where exactly one does and no part holds it yet.
 */
function rowSharingWords(name: string, groups: TableRow[][], from: number, to: number, used: Set<number>): number | null {
  const scored = [];
  for (let g = from + 1; g < to; g++) {
    if (!used.has(g)) scored.push({ g, score: overlap(name, groups[g][0].name) });
  }
  const best = Math.max(0, ...scored.map(s => s.score));
  const top = scored.filter(s => s.score === best);
  return best > ORDER_OVERLAP && top.length === 1 ? top[0].g : null;
}

/** Match the parts left between two anchors to the rows between theirs, by the words they share. */
function pairByOrder(parts: TablePart[], groups: TableRow[][], found: Map<number, [number, MatchedBy]>): void {
  const used = new Set([...found.values()].map(([g]) => g));
  const bounds: [number, number][] = [[-1, -1], ...anchorsOf(found), [parts.length, groups.length]];
  const claimed = new Map<number, number[]>();
  for (let b = 1; b < bounds.length; b++) {
    const [p0, g0] = bounds[b - 1];
    const [p1, g1] = bounds[b];
    for (let p = p0 + 1; p < p1; p++) {
      const g = found.has(p) ? null : rowSharingWords(parts[p].name, groups, g0, g1, used);
      if (g !== null) claimed.set(g, [...(claimed.get(g) ?? []), p]);
    }
  }
  for (const [g, claimants] of claimed) if (claimants.length === 1) found.set(claimants[0], [g, 'order']);
}

/** Match a site's parts to its table's rows: each part to one row, or to none. */
export function matchTableRows(parts: TablePart[], rows: TableRow[]): TableMatching {
  const ordered = [...parts].sort((a, b) => a.ref.localeCompare(b.ref, 'en', { numeric: true }));
  const groups = groupRows(rows);
  const found = new Map<number, [number, MatchedBy]>();
  pairByKey(ordered, groups, found, part => part.ref, group => group[0].componentRef, 'reference');
  pairByKey(ordered, groups, found, part => foldName(part.name), group => foldName(group[0].name), 'name');
  pairByOrder(ordered, groups, found);
  const matches: TableMatch[] = [];
  const unmatched: TablePart[] = [];
  ordered.forEach((part, p) => {
    const hit = found.get(p);
    const row = hit ? groups[hit[0]].find(r => r.point !== null) : undefined;
    if (hit && row) matches.push({ recordId: part.recordId, row, by: hit[1] });
    else unmatched.push(part);
  });
  return { matches, unmatched };
}

/** A row's point offered as a hint of where a roughly placed part stands. */
export interface TableHint {
  recordId: number;
  /** The row's own page, as the hint's reference. */
  ref: string;
  label: string;
  latitude: number;
  longitude: number;
}

/** What one table gave: its rows, the parts it matched and how, or why it gave nothing. */
export interface TableReport {
  table: string;
  rows: number;
  parts: number;
  matched: Record<MatchedBy, number>;
  /** The references of the parts no row was matched to. */
  unmatched: string[];
  /** Why the table was not read, where it was not. */
  failed: string | null;
}

export interface TableHints {
  hints: TableHint[];
  reports: TableReport[];
  /** The sites whose table could not be read: the hints an earlier pass kept from it stand. */
  unread: number[];
}
