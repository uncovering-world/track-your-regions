/**
 * Which files of Wikimedia Commons the copy keeps (ADR-0332 decision 3): a
 * picture is kept for one or more of four reasons.
 *
 * - **category**: it is filed in the Commons category of a place held;
 * - **depicts**: it says it depicts a place held;
 * - **near**: it was taken within 60 m of a place without a picture or with
 *   one from this copy, or of a famous person's marker the map gives no words of;
 * - **plaque**: it is filed or titled as a plaque, and says where it was taken.
 *
 * Kept is not chosen. Beside the Station of Ibrahim in Mecca the camera sees the
 * whole Grand Mosque, and France files its street signs as plaques: which
 * picture shows a place, and whose plaque one is, is for whoever reads the copy.
 *
 * Pure: `sought.ts` brings what is looked for.
 */

import { wordsOf } from '../../sync/lifeMarkers/photoLives.js';
import { chordOfKm, SphereIndex } from '../../sync/places/surroundingsNeighbourhood.js';
import type { GeoPoint, IndexedFile } from './fileLine.js';

export type KeptFor = 'category' | 'depicts' | 'near' | 'plaque';

/** A point a photograph beside is wanted of: a place, `place/123`, or a marker by its object, `node/671785382`. */
export interface SoughtPoint extends GeoPoint { ref: string }

/** What a build looks for in every file of the index. */
export interface Sought {
  /** The Commons categories of the places held, without the namespace. */
  categories: string[];
  /** The Wikidata items of the places held. */
  items: string[];
  points: SoughtPoint[];
}

/** How near a photograph has to be taken: the distance a marker's photographs were measured at (ADR-0294 decision 1). */
export const NEAR_M = 60;
const NEAR_CHORD = chordOfKm(NEAR_M / 1000);

/**
 * "Plaque" as Commons' volunteers write it, reduced as `wordsOf` reduces a
 * title. A word is met at its start, so Stargard holds no `targa`; the German
 * and Scandinavian ones may also end a compound.
 */
const PLAQUE = new RegExp([
  '(?:^| )(?:plaque|placa|targa|targhe|lapide|lapidi|tablica|memorial board|pametni desk|gedenksteen|gedenkplaat|emlektabl)',
  '(?:^| )мемориальн\\S* доск', 'gedenktafel', 'minnestavl', 'mindetavle', 'mindeplade',
].join('|'));

/** A Catalan square, "plaça", is no `placa`, though it is the same word once its accents are gone. */
const isPlaque = ({ title, categories }: IndexedFile): boolean =>
  PLAQUE.test(wordsOf([title, ...categories].join(' | ').normalize('NFC').replace(/ç/giu, 's')));

/** What says of a picture file why it is kept, in the order above; nothing where it is not. */
export function keeperOfFiles({ categories, items, points }: Sought): (file: IndexedFile) => KeptFor[] {
  const [placeCategories, placeItems, index] = [new Set(categories), new Set(items), new SphereIndex(points)];
  const isNear = (point: GeoPoint): boolean => {
    let near = false;
    index.forEachNear(point, NEAR_CHORD, () => { near = true; });
    return near;
  };
  return (file) => {
    const why: KeptFor[] = [];
    if (file.categories.some(category => placeCategories.has(category))) why.push('category');
    if (file.depicts.some(item => placeItems.has(item))) why.push('depicts');
    if (file.point && isNear(file.point)) why.push('near');
    if (file.point && isPlaque(file)) why.push('plaque');
    return why;
  };
}
