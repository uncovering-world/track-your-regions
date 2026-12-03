/**
 * The outlines and lines of a region's places in the view a map is drawing
 * (ADR-0241), read as the map comes to rest.
 *
 * Both experience maps draw their grounds from it, Map mode's and Discover's,
 * with the `includeChildren` of the points read they draw pins from, so a place
 * is drawn as its ground over the same set its pins come from. The region's
 * points read keeps where each ground stands and from which zoom it is drawn;
 * this brings the outline or line itself, for the grounds drawn at the zoom in
 * view only, so what a reader loads for them follows the screen rather than
 * the region's catalogue.
 *
 * Asked on `moveend`, after a short wait so a run of moves asks once, and held
 * as the snapped question (`groundsView.ts`), which is the cache key: a pan or
 * a zoom inside the box read and its whole zoom asks nothing
 * (`heldQuestionCovers`), and coming back to a view asked before is answered
 * from the cache. The previous answer stays drawn while the next is in
 * flight, and a place whose outline has not arrived keeps its pin.
 */

import { useEffect, useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type * as maplibregl from 'maplibre-gl';
import { fetchRegionGrounds, type GroundShape, type GroundsQuery } from '../api/experiences';
import { queryKeys } from '../api/queryKeys';
import { questionForView } from '../components/experienceMarkers/groundsView';
import type { ViewportBounds } from '../components/experienceMarkers/worldPointsView';

/** How long the map rests before its view is read: a fling's several `moveend`s ask once. */
export const GROUNDS_SETTLE_MS = 150;

const NO_SHAPES: Readonly<Record<number, GroundShape>> = {};

function boundsOf(map: maplibregl.Map): ViewportBounds {
  const bounds = map.getBounds();
  return { west: bounds.getWest(), south: bounds.getSouth(), east: bounds.getEast(), north: bounds.getNorth() };
}

export function useGroundsInView(
  map: maplibregl.Map | null | undefined,
  regionId: number | null,
  includeChildren: boolean,
): Readonly<Record<number, GroundShape>> {
  const [view, setView] = useState<GroundsQuery | null>(null);

  useEffect(() => {
    if (!map) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const sample = () => {
      const zoom = map.getZoom();
      const bounds = boundsOf(map);
      setView(current => questionForView(current, zoom, bounds));
    };
    const settle = () => {
      clearTimeout(timer);
      timer = setTimeout(sample, GROUNDS_SETTLE_MS);
    };
    sample();
    map.on('moveend', settle);
    return () => {
      clearTimeout(timer);
      map.off('moveend', settle);
    };
  }, [map]);

  return useGroundShapes(regionId, includeChildren, view);
}

/**
 * The outlines and lines a view asks for, by its snapped question: the map
 * reads them through the hook above, and the list asks the same question of
 * the view the map publishes, which the cache answers without a request
 * (#2782).
 */
export function useGroundShapes(
  regionId: number | null,
  includeChildren: boolean,
  view: GroundsQuery | null,
): Readonly<Record<number, GroundShape>> {
  const { data } = useQuery({
    queryKey: queryKeys.experiences.regionGrounds(regionId, includeChildren, view ?? { zoom: -1, box: { west: 0, south: 0, east: 0, north: 0 } }),
    queryFn: () => fetchRegionGrounds(regionId!, view!, { includeChildren }),
    enabled: regionId != null && view != null,
    placeholderData: keepPreviousData,
    staleTime: 300_000,
  });

  return useMemo(() => {
    if (!data) return NO_SHAPES;
    const shapes: Record<number, GroundShape> = {};
    for (const [key, shape] of Object.entries(data.shapesByExperience)) shapes[Number(key)] = shape;
    return shapes;
  }, [data]);
}
