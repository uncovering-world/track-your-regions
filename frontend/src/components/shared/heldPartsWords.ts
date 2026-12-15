/**
 * What a curator is told about a Wikidata item that holds other parts of the
 * part's site (#1944, `partsAnItemHoldsSql` on the backend): such an item may
 * name something wider than one part, Köln's Praetorium bound to the whole
 * Roman city. It is a warning, never a refusal: a route holding its stages
 * and an ensemble its buildings are right.
 */

/** One other part of the site, as the server names it. */
export interface HeldPart {
  ref: string;
  name: string;
}

/** "This item holds another part of this site, Köln-Deutz (1631-077)." or the plural with a list; null where it holds none. */
export function heldPartsSentence(holds: readonly HeldPart[]): string | null {
  if (holds.length === 0) return null;
  const named = holds.map(part => `${part.name} (${part.ref})`);
  return holds.length === 1
    ? `This item holds another part of this site, ${named[0]}.`
    : `This item holds other parts of this site: ${named.join(', ')}.`;
}
