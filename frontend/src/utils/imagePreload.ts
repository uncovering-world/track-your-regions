/**
 * Fetching a card's picture before the card is asked for.
 *
 * An expanded card reserves 250 px for its picture, which is only honest once the
 * bytes are here: a picture that arrives after the card has opened grows a row
 * whose height is measured, and that moves every row below it. Measured on a
 * live card, the picture landed 1.3 s after the click and shifted the list by
 * 250 px — long after the reader had started reading.
 *
 * Hovering a row is the one thing that reliably happens before opening it, so
 * that is when the fetch starts. By the click the bytes are usually in the
 * browser's cache, which takes the picture out of the wait — the card still waits
 * for its two queries, which are deliberately not warmed (`experienceCardQueries`
 * says why), so this shortens the wait rather than removing it.
 *
 * Two things this deliberately does not do. It does not preload every row in the
 * window: every picture is a Commons file served by Wikimedia's own CDN (ADR-0043,
 * #557), and spraying requests while a reader scrolls past 467 rows spends
 * someone else's bandwidth on pictures nobody opened. And it does not retry: a
 * url that failed once stays failed for the session, because the only thing a
 * retry buys is a second chance to move the list.
 *
 * Nothing else preloads pictures — `useExperienceContext` deliberately does not:
 * one `new Image()` per experience the moment a region is explored is hundreds
 * of requests for Europe, and of the *original* url rather than the thumbnail
 * any view renders, so none of those bytes are ever displayed.
 */

import { extractImageUrl, toThumbnailUrl } from './imageUrl';

/** The width the open place asks Wikimedia's CDN for, through `Special:FilePath?width=`. */
const CARD_IMAGE_WIDTH = 960;

/**
 * The url the open place renders — and therefore the only one worth fetching
 * early. Defined here so the tile that preloads and the page that draws cannot
 * drift onto different widths, which would preload one file and render another.
 */
export function cardImageUrl(rawImageUrl: string | null | undefined): string {
  const url = extractImageUrl(rawImageUrl ?? null);
  return url ? toThumbnailUrl(url, CARD_IMAGE_WIDTH) : '';
}

/** Fire-and-forget preload of a card's picture, straight from the raw field. */
export function preloadCardImage(rawImageUrl: string | null | undefined): void {
  const url = cardImageUrl(rawImageUrl);
  if (url) void preloadImage(url);
}

const loaded = new Map<string, PictureSize>();
const failed = new Set<string>();
const inFlight = new Map<string, Promise<boolean>>();

/** How wide and how high a picture is, in its own pixels. */
export interface PictureSize { width: number; height: number }

/**
 * The size of a picture whose bytes are already here, so a card can give it its room now. The room is still
 * needed: an `img` drawn from the cache has no height until the browser has decoded it, a frame or more later.
 */
export function preloadedSize(url: string): PictureSize | undefined {
  return loaded.get(url);
}

/**
 * True when this url's answer is known, refusal included — which is what a card
 * deciding whether it can open needs, as opposed to one deciding whether to draw
 * a picture. A refusal is an answer too — four of these urls in five were one,
 * until ADR-0043 replaced the portal's photographs with Commons files (#557) —
 * and under windowing a row is mounted afresh every time a reader scrolls back
 * to it; treating a known
 * refusal as pending would close such a card for a commit, let its collapsed height
 * be measured, and move every row below it twice on the way back.
 */
export function isImageSettled(url: string): boolean {
  return loaded.has(url) || failed.has(url);
}

/**
 * Starts fetching, or joins a fetch already running, and resolves with whether
 * the picture can be shown. Safe to call on every hover: the answer for a url is
 * remembered, so the second call costs nothing.
 */
export function preloadImage(url: string): Promise<boolean> {
  if (!url) return Promise.resolve(false);
  if (loaded.has(url)) return Promise.resolve(true);
  if (failed.has(url)) return Promise.resolve(false);

  const existing = inFlight.get(url);
  if (existing) return existing;

  const request = new Promise<boolean>((resolve) => {
    const probe = new Image();
    probe.onload = () => {
      loaded.set(url, { width: probe.naturalWidth, height: probe.naturalHeight });
      inFlight.delete(url);
      resolve(true);
    };
    probe.onerror = () => {
      failed.add(url);
      inFlight.delete(url);
      resolve(false);
    };
    probe.src = url;
  });
  inFlight.set(url, request);
  return request;
}
