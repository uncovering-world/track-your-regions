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
 * clusters, and every other pair between them is two places, since a merge
 * closes only a pair one of whose places it folds.
 */

import type { AnswerMergeProposalsBody } from '../../api/curation';
import type { ReviewQueueItem } from '../../api/reviewQueue';
import { distanceLabel } from '../../utils/moveDescription';
import { plural } from '../../utils/plural';
import { placeInSentence } from '@tyr/shared/commemorates';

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
    if (pick.kind !== 'same' || !parent.has(id) || !parent.has(pick.other)) continue;
    const [a, b] = [find(id), find(pick.other)];
    if (a !== b) parent.set(Math.max(a, b), Math.min(a, b));
  }
  return new Map(placeIds.map(id => [id, find(id)]));
}

/**
 * The picks that still hold among the group's places and open pairs: a
 * refetch can take a place out of the group, or close a pair while its places
 * stay (another curator answered it), and a pick by a place that left, or
 * naming a place it no longer has an open pair with, then says nothing.
 */
export function picksAmong(picks: Picks, places: readonly GroupPlace[], pairs: readonly GroupPair[]): Picks {
  const ids = new Set(places.map(place => place.id));
  return new Map([...picks].filter(([id, pick]) => {
    const named = namedBy(pick);
    return ids.has(id) && (named === null || partnersOf(id, pairs).includes(named));
  }));
}

/**
 * The places of the group that are parts of one whole, two or more of them:
 * two parts of one whole stay two places (ADR-0203), so no answer makes them
 * one, as the Dzordzor group's main chapel and Baran village, two lines of the
 * Armenian Monastic Ensembles of Iran.
 */
export function partsOfOneWhole(places: readonly GroupPlace[]): GroupPlace[] {
  const byWhole = new Map<number, GroupPlace[]>();
  for (const place of places) {
    if (place.partOf) byWhole.set(place.partOf.id, [...byWhole.get(place.partOf.id) ?? [], place]);
  }
  return [...byWhole.values()].find(parts => parts.length > 1) ?? [];
}

/**
 * Whether a place's pick *the same place as* `other` would make two parts of
 * one whole one place, through the other picks: what the place picked before
 * gives way to the new pick, so it is left out.
 */
export function joinsPartsOfOneWhole(places: readonly GroupPlace[], picks: Picks, placeId: number, other: number): boolean {
  const others = new Map(picks);
  others.delete(placeId);
  const clusters = clustersOf(places.map(place => place.id), others);
  const joined = new Set([clusters.get(placeId), clusters.get(other)]);
  const wholes = new Set<number>();
  for (const place of places) {
    if (!place.partOf || !joined.has(clusters.get(place.id))) continue;
    if (wholes.has(place.partOf.id)) return true;
    wholes.add(place.partOf.id);
  }
  return false;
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
    } else {
      // Another pair between the part's cluster and its whole's: a part is a place apart, and no merge closes this pair.
      answers.set(pair.proposalId, { proposalId: pair.proposalId, answer: 'two' });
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
 * made it a part of this one, or this one a part of it. Then every older pick
 * the new one contradicts (`withoutContradictions`) goes back to a place of
 * its own, which its menu shows.
 */
export function withPick(picks: Picks, placeId: number, pick: PlacePick): Map<number, PlacePick> {
  const next = new Map(picks);
  next.set(placeId, pick);
  const named = namedBy(pick);
  for (const [id, theirs] of next) {
    if (id === placeId || namedBy(theirs) !== placeId) continue;
    if (undoes(pick, named === id, theirs)) next.set(id, OWN);
  }
  return withoutContradictions(next, placeId);
}

/**
 * The picks with what contradicts the place's new pick undone: a place made
 * of parts is never merged, and a place another was merged into takes no
 * first part, so the whole of a part is the same place as no other, and a
 * part is never the same place as its whole, through any chain of picks. A
 * new part undoes the older *same place as* picks of its whole's places; a
 * new *same place as* undoes the older parts of the places it joins.
 */
function withoutContradictions(picks: Map<number, PlacePick>, placeId: number): Map<number, PlacePick> {
  const ids = new Set<number>();
  for (const [id, pick] of picks) {
    ids.add(id);
    const named = namedBy(pick);
    if (named !== null) ids.add(named);
  }
  for (;;) {
    const clusters = clustersOf([...ids], picks);
    const size = (root: number) => [...clusters.values()].filter(other => other === root).length;
    const clash = [...picks].find(([id, pick]) => pick.kind === 'part'
      && (clusters.get(id) === clusters.get(pick.of) || size(clusters.get(pick.of)!) > 1));
    if (!clash) return picks;
    const [partId, part] = clash as [number, { kind: 'part'; of: number }];
    if (partId !== placeId) {
      picks.set(partId, OWN);
      continue;
    }
    const whole = clusters.get(part.of);
    for (const [id, pick] of picks) {
      if (pick.kind === 'same' && (clusters.get(id) === whole || clusters.get(pick.other) === whole)) picks.set(id, OWN);
    }
  }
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
  const nameOf = new Map(places.map(place => [place.id, placeInSentence(place.name)]));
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
    said.push(`${nameOf.get(parts[0].id)} a part of ${nameOf.get(pick.of)}`);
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

/** A run of words as names are compared: each word's key, joined by one space. */
function runKey(words: readonly string[]): string {
  return words.map(wordKey).filter(key => key !== '').join(' ');
}

/**
 * The runs of whole words every name holds, the longest first and then the
 * earliest in the first name, each with its small words at either end left
 * off, as shown: "Dzordzor" of "Dzordzor Chapel", "The main chapel (Dzordzor)"
 * and "The Baran village (Dzordzor)"; "Tower" and then "London" of "Tower of
 * London" and "Tower Bridge (London)".
 */
export function sharedRuns(names: readonly string[]): string[] {
  if (names.length === 0) return [];
  const split = names.map(name => name.split(/\s+/).filter(word => wordKey(word) !== ''));
  const keyed = split.map(words => words.map(wordKey));
  const holds = (keys: readonly string[], run: readonly string[]) => keys.some((_, i) => run.every((key, j) => keys[i + j] === key));
  const [first] = split;
  const runs: string[] = [];
  for (let length = first.length; length > 0; length -= 1) {
    for (let start = 0; start + length <= first.length; start += 1) {
      const run = keyed[0].slice(start, start + length);
      const [from, to] = keyed.every(keys => holds(keys, run)) ? trimmed(keyed[0], start, start + length) : [0, 0];
      if (to > from) runs.push(first.slice(from, to).map(shownWord).join(' '));
    }
  }
  return runs;
}

/** The names of the regions that hold every place of the group, as runs are keyed. */
function holdingRegionKeys(group: MergeGroup): Set<string> {
  const [first, ...rest] = group.places;
  return new Set((first?.regionNames ?? [])
    .filter(region => rest.every(place => place.regionNames.includes(region)))
    .map(region => runKey(region.split(/\s+/))));
}

/** Each name's words in brackets: the locality a name says it stands at, "The Baran village (Dzordzor)". */
function bracketKeys(group: MergeGroup): Set<string> {
  const keys = new Set<string>();
  for (const place of group.places) {
    for (const [, inside] of place.name.matchAll(/\(([^()]+)\)/gu)) keys.add(runKey(inside.split(/\s+/)));
  }
  return keys;
}

/**
 * The words every name holds that name the ground the group stands at, with
 * their preposition, or null: a run every name holds, taken only where it is a name's words in
 * brackets or the name of a region holding every place (#3263). "Dzordzor",
 * since "The Baran village (Dzordzor)" says so; never "Roman", "Fort" or
 * "Prado", which only name what the places are.
 */
function localityWords(group: MergeGroup): string | null {
  const regions = holdingRegionKeys(group);
  const brackets = bracketKeys(group);
  for (const run of sharedRuns(group.places.map(place => place.name))) {
    const key = runKey(run.split(' '));
    // A region is a place one is in, "in London"; a locality a name brackets is one stood at, "at Dzordzor".
    if (regions.has(key)) return `in ${run}`;
    if (brackets.has(key)) return `at ${run}`;
  }
  return null;
}

/**
 * The card's head (#3263): where the places stand, never a word they only
 * share. "3 places at Dzordzor" or "2 places in London" where their names
 * share the place; else
 * "3 places in Comunidad de Madrid", the smallest region holding every place;
 * "2 places at one point in Fars" where they stand on one point; and with no
 * region holding them all, "2 places within 290 m" or "near each other".
 */
export function groupHead(group: MergeGroup): string {
  const count = plural(group.places.length, 'place');
  const words = localityWords(group);
  if (words) return `${count} ${words}`;
  const within = group.commonRegion === null ? '' : ` in ${group.commonRegion}`;
  if (group.spreadM === 0) return `${count} at one point${within}`;
  if (within) return `${count}${within}`;
  return group.spreadM === null ? `${count} near each other` : `${count} within ${distanceLabel(group.spreadM)}`;
}


/**
 * "Hubei, Guizhou, Hunan, China": where the group stands, from every place
 * (#3263). Each place's narrowest two regions, its broadest left off, each
 * said once: every place's narrowest first, in place order, then every
 * place's next, so the line reads from the ground up.
 */
export function regionWords(places: readonly GroupPlace[]): string {
  const shown = places.map(({ regionNames }) => regionNames.slice(0, Math.min(2, Math.max(1, regionNames.length - 1))));
  const said = new Set<string>();
  for (let rank = 0; rank < 2; rank += 1) {
    for (const names of shown) if (names[rank] !== undefined) said.add(names[rank]);
  }
  return [...said].join(', ');
}
