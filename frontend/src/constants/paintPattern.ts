import type { ExpressionSpecification } from 'maplibre-gl';

/**
 * MapLibre prepares a drawing program for every pattern of values a layer's paint takes from its features, over a
 * tenth of a second each without a video card while a page opens. So layers of one kind keep to one pattern (`docs/tech/maplibre-patterns.md` § A drawing program).
 */

/** One value for every feature, written as if each had its own, so that its layer shares a program with one where each has. */
export const ofEach = (value: string | number): ExpressionSpecification => ['case', ['has', 'name'], value, value] as ExpressionSpecification;

/** For a fill whose edge is a line of its own, or is not to be seen: a smoothed fill asks for a second program. */
export const BARE_EDGE = { 'fill-antialias': false } as const;
