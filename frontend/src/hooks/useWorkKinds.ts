/**
 * Which kinds' works a place's card lists, and what that shows (#1263): the
 * rule is `utils/worksByKind.ts`, this is its state on one card.
 *
 * The choice is reset whenever the card is opened anew — another place, or the
 * same place from another kind's list or from its pin — during render rather
 * than in an effect, so no frame lists the works of the kind the card was left
 * on. A place in one kind has nothing to choose: every work is listed and no
 * chip is drawn.
 */

import { useCallback, useMemo, useState } from 'react';
import { holdingsNoun } from '../utils/experienceTypes';
import {
  holdingsNounFor, kindChips, kindsChosenOnArrival, worksShown,
  type KindChip, type WorkKind,
} from '../utils/worksByKind';

/** One empty list, so a card with no works that left keeps the same chips between renders. */
const NONE_LEFT: never[] = [];

export interface WorkKindsChoice<T, L> {
  /** The place is in several kinds, so the card offers a chip per kind. */
  severalKinds: boolean;
  chips: KindChip[];
  shown: T[];
  noun: 'finds' | 'works';
  /** Choose or drop a kind; the last chosen kind stays chosen. */
  toggle: (kindId: number) => void;
  /** The works that left the place, of the kinds chosen, as the works here are (#2622). */
  shownLeft: L[];
}

export function useWorkKinds<T extends { kind_ids: number[] }, L extends { kind_ids: number[] } = T>(
  /** The place whose works these are; the choice is its card's, not the next place's. */
  placeId: number,
  works: T[],
  placeKinds: WorkKind[] | undefined,
  /** The kind of the list the card was opened from; null for the pin, which chooses every kind. */
  arrivalKindId: number | null,
  /** The works that left it (#2622): chosen by the same kinds, and counted on the chips, so a kind only they hold can be chosen. */
  left: L[] = NONE_LEFT as L[],
): WorkKindsChoice<T, L> {
  const kinds = useMemo(() => placeKinds ?? [], [placeKinds]);
  const severalKinds = kinds.length >= 2;
  const key = `${placeId}:${arrivalKindId}:${kinds.map(kind => kind.kind_id).join(',')}`;
  const [choice, setChoice] = useState(() => ({ key, selected: kindsChosenOnArrival(kinds, arrivalKindId) }));
  if (choice.key !== key) setChoice({ key, selected: kindsChosenOnArrival(kinds, arrivalKindId) });
  const selected = choice.key === key ? choice.selected : kindsChosenOnArrival(kinds, arrivalKindId);

  const toggle = useCallback((kindId: number) => {
    setChoice(current => {
      const next = new Set(current.selected);
      if (next.has(kindId)) {
        if (next.size === 1) return current;
        next.delete(kindId);
      } else {
        next.add(kindId);
      }
      return { key: current.key, selected: next };
    });
  }, []);

  const chips = useMemo(
    () => (severalKinds ? kindChips([...works, ...left], kinds, selected) : []),
    [severalKinds, works, left, kinds, selected],
  );
  const shown = useMemo(() => (severalKinds ? worksShown(works, selected) : works), [severalKinds, works, selected]);
  const shownLeft = useMemo(() => (severalKinds ? worksShown(left, selected) : left), [severalKinds, left, selected]);
  const noun = severalKinds ? holdingsNounFor(selected) : holdingsNoun(arrivalKindId ?? kinds[0]?.kind_id);

  return { severalKinds, chips, shown, noun, toggle, shownLeft };
}
