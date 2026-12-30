/** Distances on the flat map of the whole world, whose side is 1, as every zoom draws it. */

export interface Spot { x: number; y: number }

export function onTheMap(longitude: number, latitude: number): Spot {
  const north = Math.asinh(Math.tan((latitude * Math.PI) / 180)) / Math.PI;
  return { x: (((longitude + 180) / 360) % 1 + 1) % 1, y: (1 - north) / 2 };
}

/** So many pixels of a zoom. */
export const pixelsAt = (zoom: number, pixels: number) => pixels / (512 * 2 ** zoom);

/** The short way round, so Fiji's islands stay side by side across the antimeridian. */
export function distance(a: Spot, b: Spot): number {
  const across = Math.abs(a.x - b.x);
  return Math.hypot(Math.min(across, 1 - across), a.y - b.y);
}

/** Things kept in squares of a side, so that what lies within it of a spot is found in the squares next to its own. */
export function squaresOf<T extends { spot: Spot }>(side: number) {
  const across = Math.max(1, Math.floor(1 / side));
  const squares = new Map<number, T[]>();
  const square = ({ x, y }: Spot, right = 0, down = 0) =>
    (Math.floor(y * across) + down) * across + ((Math.floor(x * across) + right + across) % across);
  // Where the whole world is a square or two across, the squares either side are one.
  const sideways = across < 3 ? [...Array(across).keys()] : [-1, 0, 1];
  return {
    put(thing: T) {
      const at = square(thing.spot);
      const held = squares.get(at);
      if (held) held.push(thing);
      else squares.set(at, [thing]);
    },
    within: (spot: Spot, far: number): T[] => [-1, 0, 1].flatMap(down => sideways.flatMap(right => squares.get(square(spot, right, down)) ?? []))
      .filter(thing => distance(thing.spot, spot) < far),
  };
}
