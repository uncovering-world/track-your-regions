/**
 * A region's sections (ADR-0217 decision 7, #2649): each kind's places that no
 * longer stand there, or that the list kept outside the catalogue no longer
 * names, which end the kind's list folded. Nelson's Pillar in Dublin's
 * Monuments & memorials; Liverpool in the United Kingdom's World Heritage
 * Sites.
 *
 * Read with the region's list (`noLonger`), and held here because two
 * surfaces read it: the list, which ends each kind with its section, and the
 * map, which draws a section's places while it is open and not before.
 *
 * **A card the list lacks may be in a section.** Search finds Nelson's Pillar
 * and lands in Dublin with its card in the address: its kind's section opens
 * for it once, as the list opens a card's group once, so a reader who folds it
 * afterwards is not overruled.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { NoLongerExperience } from '../api/experiences';

export interface RegionNoLonger {
  /** Every section's places, by kind and name. */
  rows: readonly NoLongerExperience[];
  /** The kinds whose section is open. */
  open: ReadonlySet<number>;
  /** Open a kind's section, or fold it again. */
  toggle: (kindId: number) => void;
  /** The places of the open sections: what the map draws. */
  shown: readonly NoLongerExperience[];
  /** A place a section holds, by id. */
  find: (id: number) => NoLongerExperience | undefined;
}

const NO_ROWS: readonly NoLongerExperience[] = [];
const NO_KINDS: ReadonlySet<number> = new Set();

export function useNoLonger(opts: {
  regionId: number | null;
  /** The list's `noLonger`, or undefined until the list has answered. */
  rows: readonly NoLongerExperience[] | undefined;
  selectedExperienceId: number | null;
  /** Whether today's list holds the open card: a section opens only for one it lacks. */
  listHoldsSelected: boolean;
}): RegionNoLonger {
  const { regionId, selectedExperienceId, listHoldsSelected } = opts;
  const rows = opts.rows ?? NO_ROWS;

  // Held for the region it was opened in, as a tail is.
  const [openFor, setOpenFor] = useState<{ regionId: number | null; kinds: ReadonlySet<number> } | null>(null);
  const open = openFor !== null && openFor.regionId === regionId ? openFor.kinds : NO_KINDS;
  const setOpen = useCallback((kindId: number, isOpen: boolean) => {
    setOpenFor(prev => {
      const next = new Set(prev !== null && prev.regionId === regionId ? prev.kinds : NO_KINDS);
      if (isOpen) next.add(kindId);
      else next.delete(kindId);
      return { regionId, kinds: next };
    });
  }, [regionId]);
  const toggle = useCallback((kindId: number) => setOpen(kindId, !open.has(kindId)), [open, setOpen]);

  const find = useCallback((id: number) => rows.find(row => row.id === id), [rows]);
  const shown = useMemo(() => rows.filter(row => open.has(row.kind_id)), [rows, open]);

  // The card's section is opened once per card, so folding it stands.
  const card = selectedExperienceId === null || listHoldsSelected ? undefined : find(selectedExperienceId);
  const openedForCard = useRef<number | null>(null);
  useEffect(() => {
    if (card === undefined) {
      if (selectedExperienceId !== openedForCard.current) openedForCard.current = null;
      return;
    }
    if (openedForCard.current === card.id) return;
    openedForCard.current = card.id;
    setOpen(card.kind_id, true);
  }, [card, selectedExperienceId, setOpen]);

  return { rows, open, toggle, shown, find };
}
