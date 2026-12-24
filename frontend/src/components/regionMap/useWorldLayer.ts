/**
 * The map's world layer: whether it is drawn, and which kind it draws (#910).
 *
 * Kept out of `RegionMapVT` because that component is already the map's chrome,
 * its four tile sources and its loading states; what this holds is one question
 * (is a region selected?) and one piece of view state, which lives in the
 * address.
 *
 * **The kind is in the address** (`?kind=`, `docs/tech/addresses.md`): a link to
 * the world map of Archaeology has to open on Archaeology, and the kind goes on
 * into the region chosen next. It degrades the way every other
 * id in an address does — silently, once the kinds have answered, and only then:
 * an empty list is what stands in while the read is in flight, and treating it
 * as an answer would spend a shared link on a hiccup.
 *
 * **No places is a choice too** (#3101), so the visited regions can be read
 * without the heat over them. It is kept in this browser and not in the address:
 * it says how this traveller reads their own map. An address that names a kind
 * shows it whatever is kept, so a shared link still opens on what it names.
 */

import { startTransition, useCallback, useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigation } from '../../hooks/useNavigation';
import { useAppAddress } from '../../hooks/useAppAddress';
import { fetchExperienceKinds, type ExperienceKind } from '../../api/experiences';
import { queryKeys } from '../../api/queryKeys';

const STORAGE_KEY = 'tyr.worldPlaces';

function storedHidden(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'hidden';
  } catch {
    return false;
  }
}

function storeHidden(hidden: boolean): void {
  try {
    if (hidden) localStorage.setItem(STORAGE_KEY, 'hidden');
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage refused: the choice lasts this page.
  }
}

export interface WorldLayerState {
  /** Whether the map stands on the whole world, where the catalogue's points are drawn instead of a region's markers. */
  active: boolean;
  /** The traveller chose to see no places there. */
  hidden: boolean;
  hide: () => void;
  /** The kind on the map, or null for every kind at once. */
  kindId: number | null;
  /** Show one kind, or every one; either brings hidden places back. */
  setKind: (kindId: number | null) => void;
  kinds: ExperienceKind[];
  /** The kind's own name, for the hover card; a point carries only the id. */
  kindNameOf: (kindId: number | null) => string | null;
}

export function useWorldLayer(): WorldLayerState {
  const { selectedRegion, regionPending, isCustomWorldView } = useNavigation();
  const { address, go } = useAppAddress();
  const addressKindId = address?.kindId ?? null;

  /**
   * A custom world view with nothing selected. Not the default world view: its
   * map is the administrative tree, which owns no regions, so a pin there could
   * be hovered and never opened — and ADR-0042 refuses to answer a click by
   * writing another world view's address. Nor while a link to a region waits
   * for it: the layer would read every point in the catalogue for a view
   * nobody sees (#2044).
   */
  const active = isCustomWorldView && !selectedRegion && !regionPending;

  // The same key the list and Discover read the kinds under, so the control
  // costs no request of its own wherever one of them has already asked — and
  // none at all for a reader who arrives at a region with no kind chosen, where
  // this layer is not drawn. These reads sit under `publicReadLimiter` beside the ones that draw
  // the list itself, so a request nobody needs is one the list may not make.
  const { data: kinds = [], isSuccess: kindsAnswered } = useQuery({
    queryKey: queryKeys.experiences.kinds,
    queryFn: fetchExperienceKinds,
    staleTime: 300000,
    enabled: active || addressKindId !== null,
  });

  const known = addressKindId !== null && kinds.some(kind => kind.id === addressKindId);
  // The address is trusted until the kinds have actually answered, which is the
  // same flag the drop below waits for. Read against `kinds` alone, the empty
  // list that stands in while that read is in flight makes a *valid* kind read
  // as absent too — so a shared `/wv/5?kind=5` would read the all-kinds
  // overview, the heaviest variant (37 kB for 8 830 points on 2026-09-16), and then throw it
  // away and swap the whole source once the answer landed, flashing the full
  // catalogue across the one screen this layer is measured on.
  const kindId = !kindsAnswered || addressKindId === null || known ? addressKindId : null;

  const [keptHidden, setKeptHidden] = useState(storedHidden);
  const hidden = keptHidden && kindId === null;

  const setKind = useCallback((next: number | null) => {
    storeHidden(false);
    // In the router's own transition, so no render shows the places before the kind reaches the address:
    // it would read every kind's places first, to throw them away.
    startTransition(() => {
      setKeptHidden(false);
      go(current => ({ ...current, kindId: next }));
    });
  }, [go]);
  const hide = useCallback(() => {
    storeHidden(true);
    setKeptHidden(true);
    go(current => (current.kindId === null ? null : { ...current, kindId: null }));
  }, [go]);

  // A kind nobody knows leaves the address, in place: the visitor did not ask
  // for it, so it is not a step in their history. Only once the kinds have
  // actually answered — see the note at the top of this file.
  useEffect(() => {
    if (kindsAnswered && addressKindId !== null && !known) go(current => ({ ...current, kindId: null }), { replace: true });
  }, [kindsAnswered, addressKindId, known, go]);

  const kindNameOf = useCallback(
    (id: number | null) => kinds.find(kind => kind.id === id)?.name ?? null,
    [kinds],
  );

  return useMemo(
    () => ({ active, hidden, hide, kindId, setKind, kinds, kindNameOf }),
    [active, hidden, hide, kindId, setKind, kinds, kindNameOf],
  );
}
