/**
 * A card Discover's address names without a kind (#2236): Map mode hands
 * Discover its open card so, and a shared link may. Its kind is the object's
 * own, read off the object's by-id read and written into the address in
 * place. That kind's list, its section or its tail then opens the card, or
 * drops it where the region holds it in none of them: Nelson's Pillar opens in
 * the section of Monuments & memorials (ADR-0217 decision 7), and Santa
 * Sabina, shadowed among Lazio's places of worship, in their tail (ADR-0172).
 *
 * Read off the object and never looked up in the region's list: a list of
 * every kind is cut at `WHOLE_REGION_LIMIT`, and Europe's ends before
 * Stonehenge (#3410).
 */

import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { AppAddress } from '../utils/appUrl';
import { kindToOpenIn } from '../utils/placeKinds';
import type { useAppAddress } from './useAppAddress';
import { survivorQuery, useFoldedCard, type FoldedInto } from './useFoldedCard';

/**
 * A card a merge folded, or a part with no kind of its own, moves to the card
 * it is now (`useFoldedCard`), and one nobody may open is dropped. Not before
 * the kinds and the object's read have answered, and a read that failed is not
 * an answer: it must not spend a shared link on a hiccup.
 */
export function useKindlessCard(opts: {
  address: AppAddress | null;
  /** The card the address names, on the region shown. */
  addressedExperienceId: number | null;
  kinds: ReadonlyArray<{ id: number }>;
  moveOrDrop: (at: AppAddress, into: FoldedInto | null) => void;
  go: ReturnType<typeof useAppAddress>['go'];
}): void {
  const { address, addressedExperienceId, kinds, moveOrDrop, go } = opts;
  const unkinded = address !== null && addressedExperienceId !== null && address.kindId === null;
  const { data } = useQuery({ ...survivorQuery(addressedExperienceId), enabled: unkinded });
  const foldedInto = useFoldedCard(addressedExperienceId, unkinded);
  useEffect(() => {
    if (address === null || !unkinded || kinds.length === 0 || foldedInto === undefined) return;
    if (foldedInto !== null || data === undefined) {
      moveOrDrop(address, foldedInto);
      return;
    }
    // A kind that offers the card, or the one it is shown under where none
    // does any more: its section may still hold it.
    const openIn = kindToOpenIn(data) ?? data.kind_id;
    const kind = kinds.find(c => c.id === openIn);
    go(
      kind ? { ...address, kindId: kind.id } : { ...address, experienceId: null },
      { replace: true, names: { experience: data.name } },
    );
  }, [address, unkinded, data, kinds, foldedInto, moveOrDrop, go]);
}
