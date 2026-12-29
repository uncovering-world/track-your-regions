import { describe, expect, it } from 'vitest';
import { washTile } from './washTile';

describe('the watercolour of a visited region', () => {
  const { width, height, data } = washTile('#8f9669');
  const at = (x: number, y: number) => data[(y * width + x) * 4 + 3];

  it('is one pigment, laid unevenly', () => {
    expect([...data.slice(0, 3)]).toEqual([0x8f, 0x96, 0x69]);
    const depths = new Set(Array.from({ length: width * height }, (_, i) => data[i * 4 + 3]));
    expect(Math.min(...depths)).toBeGreaterThanOrEqual(178);
    expect(depths.size).toBeGreaterThan(20);
  });

  it('joins itself where it repeats', () => {
    for (let i = 0; i < width; i++) {
      expect(Math.abs(at(width - 1, i) - at(0, i))).toBeLessThan(16);
      expect(Math.abs(at(i, height - 1) - at(i, 0))).toBeLessThan(16);
    }
  });
});
