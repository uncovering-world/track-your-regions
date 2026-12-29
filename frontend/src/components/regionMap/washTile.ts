/**
 * The thin watercolour an atlas lays over a country, as a picture the map repeats: one pigment, never quite even,
 * so the relief shows through. The pigment pools in soft clouds, and the picture joins itself at its edges.
 */

const SIZE = 128;

/** Clouds of one size, `cells` of them along an edge: noise eased between the corners of a grid that wraps round. */
function clouds(cells: number, seed: number): (px: number, py: number) => number {
  const corner = (x: number, y: number) => {
    const n = Math.sin((x % cells) * 127.1 + (y % cells) * 311.7 + seed) * 43758.5453;
    return n - Math.floor(n);
  };
  const ease = (t: number) => t * t * (3 - 2 * t);
  return (px, py) => {
    const x = (px / SIZE) * cells;
    const y = (py / SIZE) * cells;
    const [i, j] = [Math.floor(x), Math.floor(y)];
    const [u, v] = [ease(x - i), ease(y - j)];
    const top = corner(i, j) * (1 - u) + corner(i + 1, j) * u;
    const under = corner(i, j + 1) * (1 - u) + corner(i + 1, j + 1) * u;
    return top * (1 - v) + under * v;
  };
}

/** The picture for one pigment, `#rrggbb`. How strongly it is laid on is the layer's own opacity. */
export function washTile(pigment: string): { width: number; height: number; data: Uint8ClampedArray } {
  const [red, green, blue] = [1, 3, 5].map((at) => parseInt(pigment.slice(at, at + 2), 16));
  const data = new Uint8ClampedArray(SIZE * SIZE * 4);
  const [broad, middling, grain] = [clouds(4, 1), clouds(11, 7), clouds(32, 3)];
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const pooled = 0.5 * broad(x, y) + 0.32 * middling(x, y) + 0.18 * grain(x, y);
      data.set([red, green, blue, Math.round(255 * (0.7 + 0.3 * pooled))], (y * SIZE + x) * 4);
    }
  }
  return { width: SIZE, height: SIZE, data };
}
