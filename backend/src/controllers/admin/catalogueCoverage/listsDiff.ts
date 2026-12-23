/**
 * What a change of a rule did to the hand-made lists (#3459): two states of the catalogue read over
 * the same lists, one before the change and one after. Nothing here judges a loss; it names each one.
 */
import type { Top } from './listQueries.js';
import type { GoldLine, ListsState, SurveyLine } from './listsState.js';
import type { OfferedRow } from './offeredQueries.js';

export interface Share { name: string; entries: number; before: number; after: number }

/** An entry of a list that went, or came: where it stood before, where it stands after and what the report says of why. */
export interface Move { list: string; name: string; sitelinks: number | null; from: string; to: string; why: string | null }

export interface GoldShare { city: string; field: string; before: Record<string, number>; after: Record<string, number> }
export interface GoldMove { city: string; subject: string; field: string; from: string; to: string; gold: string; was: string; is: string }

/** A value of an offered row that is another one now. */
export interface ValueChange { field: string; from: string | null; to: string | null }
export interface OutsideRow { kind: string; key: string; name: string; known: number | null; changes: ValueChange[] }

export interface RowMoves { entered: OutsideRow[]; left: OutsideRow[]; changed: OutsideRow[] }

export interface ListsDiff {
  kinds: Share[];
  regions: Share[];
  gold: GoldShare[];
  lost: Move[];
  gained: Move[];
  goldLost: GoldMove[];
  goldGained: GoldMove[];
  /** The gold's statements that disagree in another way than before. */
  goldOther: GoldMove[];
  /** Rows no survey and no calibration list names. */
  outside: RowMoves;
  /** Rows a list names, whatever the list's own comparison says: that one is silent on an entry of a survey's tail, and on a place that left one of its two kinds. */
  listed: RowMoves;
  /** Entries of the lists that the two states do not both ask alike, so not compared: empty unless other data was allowed. */
  apart: string[];
  /** What was compared and did not move. */
  still: { kinds: number; regions: number; gold: number };
  /** Live kinds with no calibration list, which this comparison cannot speak for. */
  unlisted: string[];
}

/** Two states that cannot be compared, with the reason a person can act on. */
export class NotComparableError extends Error {}

const topKey = (top: Pick<Top, 'kind' | 'slug'>) => `${top.kind}/${top.slug}`;

/** What each state asks, by the entry's name in a message. */
function asked({ lists }: ListsState): Map<string, string> {
  return new Map([
    ...Object.entries(lists.surveys).map(([key, asks]) => [`survey ${key}`, asks] as const),
    ...lists.tops.map(top => [`top ${topKey(top)}`, top.asks] as const),
    ...Object.entries(lists.gold).map(([city, asks]) => [`gold ${city}`, asks] as const),
  ]);
}

/** The entries one state asks and the other does not, or asks otherwise. */
function askedApart(before: ListsState, after: ListsState): string[] {
  const [was, is] = [asked(before), asked(after)];
  return [...new Set([...was.keys(), ...is.keys()])].filter(key => was.get(key) !== is.get(key)).sort();
}

/** The state without the entries that are asked apart. */
function without(state: ListsState, apart: ReadonlySet<string>): ListsState {
  return {
    ...state,
    lists: { ...state.lists, tops: state.lists.tops.filter(top => !apart.has(`top ${topKey(top)}`)) },
    surveys: state.surveys.filter(line => !apart.has(`survey ${line.region}/${line.slug}`)),
    gold: Object.fromEntries(Object.entries(state.gold).filter(([city]) => !apart.has(`gold ${city}`))),
  };
}

/** Other data or other lists are another question than the rule's: refused, unless `otherData` asks for what both states ask alike. */
function assertComparable(before: ListsState, after: ListsState, apart: string[], otherData: boolean): void {
  if (before.version !== after.version) throw new NotComparableError(`The two states have another shape (version ${before.version} and ${after.version}): read both with one checkout.`);
  if (otherData) return;
  if (before.origin.wikidata !== after.origin.wikidata) {
    throw new NotComparableError(`The two states were read over other copies of Wikidata (${before.origin.wikidata} and ${after.origin.wikidata}): a difference would be the data's. --other-data compares them all the same.`);
  }
  if (apart.length > 0) {
    const more = apart.length > 5 ? `, and ${apart.length - 5} more` : '';
    throw new NotComparableError(`The two states were read over other lists (${apart.slice(0, 5).join(', ')}${more}): load the same lists for both, or compare what both ask alike with --other-data.`);
  }
}

const byNumber = <T extends { name: string }>(of: (one: T) => number | null) => (a: T, b: T) => (of(b) ?? -1) - (of(a) ?? -1) || a.name.localeCompare(b.name);
const bySitelinks = byNumber<Move>(move => move.sitelinks);
const byKnown = byNumber<OutsideRow>(row => row.known);
function surveyMoves(before: ListsState, after: ListsState): { shares: Share[]; moves: Move[] } {
  const was = new Map(before.surveys.map(line => [`${line.region}/${line.slug}`, line]));
  const demanded = (lines: SurveyLine[], region: string) => lines.filter(line => line.region === region && line.verdict !== 'tail');
  const offered = (lines: SurveyLine[]) => lines.filter(line => line.verdict === 'offered').length;
  const shares = Object.entries(after.regions).map(([slug, name]) => {
    const now = demanded(after.surveys, slug);
    return { name, entries: now.length, before: offered(demanded(before.surveys, slug)), after: offered(now) };
  });
  const moves = after.surveys.flatMap(line => {
    const from = was.get(`${line.region}/${line.slug}`)!.verdict;
    if (from === line.verdict || (from !== 'offered' && line.verdict !== 'offered')) return [];
    return [{ list: `survey of ${after.regions[line.region]}`, name: line.name, sitelinks: line.sitelinks, from, to: line.verdict, why: line.why }];
  });
  return { shares, moves };
}

/** Where each top stood: offered where its live kind does not miss it. */
function standings(state: ListsState): Map<string, { standing: string; why: string | null }> {
  const live = new Set(state.kinds.map(kind => kind.slug));
  const misses = new Map(state.misses.map(line => [topKey(line), line]));
  return new Map(state.lists.tops.map(top => [
    topKey(top), live.has(top.kind) ? misses.get(topKey(top)) ?? { standing: 'offered', why: null } : { standing: 'the kind is not live', why: null },
  ]));
}

function calibrationMoves(before: ListsState, after: ListsState): { shares: Share[]; moves: Move[] } {
  const [was, is] = [standings(before), standings(after)];
  const names = new Map([...before.kinds, ...after.kinds].map(kind => [kind.slug, kind.name]));
  const { tops } = after.lists;
  const offered = (of: typeof was, kind: string) => tops.filter(top => top.kind === kind && of.get(topKey(top))!.standing === 'offered').length;
  return {
    shares: [...names].flatMap(([slug, name]) => {
      const entries = tops.filter(top => top.kind === slug).length;
      return entries === 0 ? [] : [{ name, entries, before: offered(was, slug), after: offered(is, slug) }];
    }),
    moves: tops.flatMap(top => {
      const [from, to] = [was.get(topKey(top))!.standing, is.get(topKey(top))!];
      if (from === to.standing || (from !== 'offered' && to.standing !== 'offered')) return [];
      return [{ list: `tops of ${names.get(top.kind)}`, name: top.name, sitelinks: top.sitelinks, from, to: to.standing, why: to.why }];
    }),
  };
}

const goldKey = (line: GoldLine) => `${line.subject}\n${line.field}`;
const NOTHING: Pick<GoldLine, 'outcome' | 'catalogue'> = { outcome: 'not compared', catalogue: '—' };

function goldShares(city: string, before: GoldLine[], after: GoldLine[]): GoldShare[] {
  const count = (lines: GoldLine[], field: string) => {
    const counts: Record<string, number> = {};
    for (const line of lines) if (line.field === field) counts[line.outcome] = (counts[line.outcome] ?? 0) + 1;
    return counts;
  };
  return [...new Set([...before, ...after].map(line => line.field))].map(field => ({ city, field, before: count(before, field), after: count(after, field) }));
}

/** Every statement whose outcome is another one, or that disagrees by another value than before. A field compared on one side alone is a subject found or lost, which has a line of its own. */
function goldMoves(city: string, before: GoldLine[], after: GoldLine[]): GoldMove[] {
  const was = new Map(before.map(line => [goldKey(line), line]));
  const is = new Map(after.map(line => [goldKey(line), line]));
  const lines = new Map([...was, ...is]);
  return [...lines].flatMap(([key, { subject, field, gold }]) => {
    const [from, to] = [was.get(key) ?? NOTHING, is.get(key) ?? NOTHING];
    if (from.outcome === to.outcome && (to.outcome === 'agree' || from.catalogue === to.catalogue)) return [];
    return [{ city, subject, field, from: from.outcome, to: to.outcome, gold, was: from.catalogue, is: to.catalogue }];
  });
}

const VALUES = ['name', 'type', 'point', 'picture', 'article', 'regions', 'dates', 'wholes'] as const;

function offeredMoves(before: OfferedRow[], after: OfferedRow[]) {
  const keyOf = (row: OfferedRow) => `${row.kind}\n${row.key}`;
  const was = new Map(before.map(row => [keyOf(row), row]));
  const is = new Map(after.map(row => [keyOf(row), row]));
  const line = (row: OfferedRow, changes: ValueChange[] = []): OutsideRow => ({ kind: row.kind, key: row.key, name: row.name, known: row.known, changes });
  const changed = after.flatMap(row => {
    const old = was.get(keyOf(row));
    const changes = old ? VALUES.filter(field => old[field] !== row[field]).map(field => ({ field, from: old[field], to: row[field] })) : [];
    return changes.length > 0 ? [{ listed: row.listed, row: line(row, changes) }] : [];
  });
  const moves = (listed: boolean): RowMoves => ({
    entered: after.filter(row => row.listed === listed && !was.has(keyOf(row))).map(row => line(row)).sort(byKnown),
    left: before.filter(row => row.listed === listed && !is.has(keyOf(row))).map(row => line(row)).sort(byKnown),
    changed: changed.filter(one => one.listed === listed).map(one => one.row).sort(byKnown),
  });
  return { outside: moves(false), listed: moves(true) };
}

/** `otherData` compares two states of other data or other lists, over the entries both ask alike. */
export function listsDiff(first: ListsState, second: ListsState, otherData = false): ListsDiff {
  const apart = askedApart(first, second);
  assertComparable(first, second, apart, otherData);
  const [before, after] = [without(first, new Set(apart)), without(second, new Set(apart))];
  const surveys = surveyMoves(before, after);
  const calibration = calibrationMoves(before, after);
  const moves = [...calibration.moves, ...surveys.moves];
  const cities = Object.keys(after.gold);
  const gold = cities.flatMap(city => goldShares(city, before.gold[city]!, after.gold[city]!));
  const statements = cities.flatMap(city => goldMoves(city, before.gold[city]!, after.gold[city]!));
  // One top lost and another gained leave the number as it was, and are two moves all the same.
  const moved = (prefix: string) => (share: Share) => moves.some(move => move.list === `${prefix} ${share.name}`);
  const [kindMoved, regionMoved] = [moved('tops of'), moved('survey of')];
  const goldMoved = (share: GoldShare) => statements.some(move => move.city === share.city && move.field === share.field);
  return {
    kinds: calibration.shares.filter(kindMoved),
    regions: surveys.shares.filter(regionMoved),
    gold: gold.filter(goldMoved),
    lost: moves.filter(move => move.from === 'offered').sort(bySitelinks),
    gained: moves.filter(move => move.to === 'offered').sort(bySitelinks),
    goldLost: statements.filter(move => move.from === 'agree'),
    goldGained: statements.filter(move => move.to === 'agree'),
    goldOther: statements.filter(move => move.from !== 'agree' && move.to !== 'agree'),
    ...offeredMoves(before.offered, after.offered),
    apart,
    still: {
      kinds: calibration.shares.filter(share => !kindMoved(share)).length,
      regions: surveys.shares.filter(share => !regionMoved(share)).length,
      gold: gold.filter(share => !goldMoved(share)).length,
    },
    unlisted: after.kinds.filter(kind => !second.lists.tops.some(top => top.kind === kind.slug)).map(kind => kind.name),
  };
}
