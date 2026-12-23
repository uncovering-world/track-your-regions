/**
 * The openings of articles a run reads to say what a place commemorates,
 * answered from what was read before (`workbench.article_openings`,
 * `db/init/19-article-openings.sql`, ADR-0303).
 *
 * Both readings that start from an opening ask here: a war narrowed to an
 * event (`warNarrowing.ts`) and a dedication stated only in the lead
 * (`leadDedication.ts`). Wikipedia is asked for an opening nobody has read yet,
 * and then for a few of the oldest: an article about a monument is seldom
 * rewritten. An opening the run did not reach is among the failed
 * (`LeadsRead`), so its place keeps the line it has.
 *
 * A host's `ai-input=no` binds what is kept as it binds a new read: an opening
 * goes to a model only where the edition allows that on the day of the run.
 */

// ADR-0064: raw parameterized SQL on the pool, typed by the generated rows.
import { pool } from '../../../db/index.js';
import type { ArticleOpeningsRow } from '../../../db/schema.generated.js';
import { assertRobotsAllow, RobotsRefusal } from '../../robots/robotsSignals.js';
import { LOG_PREFIX, type CategoryOptions } from '../wikipediaCategories.js';
import { fetchLeads, LeadsRead, type Lead } from './warNarrowing.js';

/** An opening older than this is read again, a few each run. */
export const OPENING_KEPT_DAYS = 90;
/** How many old openings one run reads again, over all editions. */
export const OPENINGS_RENEWED_PER_RUN = 100;

type Held = Pick<ArticleOpeningsRow, 'title'> & { lead: Lead | null; old: boolean };

/** The API of an edition: `en`, `th`. */
const apiOf = (wiki: string) => `https://${wiki}.wikipedia.org/w/api.php`;

async function readHeld(wiki: string, titles: readonly string[]): Promise<Held[]> {
  const { rows } = await pool.query<Pick<ArticleOpeningsRow, 'title' | 'wikitext' | 'revid'> & { old: boolean }>(
    `SELECT title, wikitext, revid, read_at < now() - make_interval(days => $3) AS old
       FROM workbench.article_openings
      WHERE wiki = $1 AND title = ANY($2::text[])
      ORDER BY read_at, title`,
    [wiki, titles, OPENING_KEPT_DAYS],
  );
  return rows.map(({ title, wikitext, revid, old }) => ({
    title, old, lead: wikitext !== null && revid !== null ? { wikitext, revid: Number(revid) } : null,
  }));
}

async function keep(wiki: string, answers: ReadonlyMap<string, Lead | null>): Promise<void> {
  if (answers.size === 0) return;
  const leads = [...answers.values()];
  await pool.query(
    `INSERT INTO workbench.article_openings (wiki, title, revid, wikitext, read_at)
     SELECT $1, a.title, a.revid, a.wikitext, now() FROM unnest($2::text[], $3::bigint[], $4::text[]) AS a(title, revid, wikitext)
     ON CONFLICT (wiki, title) DO UPDATE SET revid = EXCLUDED.revid, wikitext = EXCLUDED.wikitext, read_at = EXCLUDED.read_at`,
    [wiki, [...answers.keys()], leads.map((lead) => lead?.revid ?? null), leads.map((lead) => lead?.wikitext ?? null)],
  );
}

/** One edition's openings by the title asked; `host` is the edition, English where none is named. */
export type Openings = (titles: readonly string[], forModel?: boolean, host?: string) => Promise<LeadsRead>;

/** Whether an edition refuses on this day that what was kept of it goes to a model. */
async function refusesModels(host: string): Promise<boolean> {
  try {
    await assertRobotsAllow(apiOf(host), { modelInput: true });
    return false;
  } catch (error) {
    if (!(error instanceof RobotsRefusal)) throw error;
    console.warn(`${LOG_PREFIX} the openings kept from ${host}.wikipedia.org are not read by a model: ${error.message}`);
    return true;
  }
}

/** Openings asked of an edition and kept, "no such article" too. */
async function askAndKeep(host: string, titles: string[], options: CategoryOptions): Promise<LeadsRead> {
  const read = await fetchLeads(titles, host === 'en' ? options : { ...options, endpoint: apiOf(host) });
  await keep(host, new Map<string, Lead | null>([...read, ...[...read.absent].map((title) => [title, null] as const)]));
  return read;
}

/**
 * A run's door to the openings: what was read before, then the unread, then
 * the oldest while the run's renewals last. The options are the run's own, its
 * transport, User-Agent, pace and patience.
 */
export function openingsOfRun(options: CategoryOptions): Openings {
  let renewalsLeft = OPENINGS_RENEWED_PER_RUN;
  return async (titles, forModel = false, host = 'en') => {
    const wanted = [...new Set(titles)];
    const out = new LeadsRead();
    const held = await readHeld(host, wanted);
    if (forModel && held.some(({ lead }) => lead) && await refusesModels(host)) return out;
    for (const { title, lead } of held) if (lead) out.set(title, lead);
    const known = new Set(held.map(({ title }) => title));
    const unread = wanted.filter((title) => !known.has(title));
    const renewed = held.filter(({ old }) => old).slice(0, renewalsLeft).map(({ title }) => title);
    renewalsLeft -= renewed.length;
    if (unread.length + renewed.length === 0) return out;

    const read = await askAndKeep(host, [...unread, ...renewed], forModel ? { ...options, modelInput: true } : options);
    for (const [title, lead] of read) out.set(title, lead);
    for (const title of read.absent) out.delete(title);
    // An old opening that was not read again stands as it was kept.
    for (const title of read.failed) if (!known.has(title)) out.failed.add(title);
    console.log(`${LOG_PREFIX} openings from ${host}.wikipedia.org: ${known.size} read before, `
      + `${unread.length - out.failed.size} read now, ${renewed.length} due again, ${out.failed.size} still unread`);
    return out;
  };
}
