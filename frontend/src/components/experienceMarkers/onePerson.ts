/**
 * How the map looks while it shows one person's places together (#3462,
 * `useShownPerson`): their pins are larger (`sceneChosenLayers`) and everything
 * else of the places is paler, the heat, the towns' circles, the other pins,
 * outlines and lines. Paler and never hidden: MapLibre finds what is under the
 * pointer by its shape and not by its opacity, so a pale pin answers as before.
 *
 * The layers are the ones there are, with their opacity alone changed, and
 * nothing here knows whose places they are: `peopleOfSeveralPlaces` says that.
 */

import type { ExpressionSpecification } from 'maplibre-gl';
import { HOVERED } from './groundLayers';

/** What is left of an opacity. */
export const PALE = 0.35;

/** Of an outline or a line of the person's, and of one under the pointer, all of it. */
const OF_THE_REST: ExpressionSpecification = ['case', ['any', ['==', ['get', 'chosen'], true], HOVERED], 1, PALE];

const OPACITIES = {
  circle: ['circle-opacity', 'circle-stroke-opacity'],
  heatmap: ['heatmap-opacity'],
  fill: ['fill-opacity'],
  line: ['line-opacity'],
} as const;

/** A share of an opacity. One that goes by the zoom is taken a share of at each of its stops, since MapLibre reads the zoom at the top of an expression alone. */
function shareOf(opacity: unknown, share: number | ExpressionSpecification): unknown {
  if (typeof opacity === 'number' && typeof share === 'number') return opacity * share;
  if (Array.isArray(opacity) && opacity[0] === 'interpolate') return opacity.map((part, i) => (i >= 4 && i % 2 === 0 ? shareOf(part, share) : part));
  if (Array.isArray(opacity) && opacity[0] === 'step') return opacity.map((part, i) => (i >= 2 && i % 2 === 0 ? shareOf(part, share) : part));
  return ['*', share, opacity];
}

interface Paintable { type: keyof typeof OPACITIES | 'symbol'; paint?: object }

function withShare<T extends Paintable>(layer: T, share: number | ExpressionSpecification): T {
  if (layer.type === 'symbol') return layer;
  const paint = layer.paint as Record<string, unknown> | undefined;
  return { ...layer, paint: { ...paint, ...Object.fromEntries(OPACITIES[layer.type].map(key => [key, shareOf(paint?.[key] ?? 1, share)])) } };
}

/** A layer that holds none of the person's places, or only counts them: the whole of it is paler. */
export const paler = <T extends Paintable>(layer: T): T => withShare(layer, PALE);

/** A layer of outlines or lines, where each says whether it is the person's (`buildGroundFeatures`). */
export const palerButTheirs = <T extends Paintable>(layer: T): T => withShare(layer, OF_THE_REST);
