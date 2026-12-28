/**
 * The basemap as MapLibre takes it (ADR-0343). A map names `BASEMAP_STYLE`, an address of our own
 * scheme, and the style behind it is fetched here, once for all maps.
 *
 * It is not handed over as its real address because MapLibre has no style at all when that address
 * does not answer: no layer can be added and `load` never fires, so a curator's pins and shapes would
 * be missing along with the streets. Answered here, a style always arrives, the plain ground at worst.
 */

import { addProtocol, type StyleSpecification } from 'maplibre-gl';
import { BASEMAP_ATTRIBUTION, BASEMAP_STYLE_URL, PLAIN_MAP_STYLE } from '../constants/mapStyles';

const SCHEME = 'basemap';

/** The `style` of every map drawn on the basemap. */
export const BASEMAP_STYLE = `${SCHEME}://style`;

/** How long a map waits for the basemap before it is drawn on the plain ground. */
export const ANSWER_WITHIN_MS = 5_000;
/** How long the maps opened after a failure go without asking again, so each does not wait in turn. */
export const ASK_AGAIN_AFTER_MS = 60_000;

/** The source types whose `attribution` MapLibre's corner shows. */
const CREDITED = new Set(['vector', 'raster', 'raster-dem', 'geojson']);

/** The style with the setting's credit on its sources, in place of the wording each came with. */
function credited(style: StyleSpecification): StyleSpecification {
  if (!BASEMAP_ATTRIBUTION) return style;
  const sources = Object.entries(style.sources).map(([id, source]) =>
    [id, CREDITED.has(source.type) ? { ...source, attribution: BASEMAP_ATTRIBUTION } : source]);
  return { ...style, sources: Object.fromEntries(sources) };
}

async function fetchStyle(): Promise<StyleSpecification> {
  const response = await fetch(BASEMAP_STYLE_URL, { signal: AbortSignal.timeout(ANSWER_WITHIN_MS) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const style = await response.json() as StyleSpecification | null;
  if (style?.version !== 8 || !style.sources || !Array.isArray(style.layers)) throw new Error('the answer is not a map style');
  return credited(style);
}

let asked: Promise<StyleSpecification> | null = null;

/** The basemap's style, or the plain ground where it does not answer. */
function basemapStyle(): Promise<StyleSpecification> {
  asked ??= fetchStyle().catch((error: unknown) => {
    console.warn('The basemap did not answer; maps are drawn on a plain ground:', BASEMAP_STYLE_URL, error);
    setTimeout(() => { asked = null; }, ASK_AGAIN_AFTER_MS);
    return PLAIN_MAP_STYLE;
  });
  return asked;
}

addProtocol(SCHEME, async (_request, { signal }) => {
  const style = await basemapStyle();
  // A map closed meanwhile, or switched to the satellite view, no longer wants it.
  signal.throwIfAborted();
  return { data: structuredClone(style) };
});
