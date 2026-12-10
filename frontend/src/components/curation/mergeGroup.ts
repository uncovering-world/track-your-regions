/**
 * The near-places card's question, as data (#2829): which of a group's places
 * are one place, said by the curator per place, and written per pair.
 *
 * A curator says, for each place, that it is a place of its own, the same
 * place as another or a part of another, and only of a place it has an open
 * pair with: Dzordzor's village is asked only beside the chapel. *The same
 * place as* joins two places both ways and through any number of picks, so
 * the places it joins are one cluster. What is written stays per pair
 * (ADR-0046 decision 4): a pair within one cluster is one place, a pair whose
 * one cluster a pick made a part of the other's is *part of*, and every other
 * pair is two places. A part relation is written on one pair between the two
 * clusters; the merges close the rest.
 */

import type { AnswerMergeProposalsBody } from '../../api/curation';
import type { ReviewQueueItem } from '../../api/reviewQueue';
import { distanceLabel } from '../../utils/moveDescription';
import { plural } from '../../utils/plural';

export type MergeGroup = NonNullable<ReviewQueueItem['merge_group']>;
export type GroupPlace = MergeGroup['places'][number];
export type GroupPair = MergeGroup['pairs'][number];
export type PairAnswer = AnswerMergeProposalsBody['answers'][number];

/** What a curator picks for one place. */
export type PlacePick = { kind: 'own' } | { kind: 'same'; other: number } | { kind: 'part'; of: number };
/** The picks of a group, by place; a place left out is a place of its own. */
export type Picks = ReadonlyMap<number, PlacePick>;

const OWN: PlacePick = { kind: 'own' };

/** The places a place has an open pair with: what its menu offers. */
export function partnersOf(placeId: number, pairs: readonly GroupPair[]): number[] {
  return pairs.flatMap(pair => {
    if (pair.placeA === placeId) return [pair.placeB];
    if (pair.placeB === placeId) return [pair.placeA];
    return [];
  });
}

/** Each place's cluster, named by its lowest id: the places *the same place as* joins, both ways and through any number of picks. */
export function clustersOf(placeIds: readonly number[], picks: Picks): Map<number, number> {
  const parent = new Map(placeIds.map(id => [id, id]));
  const find = (id: number): number => {
    const up = parent.get(id) ?? id;
    if (up === id) return id;
    const root = find(up);
    parent.set(id, root);
    return root;
  };
  for (const [id, pick] of picks) {
    if (pick.kind !== 'same' || !parent.has(pick.other)) continue;
    const [a, b] = [find(id), find(pick.other)];
    if (a !== b) parent.set(Math.max(a, b), Math.min(a, b));
  }
  return new Map(placeIds.map(id => [id, find(id)]));
}

/** The clusters one cluster's picks make a part of, as "part→whole" keys of cluster roots. */
function partRelations(clusters: ReadonlyMap<number, number>, picks: Picks): Set<string> {
  const relations = new Set<string>();
  for (const [id, pick] of picks) {
    if (pick.kind !== 'part') continue;
    const [part, whole] = [clusters.get(id), clusters.get(pick.of)];
    if (part !== undefined && whole !== undefined && part !== whole) relations.add(`${part}→${whole}`);
  }
  return relations;
}

/**
 * What the picks write, pair by pair: *one place* within a cluster, *part of*
 * on one pair between a part's cluster and its whole's — the pair a pick named
 * where there is one — and *two places* for every other pair.
 */
export function pairAnswers(places: readonly GroupPlace[], pairs: readonly GroupPair[], picks: Picks): PairAnswer[] {
  const clusters = clustersOf(places.map(place => place.id), picks);
  const relations = partRelations(clusters, picks);
  const named = (part: number, whole: number) => {
    const pick = picks.get(part);
    return pick?.kind === 'part' && pick.of === whole;
  };
  // A pick's own pair first, so the part relation is written on the pair the curator named.
  const ordered = [...pairs].sort((x, y) => Number(named(y.placeA, y.placeB) || named(y.placeB, y.placeA))
    - Number(named(x.placeA, x.placeB) || named(x.placeB, x.placeA)));
  const written = new Set<string>();
  const answers = new Map<number, PairAnswer>();
  for (const pair of ordered) {
    const [a, b] = [clusters.get(pair.placeA)!, clusters.get(pair.placeB)!];
    if (a === b) {
      answers.set(pair.proposalId, { proposalId: pair.proposalId, answer: 'one' });
      continue;
    }
    // Which way the part relation runs between the two clusters, if any: the part's side is named.
    const aIsPart = relations.has(`${a}→${b}`);
    const relation = aIsPart || relations.has(`${b}→${a}`) ? [a, b].sort().join('|') : null;
    if (relation === null) {
      answers.set(pair.proposalId, { proposalId: pair.proposalId, answer: 'two' });
    } else if (!written.has(relation)) {
      written.add(relation);
      answers.set(pair.proposalId, { proposalId: pair.proposalId, answer: 'part_of', partId: aIsPart ? pair.placeA : pair.placeB });
    }
  }
  return pairs.flatMap(pair => answers.get(pair.proposalId) ?? []);
}

/**
 * The pick a place's menu shows: its own, or where it picked nothing and
 * another place picked it as the same place, that place, so *the same place
 * as* reads both ways.
 */
export function shownPick(placeId: number, picks: Picks): PlacePick {
  const own = picks.get(placeId);
  if (own && own.kind !== 'own') return own;
  for (const [id, pick] of picks) if (pick.kind === 'same' && pick.other === placeId) return { kind: 'same', other: id };
  return OWN;
}

/**
 * A place's new pick, and what it undoes elsewhere: a place of its own is the
 * same place as nothing, so the picks that named it as the same place go; a
 * place the same place as, or a part of, another undoes the other's pick that
 * made it a part of this one, or this one a part of it.
 */
export function withPick(picks: Picks, placeId: number, pick: PlacePick): Map<number, PlacePick> {
  const next = new Map(picks);
  next.set(placeId, pick);
  const named = namedBy(pick);
  for (const [id, theirs] of next) {
    if (id === placeId || namedBy(theirs) !== placeId) continue;
    if (undoes(pick, named === id, theirs)) next.set(id, OWN);
  }
  return next;
}

/** The place a pick names, or null for a place of its own. */
function namedBy(pick: PlacePick): number | null {
  if (pick.kind === 'same') return pick.other;
  if (pick.kind === 'part') return pick.of;
  return null;
}

/** Whether a new pick undoes another place's pick that names this one, `mutual` where the new pick names that place back. */
function undoes(pick: PlacePick, mutual: boolean, theirs: PlacePick): boolean {
  if (pick.kind === 'own') return theirs.kind === 'same';
  if (!mutual) return false;
  return theirs.kind === 'part' || pick.kind === 'part';
}

/** The picks the menus open with: the exact pairs and the pairs Jev is very sure are one place, each a same place. */
export function prefilled(pairs: readonly GroupPair[], sureOne: (proposalId: number) => boolean): Map<number, PlacePick> {
  const picks = new Map<number, PlacePick>();
  for (const pair of pairs) {
    if (!pair.exact && !sureOne(pair.proposalId)) continue;
    if (!picks.has(pair.placeB)) picks.set(pair.placeB, { kind: 'same', other: pair.placeA });
  }
  return picks;
}

/** "A, B and C": names as a list. */
function listed(names: readonly string[]): string {
  return names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * What a save records, in the button's words: "Dzordzor Chapel and The main
 * chapel (Dzordzor) are one place", "16 places, each its own", "6 places made
 * 2, 10 apart", "The Baran village (Dzordzor) a part of Dzordzor Chapel".
 */
export function savedWords(places: readonly GroupPlace[], picks: Picks): string {
  const clusters = clustersOf(places.map(place => place.id), picks);
  const nameOf = new Map(places.map(place => [place.id, place.name]));
  const members = new Map<number, number[]>();
  for (const [id, root] of clusters) members.set(root, [...(members.get(root) ?? []), id]);
  const joined = [...members.values()].filter(ids => ids.length > 1);
  const parts = places.filter(place => picks.get(place.id)?.kind === 'part');
  // Apart: neither made one with another, nor a part, nor a whole a part was made of.
  const inJoined = new Set(joined.flat());
  const wholes = new Set(parts.map(part => clusters.get((picks.get(part.id) as { kind: 'part'; of: number }).of)));
  const apart = places.filter(place => !inJoined.has(place.id) && picks.get(place.id)?.kind !== 'part'
    && !wholes.has(clusters.get(place.id))).length;
  if (joined.length === 0 && parts.length === 0) return `${plural(places.length, 'place')}, each its own`;
  if (joined.length === 1 && joined[0].length === places.length) return `the ${places.length} places are one place`;
  const said: string[] = [];
  const one = joined.length === 1 && joined[0].length <= 3;
  if (one) said.push(`${listed(joined[0].map(id => nameOf.get(id)!))} are one place`);
  else if (joined.length > 0) {
    const made = joined.reduce((sum, ids) => sum + ids.length, 0);
    said.push(`${plural(made, 'place')} made ${joined.length === 1 ? 'one' : joined.length}`);
  }
  if (parts.length === 1) {
    const pick = picks.get(parts[0].id) as { kind: 'part'; of: number };
    said.push(`${parts[0].name} a part of ${nameOf.get(pick.of)}`);
  } else if (parts.length > 1) said.push(`${plural(parts.length, 'place')} made parts`);
  // The places left apart are counted where the rest is counted; a save that names its places leaves them to the menus.
  if (!one && parts.length !== 1 && apart > 0) said.push(`${apart} apart`);
  return said.join(', ');
}

/** Words that name nothing alone: a head made of them says nothing of the place. */
const SMALL_WORDS = new Set([
  'a', 'an', 'and', 'at', 'de', 'del', 'della', 'der', 'des', 'di', 'do', 'dos', 'du', 'el', 'en', 'het', 'in', 'la',
  'le', 'les', 'of', 'on', 'the', 'und', 'van', 'von', 'y',
]);

const LETTER = /[\p{L}\p{N}]/u;

/** A word as the head shows it: without the brackets and the punctuation around it, an apostrophe inside it kept. */
function shownWord(word: string): string {
  const chars = [...word];
  let [from, to] = [0, chars.length];
  while (from < to && !LETTER.test(chars[from])) from += 1;
  while (to > from && !LETTER.test(chars[to - 1])) to -= 1;
  return chars.slice(from, to).join('');
}

/** A word as names are compared: as shown, in lower case. */
function wordKey(word: string): string {
  return shownWord(word).toLocaleLowerCase();
}

/** A run of words, its small words at either end left off, as [from, to); empty where it names nothing. */
function trimmed(keys: readonly string[], start: number, end: number): [number, number] {
  let [from, to] = [start, end];
  while (from < to && SMALL_WORDS.has(keys[from])) from += 1;
  while (to > from && SMALL_WORDS.has(keys[to - 1])) to -= 1;
  return keys.slice(from, to).some(key => key.length >= 3) ? [from, to] : [from, from];
}

/**
 * The longest run of whole words every name holds, its small words at either
 * end left off, or null where no run names anything: "Dzordzor" in "Dzordzor
 * Chapel", "The main chapel (Dzordzor)" and "The Baran village (Dzordzor)".
 */
export function commonWords(names: readonly string[]): string | null {
  if (names.length === 0) return null;
  const split = names.map(name => name.split(/\s+/).filter(word => wordKey(word) !== ''));
  const keyed = split.map(words => words.map(wordKey));
  const holds = (keys: readonly string[], run: readonly string[]) => keys.some((_, i) => run.every((key, j) => keys[i + j] === key));
  const [first] = split;
  for (let length = first.length; length > 0; length -= 1) {
    for (let start = 0; start + length <= first.length; start += 1) {
      const run = keyed[0].slice(start, start + length);
      const [from, to] = keyed.every(keys => holds(keys, run)) ? trimmed(keyed[0], start, start + length) : [0, 0];
      if (to > from) return first.slice(from, to).map(shownWord).join(' ');
    }
  }
  return null;
}

/** The card's head: "3 places at Dzordzor", or where the names share nothing, "6 places within 320 m". */
export function groupHead(group: MergeGroup): string {
  const count = plural(group.places.length, 'place');
  const words = commonWords(group.places.map(place => place.name));
  if (words) return `${count} at ${words}`;
  return group.spreadM === null ? `${count} near each other` : `${count} within ${distanceLabel(group.spreadM)}`;
}
