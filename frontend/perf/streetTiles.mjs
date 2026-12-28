/**
 * The city the measured map draws near: streets and buildings of our own, in
 * the layers and classes OpenFreeMap's tiles have (`streetLayers`,
 * `src/constants/atlasStyle.ts`). No run asks that server (#2351), and the same
 * city stands under every run, so two runs draw the same.
 *
 * It is a plan of square blocks and nobody's real city: 256 blocks and 2,048
 * buildings a tile of zoom 13 and nearer, the avenues alone farther out.
 */
const EXTENT = 4096;
const BLOCK = 256;
const BUILDINGS_FROM = 13;
export const STREETS_TO = 14;

/** What a TileJSON says of these tiles, served from `address`. */
export function streetsTileJson(address) {
  return {
    tilejson: '3.0.0',
    tiles: [`${address}/{z}/{x}/{y}.pbf`],
    minzoom: 0,
    maxzoom: STREETS_TO,
    vector_layers: ['landuse', 'transportation', 'transportation_name', 'building'].map((id) => ({ id, fields: {} })),
  };
}

/** One tile as a Mapbox Vector Tile (version 2 of the specification). */
export function streetTile(z) {
  const isNear = z >= BUILDINGS_FROM;
  const layers = [
    layer('landuse', [polygon(0, 0, EXTENT, EXTENT, { class: 'residential' })]),
    layer('transportation', streets(isNear ? 1 : 4)),
  ];
  if (isNear) {
    layers.push(layer('building', buildings()));
    layers.push(layer('transportation_name', streets(4).map((street, at) => ({ ...street, tags: { ...street.tags, name: `Street ${at + 1}` } }))));
  }
  return Buffer.concat(layers.map((bytes) => field(3, bytes)));
}

/** The streets between the blocks, both ways, each `every`-th of them. */
function streets(every) {
  const lines = [];
  for (let at = 0; at < EXTENT; at += BLOCK * every) {
    const tags = { class: at % (BLOCK * 4) === 0 ? 'primary' : 'minor' };
    lines.push({ type: 2, tags, path: [[at, 0], [at, EXTENT]] }, { type: 2, tags, path: [[0, at], [EXTENT, at]] });
  }
  return lines;
}

/** Eight houses a block, two rows of four, each set back from its street. */
function buildings() {
  const houses = [];
  for (let x = 0; x < EXTENT; x += BLOCK / 4) {
    for (let y = 0; y < EXTENT; y += BLOCK / 2) houses.push(polygon(x + 8, y + 16, x + 56, y + 112, {}));
  }
  return houses;
}

function polygon(west, north, east, south, tags) {
  return { type: 3, tags, path: [[west, north], [east, north], [east, south], [west, south]] };
}

function layer(name, features) {
  const keys = [...new Set(features.flatMap(({ tags }) => Object.keys(tags)))];
  const values = [...new Set(features.flatMap(({ tags }) => Object.values(tags)))];
  const feature = ({ type, tags, path }) => Buffer.concat([
    field(2, packed(Object.entries(tags).flatMap(([key, value]) => [keys.indexOf(key), values.indexOf(value)]))),
    number(3, type),
    field(4, packed(geometry(path, type === 3))),
  ]);
  return Buffer.concat([
    number(15, 2),
    field(1, Buffer.from(name)),
    ...features.map((one) => field(2, feature(one))),
    ...keys.map((key) => field(3, Buffer.from(key))),
    ...values.map((value) => field(4, field(1, Buffer.from(value)))),
    number(5, EXTENT),
  ]);
}

/** The drawing commands of a path: move to its start, line to the rest, and close a ring. */
function geometry(path, isRing) {
  const steps = path.map(([x, y], at) => {
    const [fromX, fromY] = at === 0 ? [0, 0] : path[at - 1];
    return [zigzag(x - fromX), zigzag(y - fromY)];
  });
  const [start, ...rest] = steps;
  return [command(1, 1), ...start, command(2, rest.length), ...rest.flat(), ...(isRing ? [command(7, 1)] : [])];
}

const command = (id, count) => id + count * 8;
const zigzag = (value) => (value < 0 ? -value * 2 - 1 : value * 2);
const packed = (values) => Buffer.concat(values.map(varint));
const field = (id, bytes) => Buffer.concat([varint(id * 8 + 2), varint(bytes.length), bytes]);
const number = (id, value) => Buffer.concat([varint(id * 8), varint(value)]);

function varint(value) {
  const bytes = [];
  let left = value;
  while (left > 127) {
    bytes.push((left % 128) + 128);
    left = Math.floor(left / 128);
  }
  return Buffer.from([...bytes, left]);
}
