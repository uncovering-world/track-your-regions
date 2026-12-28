import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { picture, widthAsked } from './outside.mjs';
import { streetsTileJson, streetTile } from './streetTiles.mjs';

describe('the pictures a run is given', () => {
  it.each([
    ['https://commons.wikimedia.org/wiki/Special:FilePath/Prado.jpg?width=500', 500],
    ['https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Prado.jpg/250px-Prado.jpg', 250],
    ['https://upload.wikimedia.org/wikipedia/commons/a/ab/Prado.jpg', 330],
  ])('are as wide as asked: %s', (url, width) => {
    expect(widthAsked(url)).toBe(width);
  });

  it('are whole PNG files', () => {
    const png = picture(40);
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([40, 30]);
    const at = png.indexOf('IDAT');
    expect(inflateSync(png.subarray(at + 4, at + 4 + png.readUInt32BE(at - 4)))).toHaveLength((40 * 3 + 1) * 30);
  });
});

describe('the streets a run is given', () => {
  const layersIn = (tile) => ['landuse', 'transportation', 'transportation_name', 'building'].filter((name) => tile.includes(Buffer.from([10, name.length, ...Buffer.from(name)])));

  it('have buildings and names from zoom 13 only, as the real tiles do', () => {
    expect(layersIn(streetTile(12))).toEqual(['landuse', 'transportation']);
    expect(layersIn(streetTile(13))).toEqual(['landuse', 'transportation', 'transportation_name', 'building']);
  });

  it('are asked for on this machine', () => {
    expect(streetsTileJson('http://127.0.0.1:4000')).toMatchObject({ tiles: ['http://127.0.0.1:4000/{z}/{x}/{y}.pbf'], maxzoom: 14 });
  });
});
