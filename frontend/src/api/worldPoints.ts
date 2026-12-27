/**
 * The catalogue's places across the whole world, as the map's source (#910).
 *
 * Two reads and one build. The reads are the endpoint's two tiers — coordinates
 * for the heat below the marker band, a pin's identity and name above it — and
 * the build is the only place the columnar answer becomes the FeatureCollection
 * MapLibre wants.
 *
 * **Why columnar on the wire and GeoJSON only here.** Measured over the
 * development catalogue on 2026-09-16 with brotli: the same values as GeoJSON are 267 kB and
 * as arrays 125 kB, because a Feature repeats its own keys once per place. The
 * shape MapLibre needs is built once per read, in one pass, and handed to the
 * source by reference — never rebuilt in a render, which would re-parse the
 * whole collection on the GPU thread for nothing.
 */

import type { PointsDetail, WorldPointsResponse } from './client.generated';
import { getExperiencesPoints, type GetExperiencesPointsParams } from './client.generated';

// What the call answers is declared once, as a backend schema (ADR-0066), and
// generated into `client.generated.ts`. Passed on from here.
export type { PointsDetail, WorldPointsResponse } from './client.generated';

/** A box as the endpoint spells it. */
export interface PointsBox {
  west: number;
  south: number;
  east: number;
  north: number;
}

export interface WorldPointsQuery {
  kindId: number | null;
  detail: PointsDetail;
  box: PointsBox | null;
}

/** What a pin carries into the hover, its card and the address. */
export interface WorldPointProperties {
  /** The place the pin is (`placeId`), under the name hover and selection key a drawn pin by. */
  locationId: number;
  experienceId: number;
  name: string | null;
  experienceName: string;
  kindId: number | null;
  type: string | null;
  color: string;
  /** Whether the source placed the point only roughly (#1912), drawn as a ring. */
  approximate?: boolean;
  /** One of the casts of a work, called by the work; absent on any other pin. */
  isCast?: boolean;
  /**
   * Every kind of a place in more than one, comma-joined: a feature's property
   * comes back from `queryRenderedFeatures` as a scalar, so a list travels as
   * text (#1262). Absent for a place in one kind.
   */
  kindIds?: string;
  /**
   * How many places an overview point stands for: the overview answers one
   * point per cell of a grid (#3100), and the heat weighs it by this
   * (`worldHeatmapLayer`). Absent on a pin, which is one place.
   */
  w?: number;
}

/** One point's kinds as the answer carries them: every kind of a place in more than one, else null. */
export type WorldPointKinds = NonNullable<WorldPointsResponse['kinds']>[number];

/**
 * Whether a feature of this source is a pin that can answer a pointer.
 *
 * **One predicate because it is one rule asked in two places**, and they are
 * two places that never import each other: `useMapInteractions` decides whether
 * a gesture belongs to the world layer rather than to the region under it, and
 * `useWorldPointInteractions` decides whether it can build a card from the
 * feature. If those two ever disagree the gesture is claimed by the side that
 * cannot answer it, and the pin becomes a dead click that also blocks the
 * region — which is precisely what happened while the question was spelled
 * twice.
 *
 * What makes a feature answerable is identity, and identity is what the
 * **markers** tier adds: below the marker band a point is a cell of a grid
 * carrying its weight and nothing else (`worldPointsCollection` gives it `w`
 * alone), which is what keeps the first screen small. So only a marker read
 * draws pins, capped or not, and an overview point answers nothing — the same
 * as the heat it feeds.
 */
export function isAnswerablePin(
  properties: Partial<WorldPointProperties> | null | undefined,
): boolean {
  return properties?.experienceId != null;
}

export function worldPointsParams(query: WorldPointsQuery): GetExperiencesPointsParams {
  // In this order, and a default left out: the generated call writes the
  // entries as they stand and skips an undefined one.
  const box = query.box;
  return {
    detail: query.detail,
    kindId: query.kindId ?? undefined,
    bbox: box ? [box.west, box.south, box.east, box.north].join(',') : undefined,
  };
}

export async function fetchWorldPoints(query: WorldPointsQuery): Promise<WorldPointsResponse> {
  return getExperiencesPoints(worldPointsParams(query));
}

/**
 * The answer as a FeatureCollection, built in one pass.
 *
 * `id` is the place's own id, set at the top of the feature as well as in its
 * properties. Nothing in this layer reads it today — the hover ring is drawn
 * into a source of its own from the point's coordinates (`buildPointHoverData`),
 * so no feature state is involved — and it is set anyway because that is the
 * only place MapLibre would look if any ever were: `['feature-state', …]` is
 * keyed on `feature.id` and never on a property. The place's id rather than the
 * object's, for the reason `discover/discoverMapLayers.ts` records about
 * `promoteId`: an object's id repeats across every place of a serial site, and
 * one feature-state write against it would highlight all of them.
 *
 * There is no id at the overview and no hover either — the heat is not a thing
 * a pointer can be over.
 *
 * An overview feature carries only its weight (`w`), how many places its cell
 * stands for: a site counts once, shared over its parts that are no places of a
 * kind of their own. Names and identity are populated only for the markers tier.
 *
 * `colorOf` gives a pin its colour by its place: green where the traveller has been.
 */
export function worldPointsCollection(
  answer: WorldPointsResponse,
  colorOf: (placeId: number) => string,
): GeoJSON.FeatureCollection<GeoJSON.Point, Partial<WorldPointProperties>> {
  const { count, lng, lat, weight } = answer;
  // An overview point's only property: how many places its cell stands for (#3100).
  const weighed = (index: number): Partial<WorldPointProperties> => (weight ? { w: weight[index] } : {});
  const casts = new Set(answer.casts);
  const features = new Array<GeoJSON.Feature<GeoJSON.Point, Partial<WorldPointProperties>>>(count);
  const labelled = answer.detail === 'markers' && answer.placeId !== undefined;
  for (let index = 0; index < count; index += 1) {
    const geometry: GeoJSON.Point = { type: 'Point', coordinates: [lng[index], lat[index]] };
    const kinds = answer.kinds?.[index] ?? null;
    features[index] = labelled
      ? {
        type: 'Feature',
        id: answer.placeId![index],
        geometry,
        properties: {
          locationId: answer.placeId![index],
          experienceId: answer.experienceId![index],
          name: answer.name![index],
          experienceName: answer.experienceName![index],
          kindId: answer.kindId![index],
          type: answer.type![index],
          color: colorOf(answer.placeId![index]),
          // The scene's pin paint reads it: a ring for a point placed only roughly (#1912).
          approximate: answer.approximate?.[index] === true,
          ...(casts.has(answer.placeId![index]) ? { isCast: true } : {}),
          ...(kinds ? { kindIds: kinds.map(kind => kind.kindId).join(',') } : {}),
        },
      }
      : { type: 'Feature', geometry, properties: weighed(index) };
  }
  return { type: 'FeatureCollection', features };
}
