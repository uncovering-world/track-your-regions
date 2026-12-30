/**
 * A map file of Wikimedia Commons (`Data:….map`, content model
 * `Map.JsonConfig`), read through its Action API: its GeoJSON, the licence it
 * states for itself and what it was drawn from. Two readers ask: the
 * world-view import, for a region's shape (`worldViewImport/geoshapeCache.ts`),
 * and a curator naming a place's outline (`outlines/readOutline.ts`).
 *
 * The API is asked rather than the file's `?action=raw` page, which Commons'
 * robots.txt refuses to everybody.
 */

import { z } from 'zod/v4';
import { readActionApiAnswer } from './actionApiAnswer.js';
import { ANSWER_MEGABYTES } from './outsideAnswer.js';
import { assertRobotsAllow } from './robots/robotsSignals.js';
import { actionApiFetch } from './wikimediaApi.js';

const COMMONS_API = 'https://commons.wikimedia.org/w/api.php';

/** The parts of a map file its readers use. */
const commonsMapSchema = z.object({
  license: z.unknown().optional(),
  sources: z.unknown().optional(),
  description: z.unknown().optional(),
  // Loose: the data is a collection, or one feature or geometry by itself.
  data: z.looseObject({
    features: z.array(z.object({
      geometry: z.unknown().optional(),
      properties: z.object({ title: z.unknown().optional(), fill: z.unknown().optional() }).nullish(),
    })).optional(),
  }).optional(),
});
export type CommonsMapData = z.output<typeof commonsMapSchema>;

/** The Action API's answer about the file's page. */
const commonsPageAnswerSchema = z.object({
  query: z.object({
    pages: z.array(z.object({
      revisions: z.array(z.object({
        slots: z.object({ main: z.object({ content: z.unknown().optional() }).optional() }).optional(),
      })).optional(),
    })).optional(),
  }).optional(),
});

/** What asking Commons for a file came to: the file, no map under that name, or no answer to go by. */
export type CommonsMapRead = { map: CommonsMapData | null } | 'unread';

/** Wikitext as plain text: a wikilink `[[target|label]]` shown by its target. */
export function plainWikitext(text: string): string {
  // eslint-disable-next-line security/detect-unsafe-regex, sonarjs/super-linear-regex -- the target's class cannot match the `|` that opens the label, so the quantifiers do not overlap; quadratic only on a run of `[[` no `]]` closes, within one map's title or sources line
  return text.replace(/\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g, '$1').replace(/\s+/g, ' ').trim();
}

/**
 * The file as its page holds it. The content is somebody's upload and not the
 * service's answer, so content that is no map says that of the file: null, as
 * a page that is missing or holds none.
 */
function commonsMapOf(content: unknown): CommonsMapData | null {
  if (typeof content !== 'string') return null;
  try {
    return commonsMapSchema.safeParse(JSON.parse(content)).data ?? null;
  } catch {
    return null;
  }
}

/**
 * Ask Commons for the file `commonsFile`, its name without `Data:`. A refusal
 * says nothing about the file, whichever way it comes: that is `'unread'`, as
 * an outage and an answer that does not fit are, so the next ask asks again.
 * No redirect is followed: the API answers in place.
 */
export async function askCommonsMap(
  commonsFile: string, { userAgent, logPrefix, megabytes = ANSWER_MEGABYTES.commonsMap }: {
    userAgent: string; logPrefix: string; megabytes?: number;
  },
): Promise<CommonsMapRead> {
  try {
    const url = new URL(COMMONS_API);
    url.search = new URLSearchParams({
      action: 'query',
      prop: 'revisions',
      rvprop: 'content',
      rvslots: 'main',
      titles: `Data:${commonsFile}`,
      format: 'json',
      formatversion: '2',
    }).toString();
    await assertRobotsAllow(url.toString());
    const response = await actionApiFetch(url, {
      headers: { 'User-Agent': userAgent },
      redirect: 'error',
    // No maxlag: a lag refusal here would read as a map that is not there for this
    // run, and this read has no retry to wait one out.
    }, { timeoutMs: 15000, megabytes });

    if (!response.ok) {
      console.warn('%s Commons HTTP %d for %s', logPrefix, response.status, commonsFile);
      return 'unread';
    }
    const answer = await readActionApiAnswer(response, {
      service: 'Wikimedia Commons', schema: commonsPageAnswerSchema, megabytes,
    });
    return { map: commonsMapOf(answer.query?.pages?.[0]?.revisions?.[0]?.slots?.main?.content) };
  } catch (err) {
    console.error('%s Failed to fetch Commons map %s:', logPrefix, commonsFile, err);
    return 'unread';
  }
}
