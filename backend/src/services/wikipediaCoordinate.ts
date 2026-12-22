/**
 * Where a Wikipedia article says its subject stands: the article's primary
 * coordinate, as the wiki's own API states it (`prop=coordinates`, the
 * GeoData extension behind the `{{coord}}` template), for a curator holding a
 * point dialog open (#2206).
 *
 * A third reference where two claims disagree: the Church of the
 * Acheiropoietos's catalogue point and its article's stand 1.6 km apart, and the
 * article's is the church in central Thessaloniki. An article that states no
 * coordinate — the Brâncuși ensemble at Târgu Jiu's, 1.5 km of sculpture — has
 * none to draw, and that is an answer, not a failure.
 *
 * Only a Wikipedia article's address is read (`articleEdition`), and only the
 * one a place holds: the caller passes the place, never a URL, so the server
 * asks no host a request named. Asked while a curator waits, so one request with a
 * short deadline and no retry, rather than the runs' client that waits out a
 * `Retry-After`; an answer is kept for a day, by article.
 */

import { z } from 'zod/v4';
import { articleEdition } from '@tyr/shared/wikipedia';
import { actionApiFetch } from './wikimediaApi.js';
import { readActionApiAnswer } from './actionApiAnswer.js';
import { ANSWER_MEGABYTES } from './outsideAnswer.js';
import { userAgent } from '../config/userAgent.js';

// No bot marker: a curator opened the dialog and waits on it.
const USER_AGENT = userAgent();
const REQUEST_TIMEOUT_MS = 8000;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_MAX = 2000;

/** The article's page; what its coordinate holds is tested where it is read. */
const coordinateAnswerSchema = z.object({
  query: z.object({
    pages: z.array(z.object({
      coordinates: z.array(z.object({
        lat: z.unknown().optional(), lon: z.unknown().optional(), globe: z.unknown().optional(),
      })).optional(),
    })).optional(),
  }).optional(),
});

export interface ArticleCoordinate {
  latitude: number;
  longitude: number;
}

const cache = new Map<string, { at: number; answer: ArticleCoordinate | null }>();

/**
 * The article's primary coordinate on the Earth, or null where the link names
 * no article, the article states none, or the wiki does not answer in time.
 */
export async function articleCoordinate(url: string): Promise<ArticleCoordinate | null> {
  const article = articleEdition(url);
  if (!article) return null;
  const key = `${article.wiki}|${article.title}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at <= CACHE_TTL_MS) return hit.answer;

  const endpoint = new URL(`https://${article.host}.wikipedia.org/w/api.php`);
  for (const [name, value] of Object.entries({
    action: 'query', prop: 'coordinates', coprimary: 'primary', redirects: '1',
    format: 'json', formatversion: '2', titles: article.title,
  })) endpoint.searchParams.set(name, value);
  let answer: ArticleCoordinate | null = null;
  try {
    const response = await actionApiFetch(endpoint.toString(), {
      headers: { 'User-Agent': USER_AGENT, 'Accept': 'application/json' },
    }, { timeoutMs: REQUEST_TIMEOUT_MS });
    // A refusal, an outage or an answer that does not fit is no coordinate this time, and not remembered.
    if (!response.ok) return null;
    const body = await readActionApiAnswer(response, {
      service: 'Wikipedia', schema: coordinateAnswerSchema, megabytes: ANSWER_MEGABYTES.actionApi,
    });
    const point = body.query?.pages?.[0]?.coordinates?.[0];
    if (point && typeof point.lat === 'number' && typeof point.lon === 'number'
      && (point.globe === undefined || point.globe === 'earth')
      && Math.abs(point.lat) <= 90 && Math.abs(point.lon) <= 180) {
      answer = { latitude: point.lat, longitude: point.lon };
    }
  } catch {
    return null;
  }
  cache.delete(key);
  cache.set(key, { at: Date.now(), answer });
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
  return answer;
}
