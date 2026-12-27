/**
 * The backend's public reads a signed-out traveller's screen makes, as the gold's measurements read them (#3277,
 * #3286): a place's card and a region's list with its tail. `GOLD_VIEW_API` names the backend, the dev stack's by
 * default. The reads are paced under the public read limit, sixty a minute from one address.
 */
import { WHOLE_REGION_LIMIT } from '@tyr/shared/catalogue';
import type { EndMark } from './view/cardFacts.js';
import type { CardRead } from './view/view.js';

const DEFAULT_API = 'http://localhost:3001/api';

/** Between two reads: the public read limit is sixty a minute from one address. */
const PACE_MS = 1100;

/** The backend the reads are made of. */
export function goldApi(): string {
  return process.env.GOLD_VIEW_API ?? DEFAULT_API;
}

const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/** A read of one path: its body, or null where the backend has no such thing. */
export type PublicGet = <T>(path: string) => Promise<T | null>;

/** A paced reader of the backend's public reads. */
export function reader(api: string): PublicGet {
  let last = 0;
  return async <T>(path: string): Promise<T | null> => {
    await pause(Math.max(0, last + PACE_MS - Date.now()));
    last = Date.now();
    const response = await fetch(`${api}${path}`);
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`GET ${path}: ${response.status}`);
    return await response.json() as T;
  };
}

/** One row of a region's list (GET /api/experiences/by-region/:regionId), of what the measurements read. */
export interface ListRow {
  id: number;
  name: string;
  kind_id: number;
  kind_name: string;
  latitude: number | null;
  longitude: number | null;
  /** only on a whole, which has no point of its own: where its places are, `anchorPoint` as [lon, lat] */
  focus?: { anchorPoint: [number, number] };
  image_url: string | null;
  gone: boolean;
  in_danger: boolean;
  danger_since: number | null;
  /** only in the section of what ended */
  no_longer?: EndMark;
}

/** A region's list as a traveller meets it: the first screen, the tail behind it, the section of what no longer stands. */
export interface RegionList { id: number; name: string; head: ListRow[]; tail: ListRow[]; noLonger: ListRow[] }

/** Read each place's card, by id; a place the backend does not serve is left out. */
export async function readCards(get: PublicGet, ids: number[], log: (line: string) => void): Promise<Map<number, CardRead>> {
  const cards = new Map<number, CardRead>();
  for (const [at, id] of ids.entries()) {
    const card = await get<CardRead>(`/experiences/${id}`);
    if (card) cards.set(id, card);
    if ((at + 1) % 50 === 0) log(`read ${at + 1} of ${ids.length} cards`);
  }
  return cards;
}

/** Read a region's whole list and its tail, or null where the backend has no such region. */
export async function readRegionList(get: PublicGet, id: number): Promise<RegionList | null> {
  const head = await get<{ region: { name: string }; experiences: ListRow[]; noLonger: ListRow[] }>(`/experiences/by-region/${id}?limit=${WHOLE_REGION_LIMIT}`);
  const tail = await get<{ experiences: ListRow[] }>(`/experiences/by-region/${id}/tail?limit=${WHOLE_REGION_LIMIT}`);
  if (!head) return null;
  return { id, name: head.region.name, head: head.experiences, tail: tail?.experiences ?? [], noLonger: head.noLonger };
}
