/**
 * Which of Map mode's kind groups are open: every one the reader has not folded
 * (#2777).
 *
 * The state is the folds, never the open groups, so a region opens on every
 * group and a group that joins the list later — a pan bringing a kind into
 * view, a kind only a section or a tail holds — arrives open. The folds reach
 * the map through `setFoldedKindNames`, which leaves a folded kind's pins out
 * (`buildMarkers.ts`).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { expansionForSelection, openGroups, type ExperienceGroupLike } from './utils';

export function useFoldedGroups(opts: {
  regionId: number | null;
  /** The groups the list draws. */
  groups: readonly ExperienceGroupLike[];
  /** The groups a card is looked for in: each place's home row, with a card only a tail or a section holds. */
  cardGroups: ExperienceGroupLike[];
  /** The card the address names, or null. */
  selectedExperienceId: number | null;
  /** The map's copy of the folds. */
  setFoldedKindNames: (names: Set<string>) => void;
}): { expandedGroups: Set<string>; toggleGroup: (kindName: string) => void } {
  const { regionId, groups, cardGroups, selectedExperienceId, setFoldedKindNames } = opts;
  const [foldedGroups, setFoldedGroups] = useState<Set<string>>(new Set());

  // Reset when the region changes, during render rather than in an effect: the
  // list pairs the folds with `groups`, and an effect-based reset leaves one
  // render where they belong to different regions. With the new region already
  // in the React Query cache there is no loading render to hide it — `groups`
  // is region B's while the folds are still A's, so a group of B that shares a
  // name with one the reader folded in A would be drawn folded for a commit.
  //
  // The tracker is state, not a ref, which is what makes this restart-safe.
  // `regionId` arrives through navigation, and React Router pushes that in a
  // transition — a render React may discard and replay. A ref is shared with
  // the committed fiber, so it would keep the new id across a discard while the
  // queued reset went with the discarded tree, and the replayed render would
  // find the condition already false and skip the reset entirely. State is
  // queued on the same work-in-progress tree as the reset, so the two are
  // discarded and replayed together.
  const [trackedRegionId, setTrackedRegionId] = useState(regionId);
  /** The card the last automatic opening answered; see `expansionForSelection`. */
  const openedForCard = useRef<number | null>(null);
  if (regionId !== trackedRegionId) {
    setTrackedRegionId(regionId);
    openedForCard.current = null;
    setFoldedGroups(new Set());
  }

  // The map's copy stays in an effect — setting another component's state
  // during render is what React forbids — with its own tracker, since the one
  // above belongs to the render-phase reset.
  const parentResetRegionId = useRef(regionId);
  useEffect(() => {
    if (regionId !== parentResetRegionId.current) {
      parentResetRegionId.current = regionId;
      setFoldedKindNames(new Set());
    }
  }, [regionId, setFoldedKindNames]);

  // And cleared when the list goes: the map's copy lives in the provider, which
  // outlives a list closed and opened again on the same region, and the list
  // comes back with nothing folded.
  useEffect(() => () => setFoldedKindNames(new Set()), [setFoldedKindNames]);

  // The one fold the list undoes by itself — the selected card's group — is
  // `expansionForSelection`'s decision. `selectedExperienceId` comes from the
  // address, and is therefore known before this region's rows have arrived.
  //
  // The folds are a dependency because the decision is made against them. That
  // makes the effect re-run on every toggle, which is why the decision carries
  // `forCard`: a re-run for a card already answered returns null, so a reader
  // who folds the group is not overruled by the next render.
  useEffect(() => {
    const decision = expansionForSelection({
      groups: cardGroups,
      selectedExperienceId,
      folded: foldedGroups,
      openedForCard: openedForCard.current,
    });
    if (!decision) return;
    openedForCard.current = decision.forCard;
    if (!decision.folded) return;
    setFoldedGroups(decision.folded);
    setFoldedKindNames(decision.folded);
  }, [cardGroups, selectedExperienceId, foldedGroups, setFoldedKindNames]);

  const toggleGroup = useCallback((kindName: string) => {
    setFoldedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(kindName)) next.delete(kindName);
      else next.add(kindName);
      setFoldedKindNames(next);
      return next;
    });
  }, [setFoldedKindNames]);

  const expandedGroups = useMemo(() => openGroups(groups, foldedGroups), [groups, foldedGroups]);
  return { expandedGroups, toggleGroup };
}
