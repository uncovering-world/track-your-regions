/**
 * The words and the scale of a kind's rule drawn as tests (#2179): what each
 * test is called, where a figure stands on its strip, how a line is labelled,
 * and what the surroundings group's heading says.
 *
 * A strip runs from 0 to the best-known place it compares with by its signal
 * — the kind's in the world, or the best within the radius for a surroundings
 * test (#2783) — on a log scale, so a square 24,820 people read a year and the
 * Champs-Élysées' 758,432 both fit on one: a linear strip would put every
 * place but the top at its left end.
 */

import type { AdmissionFigures } from '../../../api/admissionFigures';

type World = NonNullable<AdmissionFigures['world']>;
type Nearby = NonNullable<AdmissionFigures['nearby']>;
export type TestSignal = World['tests'][number]['signal'];

/** What a test reads, as its row names it. */
export const TEST_NAMES: Record<TestSignal, string> = {
  editions: 'Wikipedia languages',
  readers: 'Readers a year',
  guides: 'Wikivoyage guides',
  venues: 'Cafés and restaurants around it',
};

/** The venues test along a street, which counts them per 100 m of its line. */
export const VENUES_ALONG = 'Cafés and restaurants per 100 m along it';

/**
 * A figure as the strip says it: whole numbers through the locale, a share of
 * a median (a guides line of 1.25, 4.3 cafés per 100 m) to two places at most.
 */
export function testFigure(value: number): string {
  return value.toLocaleString('en-US', { maximumFractionDigits: Number.isInteger(value) ? 0 : 2 });
}

/**
 * Where a figure stands on a strip whose far end is `top`, from 0 to 1, on a
 * log scale (`log(1 + x)`, so 0 sits at the left end). A figure past the top
 * stands at the end.
 */
export function stripPosition(value: number, top: number): number {
  if (top <= 0 || value <= 0) return 0;
  return Math.min(1, Math.log1p(value) / Math.log1p(top));
}

/**
 * The far end of a strip: the best-known place it compares with, or the
 * largest figure the strip draws where that is further (a line over every
 * place, a figure the best was read before) or where no best was recorded.
 */
export function stripTop(best: number | null, ...figures: (number | null)[]): number {
  return Math.max(best ?? 0, ...figures.map((figure) => figure ?? 0));
}

/** How many places stood around it, of every kind the tier compares, in words: "3 places", "1 place". */
function placesAround(neighbours: number | null): string {
  if (neighbours === null) return 'Too few places';
  return `${testFigure(neighbours)} ${neighbours === 1 ? 'place' : 'places'}`;
}

/** The tests' narrow layout: a container query on the card, so a phone and a narrow pane alike stack it. */
export const NARROW = '@container (max-width: 560px)';

/** The surroundings group's heading: what it compared the place against, or why it did not. */
export function nearbyHeading(nearby: Nearby): string {
  if (nearby.read === 'notNeeded') return 'Fame nearby: not needed for this decision';
  if (nearby.read === 'unread') return 'Fame nearby: not read for this place';
  const radius = nearby.radiusKm ?? 150;
  if (nearby.tooFew !== null) {
    return `Fame nearby: ${placesAround(nearby.neighbours)} within ${radius} km, fewer than the ${testFigure(nearby.tooFew)} it compares against`;
  }
  if (nearby.minimums.some(test => test.result === 'failed')) {
    return 'Fame nearby: not compared, it is under the least every place needs';
  }
  return nearby.best === null
    ? `Fame nearby, against the best places within ${radius} km`
    : `Fame nearby, against the ${testFigure(nearby.best)} best places within ${radius} km`;
}

/** What a world test that passed says of the place, with no figure: the figure is on its strip below. */
const WORLD_CLAIMS: Partial<Record<TestSignal, string>> = {
  editions: 'Known worldwide: written about in enough Wikipedia languages.',
  readers: 'Known worldwide: enough people read about it.',
};

/**
 * Whether the place passes the world tier: its editions or its readers over
 * their bars, or a guide's or a list's mark with the readers it opens.
 */
export function overTheWorldLine(figures: AdmissionFigures): boolean {
  const { world } = figures;
  return world !== null && (world.tests.some((test) => test.passed) || world.named.passed);
}

/**
 * Why the world's tests let a place in, in a curator's words (#2184): the
 * first test it passed, one line and no figure, since the strips under it
 * carry the figures. Its Wikipedia languages decide before its readers, and a
 * guide's or a list's mark, with the readers it opens, after both. Null where
 * it passed none, or no run read the world's tests.
 */
export function worldClaim(figures: AdmissionFigures): string | null {
  const { world } = figures;
  if (world === null) return null;
  for (const test of world.tests) {
    const words = test.passed ? WORLD_CLAIMS[test.signal] : undefined;
    if (words) return words;
  }
  return world.named.passed ? 'Known worldwide: a travel guide or a list names it.' : null;
}

/**
 * Whether the figures hold a test to show: the world tier's, or the
 * surroundings tier's as read. A place neither tier read is its claim alone,
 * never a row that says only that nothing was read.
 */
export function hasTests(figures: AdmissionFigures | undefined): figures is AdmissionFigures {
  return figures !== undefined && (figures.world !== null || figures.nearby?.read === 'read');
}
