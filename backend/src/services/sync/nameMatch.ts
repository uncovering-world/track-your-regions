/**
 * How well a Wikidata item's label answers to the name the World Heritage list
 * gives a site or a component: the comparison that tells the property's own
 * item from a part of it (`unescoWikidata.ts`), and one component of a site
 * from another (`componentNumbers.ts`).
 */

/** Words that say nothing about which place a name names. */
const NAME_STOPWORDS = new Set([
  'the', 'of', 'and', 'in', 'a', 'an', 'at', 'on', 'with', 'its', 'de', 'la', 'le', 'du', 'des', 'et',
]);

/**
 * A name as the set of words it is made of: markup dropped (the portal writes
 * `<em>Subak</em>` and `<br /><small>…</small>` into names), accents folded,
 * case folded, a plural's final `s` folded — "Rock-Art Site of the Côa Valley
 * and Siega Verde" is named as "Rock Art Sites in the Côa Valley and Siega
 * Verde" (#1403) — and the words that name nothing left out.
 */
export function nameWords(value: string | null | undefined): Set<string> {
  // Tags cut out by position rather than by pattern: what follows each `<` is
  // dropped up to its `>`, and a `<` that never closes drops nothing.
  const untagged = (value ?? '').split('<')
    .map((piece, i) => (i === 0 || !piece.includes('>') ? piece : piece.slice(piece.indexOf('>') + 1)))
    .join(' ');
  const plain = untagged
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();
  const words = plain.match(/[a-z0-9]+/g) ?? [];
  return new Set(words.filter((word) => !NAME_STOPWORDS.has(word)).map(singular));
}

/** A word with a plural's final `s` folded; `fortress` and a word of three letters kept. */
function singular(word: string): string {
  return word.length > 3 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word;
}

/**
 * How well an item's label answers to the site's name: how much of the label
 * the name contains, then how much of the two they share.
 *
 * Two measures, in that order, because one alone picks wrongly in both
 * directions. *Covered* is the share of the label's words found in the name: a
 * part named for something else scores low (the Altes Museum under "Museumsinsel
 * (Museum Island), Berlin", Hagia Sophia under "Historic Areas of Istanbul"),
 * while Bridgetown is wholly inside "Historic Bridgetown and its Garrison" where
 * the Garrison Historic Area is not. *Shared* (Jaccard) breaks the tie that
 * leaves: Stonehenge is wholly inside "Stonehenge, Avebury and Associated
 * Sites" and so is the property's own item, which shares all of it.
 */
export function nameMatch(label: string | null, site: ReadonlySet<string>): { covered: number; shared: number } {
  const words = nameWords(label);
  if (words.size === 0) return { covered: 0, shared: 0 };
  let common = 0;
  for (const word of words) if (site.has(word)) common += 1;
  return { covered: common / words.size, shared: common / (words.size + site.size - common) };
}
