import type { MarkerData } from './buildMarkers';

/** Fewer pins than this stay apart on their own, so every one is drawn at full size. */
const CROWD = 100;

/** The nearest two leading pins stand, as a share of the side of the ground the pins cover. */
const APART = 1 / 18;

/**
 * Which pins of a crowded region are drawn at full size over a country: the best known of each
 * neighbourhood. Taken in the list's order, a pin leads unless one that leads already stands close,
 * so Italy opens on Rome, Milan and Pompeii and Sardinia still has its own. The rest are specks
 * until the map comes closer (`sceneMarkerLayer`). Undefined where no pin has to give way.
 */
export function leadingPins(pins: readonly MarkerData[], bestFirst: readonly { id: number }[]): ReadonlySet<string> | undefined {
  if (pins.length <= CROWD) return undefined;
  const rank = new Map(bestFirst.map((place, index) => [place.id, index]));
  const rankOf = (pin: MarkerData) => Math.min(...pin.experienceIds.map(id => rank.get(id) ?? Infinity));
  const ranked = pins.map(pin => ({ pin, at: rankOf(pin) })).filter(({ at }) => at < Infinity).sort((a, b) => a.at - b.at);

  // Distances on the ground as the map draws it there: a degree of longitude narrows towards the poles,
  // and two longitudes are apart the short way round, so Fiji's islands stay side by side across the antimeridian.
  const middle = pins.reduce((sum, pin) => sum + pin.latitude, 0) / pins.length;
  const narrow = Math.cos((middle * Math.PI) / 180);
  const eastOf = (from: MarkerData, pin: MarkerData) => (((pin.longitude - from.longitude + 540) % 360) - 180) * narrow;
  const lat = pins.map(pin => pin.latitude);
  const lng = pins.map(pin => eastOf(pins[0], pin));
  const spans = [Math.max(...lat) - Math.min(...lat), Math.max(...lng) - Math.min(...lng)];
  // Places strung along one street cover no ground at all, so a strip counts as a tenth of its length wide.
  const long = Math.max(...spans);
  const apart = Math.sqrt(long * Math.max(Math.min(...spans), long / 10)) * APART;

  const leading: MarkerData[] = [];
  for (const { pin } of ranked) {
    const clear = leading.every((held) => {
      const gap = Math.hypot(eastOf(held, pin), held.latitude - pin.latitude);
      return gap > 0 && gap >= apart;
    });
    if (clear) leading.push(pin);
  }
  return new Set(leading.map(pin => pin.id));
}
