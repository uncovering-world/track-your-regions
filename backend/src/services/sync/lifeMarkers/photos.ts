/**
 * The photos of Wikimedia Commons taken beside a marker the map gives no words
 * of (ADR-0294), each with how it is filed: what `photoLives.ts` reads.
 *
 * No dump answers it (ADR-0294 decision 5), so it is asked live: one marker an
 * ask, one ask in five seconds, through the shared transport
 * (`askWikipediaOnce`), which holds the process's one Action API turn and waits
 * out a refusal. An answer is kept and asked again after 90 days, or once the
 * marker stands elsewhere, so a run that was stopped goes on where it was.
 *
 * **An answer that did not come is never "no photo".** The marker is then
 * missing from what this answers, which `choice.ts` reads as unread. After a
 * few failures in a row Commons is taken as down, and nothing more is asked.
 */

import { z } from 'zod/v4';
import { pagesAnswerSchema, type PageOf } from '../../actionApiAnswer.js';
import { WaitBudget, type SourceWait } from '../sourceRetry.js';
import { delay, WIKIDATA_USER_AGENT } from '../wikidataUtils.js';
import {
  askWikipediaOnce, CATEGORY_WAIT_BUDGET_MS, nextContinuation, pagesOf,
} from '../wikipediaCategories.js';
import type { AskedAt, MarkerPhoto, PhotoStore } from './photoStore.js';

const COMMONS_API = 'https://commons.wikimedia.org/w/api.php';

/** How far from the marker a photo of it may have been taken. */
export const PHOTO_REACH_M = 60;
/** How many photos an ask takes, the nearest: a square in a capital has more, and the marker's own are among the first. */
const PHOTOS_AN_ASK = 200;
/** The gap between two asks. */
export const PHOTO_ASK_GAP_MS = 5000;
/** How long an answer stands before the marker is asked about again. */
export const PHOTOS_STAND_DAYS = 90;
/** Failures in a row after which Commons is taken as down. */
const FAILURES_IN_A_ROW = 3;

const DAY_MS = 24 * 60 * 60 * 1000;

/** A photo as the ask answers it: how it is filed, and how far from the marker it was taken. */
const photosAnswerSchema = pagesAnswerSchema({
  categories: z.array(z.object({ title: z.string().optional() })).optional(),
  coordinates: z.array(z.object({ dist: z.number().optional() })).optional(),
});
type PhotosAnswer = z.output<typeof photosAnswerSchema>;
type PhotoPage = PageOf<PhotosAnswer>;

/** One more answer about the same photos, whose categories may come in parts. */
function addPhotos(photos: Map<string, MarkerPhoto>, pages: readonly PhotoPage[]): void {
  for (const page of pages) {
    const file = page.title?.replace(/^File:/, '');
    if (!file) continue;
    const photo = photos.get(file) ?? { file, distanceM: PHOTO_REACH_M, categories: [] };
    const distance = page.coordinates?.[0]?.dist;
    if (distance !== undefined) photo.distanceM = Math.round(distance * 10) / 10;
    photo.categories.push(...(page.categories ?? []).flatMap(({ title }) => title?.replace(/^Category:/, '') ?? []));
    photos.set(file, photo);
  }
}

export interface PhotoOptions {
  store: PhotoStore;
  isCancelled?: () => boolean;
  /** Told before each marker asked about how many are done, of how many. */
  onAsked?: (asked: number, of: number) => void;
  onWait?: (wait: SourceWait) => void;
  /** The gap, for a spec that will not wait it. */
  pause?: () => Promise<void>;
  /** The door, for a spec; the global `fetch` otherwise. */
  fetchImpl?: typeof fetch;
}

/** The photos beside one marker, nearest first; it throws where Commons did not answer. */
async function askPhotos({ ref, lon, lat }: AskedAt, budget: WaitBudget, options: PhotoOptions): Promise<MarkerPhoto[]> {
  const what = `Commons' photos beside ${ref}`;
  const at = `${lat}|${lon}`;
  const photos = new Map<string, MarkerPhoto>();
  const pause = options.pause ?? (() => delay(PHOTO_ASK_GAP_MS));
  let cont: Record<string, string> | undefined;
  let asks = 0;
  do {
    const answer: PhotosAnswer = await askWikipediaOnce({
      action: 'query', generator: 'geosearch', ggscoord: at, ggsradius: String(PHOTO_REACH_M), ggsnamespace: '6',
      ggslimit: String(PHOTOS_AN_ASK), prop: 'categories|coordinates', clshow: '!hidden', cllimit: 'max',
      codistancefrompoint: at, colimit: 'max', format: 'json', formatversion: '2', ...cont,
    }, {
      userAgent: WIKIDATA_USER_AGENT, endpoint: COMMONS_API, isCancelled: options.isCancelled, onWait: options.onWait, fetchImpl: options.fetchImpl,
    }, budget, what, photosAnswerSchema)
      // After a refusal too: the gap is between two asks, whatever came of the first.
      .finally(pause);
    asks += 1;
    addPhotos(photos, pagesOf(answer));
    cont = nextContinuation(answer, asks, what);
  } while (cont);
  return [...photos.values()].sort((a, b) => a.distanceM - b.distanceM || a.file.localeCompare(b.file));
}

/** The photos beside each marker, by its ref; one Commons did not answer about is missing. */
export async function photosBeside(markers: readonly AskedAt[], options: PhotoOptions): Promise<Map<string, MarkerPhoto[]>> {
  const kept = new Map((await options.store.kept(markers.map(({ ref }) => ref))).map(each => [each.ref, each]));
  const stands = ({ ref, lon, lat }: AskedAt) => {
    const held = kept.get(ref);
    return held && held.lon === lon && held.lat === lat && Date.now() - held.askedAt.getTime() < PHOTOS_STAND_DAYS * DAY_MS ? held.photos : null;
  };
  const beside = new Map<string, MarkerPhoto[]>();
  for (const marker of markers) {
    const photos = stands(marker);
    if (photos) beside.set(marker.ref, photos);
  }
  const left = markers.filter(({ ref }) => !beside.has(ref));
  const budget = new WaitBudget(CATEGORY_WAIT_BUDGET_MS);
  let failures = 0;
  for (const [asked, marker] of left.entries()) {
    if (options.isCancelled?.() || failures >= FAILURES_IN_A_ROW) break;
    options.onAsked?.(asked, left.length);
    const photos = await askPhotos(marker, budget, options).catch((error: unknown) => {
      if (!options.isCancelled?.()) console.error('[Commons] %s', error instanceof Error ? error.message : error);
      return null;
    });
    failures = photos === null ? failures + 1 : 0;
    if (photos === null) continue;
    await options.store.keep(marker, photos);
    beside.set(marker.ref, photos);
  }
  return beside;
}
