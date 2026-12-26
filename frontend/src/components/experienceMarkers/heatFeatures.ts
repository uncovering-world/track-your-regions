/**
 * The points a region's heat is counted from.
 *
 * Every place weighs one, however many pins it has: a pin weighs its share of
 * the place. The Roman frontier on the Rhine is hundreds of towers and one
 * visit, and counted by its towers it was the densest spot of Europe.
 *
 * A list too long to be read whole leaves the region's lesser places without a
 * row, though their points are read (#3658). They count too, or the heat would
 * say "nothing here" of the land the list leaves out. Only while nothing is
 * narrowed: of a place without a row nobody knows whether it passes. And only
 * where the list is cut: elsewhere a place without a row is one the list
 * leaves out on purpose, a crowded city's or one no longer there. A part of a
 * listed site that is such a place counts as itself, not in the site's share,
 * as it does once its row is here.
 */

import type { ExperienceLocation } from '../../api/experiences';
import { representablePlaces, type MarkerData } from './buildMarkers';

type Pin = Pick<ExperienceLocation, 'longitude' | 'latitude'>;
type DrawnPin = Pick<MarkerData, 'experienceId' | 'locationId' | 'longitude' | 'latitude'>;

function pinsByPlace(markers: readonly DrawnPin[]): Map<number, Pin[]> {
  const places = new Map<number, Pin[]>();
  for (const marker of markers) {
    const pins = places.get(marker.experienceId);
    if (pins) pins.push(marker);
    else places.set(marker.experienceId, [marker]);
  }
  return places;
}

export function heatFeatures({ markers, points, hasRow, restCounts }: {
  /** The pins the map draws, as the reader narrowed them. */
  markers: readonly DrawnPin[];
  /** The points of every place of the region, by the place. */
  points: Readonly<Record<number, ExperienceLocation[]>>;
  hasRow: (experienceId: number) => boolean;
  /** Whether the places without a row count: the list is cut, and nothing is narrowed. */
  restCounts: boolean;
}): GeoJSON.FeatureCollection {
  const countsAlone = (id: number) => restCounts && id in points && !hasRow(id);
  const places = pinsByPlace(markers.filter(({ experienceId, locationId }) =>
    locationId === null || locationId === experienceId || !countsAlone(locationId)));
  if (restCounts) {
    for (const [key, locations] of Object.entries(points)) {
      const id = Number(key);
      if (countsAlone(id)) places.set(id, representablePlaces(locations));
    }
  }
  const features: GeoJSON.Feature[] = [];
  for (const pins of places.values()) {
    const properties = { w: 1 / pins.length };
    for (const { longitude, latitude } of pins) {
      features.push({ type: 'Feature', properties, geometry: { type: 'Point', coordinates: [longitude, latitude] } });
    }
  }
  return { type: 'FeatureCollection', features };
}
