/**
 * A site's other places on a curator's map (#1342, #3264): each a grey dot
 * with its name beside it, or its reference where the source names it none —
 * present, named, and plainly not the question. Drawn but never framed: a far
 * neighbour in the frame pushes the question to the map's edge, and a curator
 * who wants the neighbours zooms out to them.
 *
 * The one drawing of them, on the component-items card's map
 * (`ComponentItemsMap`), where they stand around a component and its
 * candidate, and on the near-places card's (`PointPreviewDialog`'s
 * `sitePlaces`), where they stand around a group one place of which is a
 * component: whether another component stands near Pinnacle Point is what
 * tells the component from a different place beside it.
 */

import { Box } from '@mui/material';
import { Marker } from 'react-map-gl/maplibre';

/** The grey a site's other places wear: beside a basemap's and a pin's colours, plainly not the question. */
export const SITE_PLACE_COLOUR = '#9E9E9E';

/** One of a site's places, as the review queue reads it (`SitePoint`). */
export interface SitePlace {
  placeId: number;
  name: string | null;
  ref: string | null;
  latitude: number | null;
  longitude: number | null;
}

type Placed = SitePlace & { latitude: number; longitude: number };

/**
 * The places drawn: each one with a coordinate, once, and none of `except`
 * (the places the map draws as its question).
 */
export function sitePlacesDrawn(places: readonly SitePlace[], except: readonly number[] = []): Placed[] {
  const seen = new Set(except);
  return places.filter((place): place is Placed => {
    if (seen.has(place.placeId) || place.latitude == null || place.longitude == null) return false;
    seen.add(place.placeId);
    return true;
  });
}

/** A grey dot with the place's name — or its reference where the source names it none — beside it. */
export function SitePlacePin({ name }: { name: string | null }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, pointerEvents: 'none' }}>
      <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: SITE_PLACE_COLOUR, border: '2px solid #fff', flexShrink: 0 }} />
      {name && (
        <Box component="span" sx={{ fontSize: 11, color: '#424242', textShadow: '0 0 3px #fff, 0 0 3px #fff', whiteSpace: 'nowrap' }}>
          {name}
        </Box>
      )}
    </Box>
  );
}

/**
 * `sitePlacesDrawn`'s places by point: places on one point are one dot, named
 * by each in turn ("Moone High Cross, Castledermot"), so no label is drawn
 * over another.
 */
export function sitePlacePoints(places: readonly SitePlace[], except?: readonly number[]) {
  const points = new Map<string, { key: number; latitude: number; longitude: number; names: string[] }>();
  for (const place of sitePlacesDrawn(places, except)) {
    const at = `${place.latitude},${place.longitude}`;
    const point = points.get(at) ?? { key: place.placeId, latitude: place.latitude, longitude: place.longitude, names: [] };
    const name = place.name ?? place.ref;
    if (name) point.names.push(name);
    points.set(at, point);
  }
  return [...points.values()].map(({ names, ...point }) => ({ ...point, name: names.length > 0 ? names.join(', ') : null }));
}

/** The site's other places on the map, inside a react-map-gl map: a `SitePlacePin` on each of `sitePlacePoints`. */
export function SitePlacePins({ places, except }: { places: readonly SitePlace[]; except?: readonly number[] }) {
  return (
    <>
      {sitePlacePoints(places, except).map(point => (
        <Marker key={point.key} latitude={point.latitude} longitude={point.longitude} anchor="left" offset={[-5, 0]}>
          <SitePlacePin name={point.name} />
        </Marker>
      ))}
    </>
  );
}

/** What the grey dot is, in a legend or under a map. */
export function SitePlacesKey({ label = 'the site’s other places' }: { label?: string }) {
  return <Box><Box component="span" sx={{ color: SITE_PLACE_COLOUR, fontWeight: 700 }}>●</Box> {label}</Box>;
}
