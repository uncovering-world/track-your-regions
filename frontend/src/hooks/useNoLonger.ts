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
 * A list read as of a past year holds a second section of a kind kept outside
 * the catalogue, what was not yet listed (`sectionMarks.ts`), opened and
 * folded on its own: each section is keyed by its kind and which it is.
 *
 * **A card the list lacks may be in a section.** Search finds Nelson's Pillar
 * and lands in Dublin with its card in the address: its kind's section opens
 * for it once, as the list opens a card's group once, so a reader who folds it
 * afterwards is not overruled.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { rowSectionKey, type SectionExperience } from '../components/shared/sectionMarks';

export interface RegionNoLonger {
  /** Every section's places, by kind and name. */
  rows: readonly SectionExperience[];
  /** The sections that are open, by `sectionKey`. */
  open: ReadonlySet<string>;
  /** Open a section, or fold it again, by its key. */
  toggle: (key: string) => void;
  /** The places of the open sections: what the map draws. */
  shown: readonly SectionExperience[];
  /** A place a section holds, by id. */
  find: (id: number) => SectionExperience | undefined;
}

const NO_ROWS: readonly SectionExperience[] = [];
const NO_KINDS: ReadonlySet<string> = new Set();

export function useNoLonger(opts: {
  regionId: number | null;
  /** The list's sections (`sectionRows`), or undefined until the list has answered. */
  rows: readonly SectionExperience[] | undefined;
  selectedExperienceId: number | null;
  /** Whether today's list holds the open card: a section opens only for one it lacks. */
  listHoldsSelected: boolean;
}): RegionNoLonger {
  const { regionId, selectedExperienceId, listHoldsSelected } = opts;
  const rows = opts.rows ?? NO_ROWS;

  // Held for the region it was opened in, as a tail is.
  const [openFor, setOpenFor] = useState<{ regionId: number | null; kinds: ReadonlySet<string> } | null>(null);
  const open = openFor !== null && openFor.regionId === regionId ? openFor.kinds : NO_KINDS;
  const setOpen = useCallback((key: string, isOpen: boolean) => {
    setOpenFor(prev => {
      const next = new Set(prev !== null && prev.regionId === regionId ? prev.kinds : NO_KINDS);
      if (isOpen) next.add(key);
      else next.delete(key);
      return { regionId, kinds: next };
    });
  }, [regionId]);
  const toggle = useCallback((key: string) => setOpen(key, !open.has(key)), [open, setOpen]);

  const find = useCallback((id: number) => rows.find(row => row.id === id), [rows]);
  const shown = useMemo(() => rows.filter(row => open.has(rowSectionKey(row))), [rows, open]);

  // The card's section is opened once per card and section, so folding it
  // stands, while a card a new year moves to another section is opened there:
  // Liverpool's, from No longer listed as of 2023 to Not yet listed as of 1980.
  const card = selectedExperienceId === null || listHoldsSelected ? undefined : find(selectedExperienceId);
  const openedForCard = useRef<{ id: number; key: string } | null>(null);
  useEffect(() => {
    if (card === undefined) {
      if (selectedExperienceId !== openedForCard.current?.id) openedForCard.current = null;
      return;
    }
    const key = rowSectionKey(card);
    if (openedForCard.current?.id === card.id && openedForCard.current.key === key) return;
    openedForCard.current = { id: card.id, key };
    setOpen(key, true);
  }, [card, selectedExperienceId, setOpen]);

  return useMemo(() => ({ rows, open, toggle, shown, find }), [rows, open, toggle, shown, find]);
}
