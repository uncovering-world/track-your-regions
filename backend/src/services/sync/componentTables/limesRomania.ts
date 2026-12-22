/**
 * Romania's table of the components of Frontiers of the Roman Empire – Dacia
 * (1718), as the National Limes Programme publishes it (#3110,
 * `docs/sources/heritage/ro-limes-romania.md`): one page, one HTML table of
 * rows under sector headings. Each row gives its number in its sector, the
 * component's name, its central point in a map link and, on most rows, its
 * code in RAN, the national archaeological register. It names no World
 * Heritage reference, so its rows are matched by name and order.
 *
 * Read once per pass of *Find component items*, after the host's `robots.txt`,
 * with the runs' User-Agent, and kept only for the pass.
 */

import { userAgent } from '../../../config/userAgent.js';
import { ANSWER_MEGABYTES, OutsideAnswerError, readTextAnswer } from '../../outsideAnswer.js';
import { assertRobotsAllow } from '../../robots/robotsSignals.js';
import { decodeHtmlEntities } from '../../wikivoyageExtract/htmlEntities.js';
import type { TableRow } from './matchRows.js';

/** The page that holds the table. */
export const LIMES_ROMANIA_URL = 'https://www.limesromania.ro/ro/articole/situri-arheologice/';

const SERVICE = 'Limes Romania';

/** A RAN record's own page, built from its code. */
const RAN_RECORD = 'https://ran.cimec.ro/sel.asp?codran=';

/** How long the page may take: one page of about 160 kB. */
const READ_TIMEOUT_MS = 30_000;

/**
 * A cell's text: its tags dropped, its character references read, its spaces folded. An angle
 * bracket a reference spells out is dropped too, so the text holds no markup whatever the page
 * escaped; no component's name has one.
 */
function cellText(cell: string): string {
  let text = cell;
  let before: string;
  do {
    before = text;
    text = text.replace(/<[^<>]*>/g, '');
  } while (text !== before);
  return decodeHtmlEntities(text).replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
}

/** The point a row's map link asks for (`query=44.77,21.57`), where it is one on the globe. */
function pointOf(row: string): TableRow['point'] {
  const query = /query=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/.exec(row);
  if (!query) return null;
  const latitude = Number(query[1]);
  const longitude = Number(query[2]);
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return { latitude, longitude };
}

/** The rows of the page's table; a sector's heading row is not one. */
export function parseLimesRomania(page: string): TableRow[] {
  const body = /<tbody>([\s\S]*?)<\/tbody>/i.exec(page)?.[1] ?? '';
  const rows: TableRow[] = [];
  for (const [, row] of body.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map(([, cell]) => cellText(cell));
    const [id, name] = cells;
    if (!id || !name || !/^\d+(\.\d+)+$/.test(id)) continue;
    const code = /codran=([\d.]+)/.exec(row)?.[1] ?? null;
    rows.push({
      id,
      componentRef: null,
      name,
      code,
      point: pointOf(row),
      href: code === null ? LIMES_ROMANIA_URL : RAN_RECORD + code,
    });
  }
  return rows;
}

/**
 * The table as the page stands now. A page no row is read from has changed its
 * form: that is a failed read, not a table that lists nothing.
 */
export async function readLimesRomania(): Promise<TableRow[]> {
  // A matched row's name and point go into Jev's question about the hint.
  await assertRobotsAllow(LIMES_ROMANIA_URL, { modelInput: true });
  const response = await fetch(LIMES_ROMANIA_URL, {
    headers: { 'User-Agent': userAgent({ bot: true }) },
    signal: AbortSignal.timeout(READ_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`${LIMES_ROMANIA_URL} answered ${response.status}`);
  const rows = parseLimesRomania(await readTextAnswer(response, { service: SERVICE, megabytes: ANSWER_MEGABYTES.limesRomania }));
  if (rows.length === 0) throw new OutsideAnswerError(SERVICE, 'shape', 'a page without the table its reader knows');
  return rows;
}
