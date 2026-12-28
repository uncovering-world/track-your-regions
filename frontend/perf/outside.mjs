/**
 * Answers what a measured page asks of servers that are not ours: the streets
 * of the near map (OpenFreeMap) and the photographs (Wikimedia Commons). A run
 * scrolls past hundreds of photographs again and again, which nobody else's
 * server should pay for, and a slow answer of theirs would be read as ours.
 */
import http from 'node:http';
import { crc32, deflateSync } from 'node:zlib';
import { streetsTileJson, streetTile } from './streetTiles.mjs';

const STREETS_HOST = 'https://tiles.openfreemap.org/';
const PICTURE_HOSTS = ['https://commons.wikimedia.org/', 'https://upload.wikimedia.org/'];

/** Serves the drawn streets on a port of this machine; `close` ends it. */
export async function serveStreets() {
  const tiles = new Map();
  const server = http.createServer((request, response) => {
    const z = Number(request.url.split('/')[1]);
    if (!tiles.has(z)) tiles.set(z, streetTile(z));
    response.writeHead(200, { 'content-type': 'application/x-protobuf', 'access-control-allow-origin': '*' });
    response.end(tiles.get(z));
  });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  return { address: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

/** From here on the tab's requests to those servers are answered here and never leave the machine. */
export async function answerOutside(session, streetsAddress) {
  const tileJson = Buffer.from(JSON.stringify(streetsTileJson(streetsAddress)));
  session.on('Fetch.requestPaused', ({ requestId, request }) => {
    const isStreets = request.url.startsWith(STREETS_HOST);
    const [type, body] = isStreets ? ['application/json', tileJson] : ['image/png', picture(widthAsked(request.url))];
    session.send('Fetch.fulfillRequest', {
      requestId,
      responseCode: 200,
      responseHeaders: [
        { name: 'content-type', value: type },
        { name: 'access-control-allow-origin', value: '*' },
        { name: 'cache-control', value: 'max-age=3600' },
      ],
      body: body.toString('base64'),
      // The tab may have closed, or let the picture go, before its answer.
    }).catch(() => undefined);
  });
  await session.send('Fetch.enable', { patterns: [STREETS_HOST, ...PICTURE_HOSTS].map((host) => ({ urlPattern: `${host}*` })) });
}

/** The width a Commons address asks for, `?width=330` or `/330px-`, or that of a middling thumbnail. */
export function widthAsked(url) {
  const asked = /[?&]width=(\d{1,4})\b/.exec(url) ?? /\/(\d{1,4})px-/.exec(url);
  return Number(asked?.[1] ?? 330);
}

const pictures = new Map();

/** A picture of that width, four by three, that has to be decoded as a photograph has: every row differs. */
export function picture(width) {
  if (pictures.has(width)) return pictures.get(width);
  const height = Math.round((width * 3) / 4);
  const rows = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const start = y * (width * 3 + 1) + 1;
    for (let x = 0; x < width * 3; x += 1) rows[start + x] = (x * 7 + y * 13 + (x * y) % 29) % 256;
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  // Eight bits a channel, red, green and blue.
  header.set([8, 2], 8);
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0)),
  ]);
  pictures.set(width, png);
  return png;
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const sum = Buffer.alloc(4);
  sum.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, sum]);
}
