/**
 * A place's address as a reader is shown it (ADR-0312): the English line where
 * its source has one, "Elene Akhvlediani Street 39", and otherwise as it is
 * written there, "Галерная улица 53". It opens with a capital, as a row's title
 * and a card's line do: the map writes "набережная реки Мойки". Georgian has no
 * capital first letter, and JavaScript would give it one of an alphabet no text
 * mixes in, so it stays as written. So does a line a curator typed. Null on a place with none.
 */

import type { Experience } from '../api/experiences';

export function addressText({ address, address_typed }: Pick<Experience, 'address' | 'address_typed'>): string | null {
  const text = address?.text_en ?? address?.text;
  if (!text) return null;
  return address_typed || /^\p{Script=Georgian}/u.test(text) ? text : text.charAt(0).toUpperCase() + text.slice(1);
}
