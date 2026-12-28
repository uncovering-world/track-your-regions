/** The place a page is opened on, by a link: the map is built on it, and its region is never drawn first. */

import { useCallback, useState } from 'react';
import type * as maplibregl from 'maplibre-gl';
import { useQuery } from '@tanstack/react-query';
import { fetchExperienceLocations, type ExperienceLocationsResponse } from '../../api/experiences';
import type { FocusBbox } from '../../api/regions';
import { queryKeys } from '../../api/queryKeys';
import { useAfterPaint } from '../../hooks/useAfterPaint';
import { useAppAddress } from '../../hooks/useAppAddress';
import { asRegionPins } from '../../hooks/useTailLocations';
import { focusFromGeoJson, openingBox } from '../../utils/mapUtils';
import { representablePlaces } from '../experienceMarkers/buildMarkers';
import type { OpenedOn } from '../experienceMarkers/useTakeToPlace';
import { regionView } from './useMapInteractions';

/** The streets round one building. Its neighbours, which say how near it is told apart, are not read yet. */
const ONE_PLACE = 14;
const SEVERAL = 12;

/**
 * How long the map waits for the addressed region's header before it is built
 * anyway (#2795): a region that never arrives (hidden, missing) still gets its
 * map. The region arrives in about 150 ms on the dev stack.
 */
const MAP_START_DEADLINE_MS = 1000;

export interface OpeningPlace { regionId: number; placeId: number; partId: number | null; box: FocusBbox; maxZoom: number; isPart: boolean }

/** Whether the address still names it, and the same part of it. */
function isOpenAt(place: OpeningPlace, address: ReturnType<typeof useAppAddress>['address']): boolean {
  return place.placeId === address?.experienceId && place.partId === (address.pointId ?? null);
}

/** What the map frames of a place: the one part a link names, its outline or line whole, all its places, or the one point it is. */
export function placeFrame(answer: ExperienceLocationsResponse, partId: number | null = null): Pick<OpeningPlace, 'box' | 'maxZoom' | 'isPart'> | null {
  const shown = representablePlaces(asRegionPins(answer));
  const part = shown.find(pin => pin.id === partId);
  // A part the place does not hold is dropped from the address, and the place is framed.
  const isPart = part !== undefined;
  const ground = part ? answer.partGrounds?.[part.id] : answer.ground;
  if (ground) return { box: ground.extent, maxZoom: Math.max(ground.shape_min_zoom, SEVERAL), isPart };
  const pins = part ? [part] : shown;
  const focus = focusFromGeoJson({ type: 'MultiPoint', coordinates: pins.map(pin => [pin.longitude, pin.latitude]) });
  return focus && { box: focus.bbox, maxZoom: pins.length === 1 ? ONE_PLACE : SEVERAL, isPart };
}

/**
 * The place the address named as the map's page opened. Undefined while where it stands is being
 * read, a small read of its own that is back long before the region's list; null where the address
 * names none, or where the read failed or found no point, and the map opens on the region.
 */
export function useOpeningPlace(): OpeningPlace | null | undefined {
  const { address } = useAppAddress();
  const [named, setNamed] = useState(address);
  // The address may be read a moment after the page; what it says after that is the reader's own step.
  if (named === null && address !== null) setNamed(address);
  const placeId = named?.experienceId ?? null;
  const regionId = named?.regionId ?? null;
  const { data, isPending } = useQuery({
    queryKey: queryKeys.experience.locationsIn(placeId ?? 0, regionId),
    queryFn: () => fetchExperienceLocations(placeId!, regionId!),
    enabled: placeId !== null && regionId !== null,
    staleTime: 300_000,
  });
  if (placeId === null || regionId === null) return null;
  if (isPending) return undefined;
  const partId = named?.pointId ?? null;
  const frame = data && placeFrame(data, partId);
  return frame ? { regionId, placeId, partId, ...frame } : null;
}

/**
 * What the map is built on, once it may be: the place the page was opened on, or null for the
 * region or the world. Undefined until then. It stays as it was at the start: a place whose read
 * ends after the deadline is flown to instead.
 */
export function useMapStart(isRegionReady: boolean, regionId: number | null): OpeningPlace | null | undefined {
  const place = useOpeningPlace();
  const { address } = useAppAddress();
  const mayStart = useAfterPaint(isRegionReady && place !== undefined, MAP_START_DEADLINE_MS);
  const [builtOn, setBuiltOn] = useState<OpeningPlace | null>();
  if (mayStart && builtOn === undefined) {
    // Its card may have been closed, or its part changed, while the place was read.
    setBuiltOn(place?.regionId === regionId && isOpenAt(place, address) ? place : null);
  }
  return builtOn;
}

/**
 * Whether the place the map was built on is still the one open, and, from the load of the map until it
 * is closed or left, what the pins are told of it (`OpenedOn`). A reader may close it before the map has
 * loaded, or come back to it by Back: the map then frames the region, or flies, as it does for any other.
 */
export function useOpenedOn(builtOn: OpeningPlace | null | undefined, region: { id: number; landBbox?: FocusBbox; focusBbox?: FocusBbox | null } | null) {
  const { address } = useAppAddress();
  const isOnPlace = builtOn != null && builtOn.regionId === region?.id && isOpenAt(builtOn, address);
  const placeId = isOnPlace ? builtOn.placeId : null;
  const partId = isOnPlace ? builtOn.partId : null;
  const isPart = isOnPlace && builtOn.isPart;
  const [openedOn, setOpenedOn] = useState<OpenedOn | null>(null);
  if (openedOn !== null && placeId === null) setOpenedOn(null);
  const box = openingBox(region);
  const noteLoad = useCallback((map: maplibregl.Map | undefined) => {
    if (map && placeId !== null) setOpenedOn({ placeId, partId, isPart, region: regionView(map, box) });
  }, [placeId, partId, isPart, box]);
  return { isOnPlace, openedOn, noteLoad };
}
