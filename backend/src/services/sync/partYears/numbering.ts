/**
 * What the number UNESCO gives a part of a World Heritage site says of when
 * the part joined (#3562, ADR-0322).
 *
 * A number is the site's nomination and the part's own: `598bis-008` is the
 * eighth of the Churches of Moldavia, in the nomination `598bis`. The nomination takes
 * the next suffix each time UNESCO decides on the site again: `598`, then
 * `598bis`, `598ter`, `598quater`. Most extensions renumber the whole list
 * under the new suffix, which says nothing. Where one did not, the older parts
 * still carry the older suffix, and the suffix says which decision each part
 * came with: `598-007` was there before the first extension, `598bis-008` came
 * with it.
 */

/** The suffixes in their order; `rev` marks a nomination revised before it was decided, so it is the first. */
const RANK_OF_SUFFIX: Readonly<Record<string, number>> = {
  '': 1, rev: 1, bis: 2, ter: 3, quater: 4, quinquies: 5, sexies: 6, septies: 7, octies: 8, nonies: 9, decies: 10,
};

/** A part's number, read. */
export interface PartNumber {
  /** How many decisions the nomination had been through, the first among them; null for a suffix this module does not know. */
  rank: number | null;
  /** The part's place in the list: `008`, `012a`. */
  own: string;
}

/** `598bis-008` as its rank and the part's own number; a number of another form has neither rank nor place. */
export function partNumber(ref: string): PartNumber | null {
  const read = /^\d+([a-z]*)-(\d+[a-z]*)$/i.exec(ref.trim());
  return read && { rank: RANK_OF_SUFFIX[read[1].toLowerCase()] ?? null, own: read[2].toLowerCase() };
}

/** Two parts' own numbers in the list's order: `9` before `012`, `012` before `012a`. */
export function inListOrder(a: string, b: string): number {
  return Number.parseInt(a, 10) - Number.parseInt(b, 10) || (a < b ? -1 : Number(a > b));
}

/** What the numbers of a site's parts leave open. */
export interface NumberReading {
  /** By part, in the order given: the years it may have joined in, the first year among `[inscribed, ...later]` it can be of. */
  years: number[][];
  /** The numbers speak of more decisions than UNESCO's years name: one of them is missing, or brought no part. */
  unnamed: boolean;
}

/**
 * The years each part may have joined in, by the suffixes of the numbers
 * `refs`, of a site inscribed in `inscribed` and decided on again in `later`.
 *
 * - No later year: every part joined with the site, whatever its suffix. The
 *   Savoy residences (823bis) had their boundary changed, and no part added.
 * - Every part under one suffix: the numbers say nothing, each year stands.
 * - Several suffixes, and as many decisions by the highest one as UNESCO's
 *   years name: a part under a higher suffix than the lowest came with the
 *   decision that suffix belongs to. A number of the lowest one was there
 *   before the next decision. Under the nomination's first suffix that is the
 *   inscription, and so it is for one part alone, since a site was inscribed
 *   with something: Wieliczka, `32bis-001` beside `32ter-002`. That holds only
 *   of a `whole` list, one no part has left: the part that left may be the
 *   one of the inscription.
 */
export function yearsByNumber(
  refs: readonly string[], inscribed: number, later: readonly number[], { whole }: { whole: boolean },
): NumberReading {
  const years = [inscribed, ...later];
  if (later.length === 0) return { years: refs.map(() => years), unnamed: false };
  const ranks = refs.map((ref) => partNumber(ref)?.rank ?? null);
  const known = ranks.filter((rank) => rank !== null);
  const top = Math.max(1, ...known);
  const unnamed = top > years.length;
  const lowest = Math.min(...known);
  if (known.length < refs.length || lowest === top || top !== years.length) return { years: refs.map(() => years), unnamed };
  const alone = whole && ranks.filter((rank) => rank === lowest).length === 1;
  const of = (rank: number): number[] => {
    if (rank > lowest) return [years[rank - 1]];
    return alone ? [inscribed] : years.slice(0, rank);
  };
  return { years: known.map(of), unnamed };
}
