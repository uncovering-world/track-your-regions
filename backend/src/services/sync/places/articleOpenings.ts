/**
 * The openings of articles a run reads to say what a place commemorates,
 * answered from what was read before (`db/init/19-article-openings.sql`,
 * ADR-0303). An opening is kept in the form it is read in:
 *
 * - **as wikitext** (`workbench.article_openings`), whose links name items: a
 *   war narrowed to an event (`warNarrowing.ts`) and a dedication stated only
 *   in the lead (`leadDedication.ts`) start from it;
 * - **in plain words** (`workbench.article_plain_openings`), which the check of
 *   a line sends to two models (`lineCheck.ts`), as it was measured.
 *
 * An article is kept whole, as wikitext, by the same rules
 * (`workbench.article_texts`), where a run needs more than its opening: when
 * each part of a World Heritage site joined (`partYears/`, ADR-0322).
 *
 * Wikipedia is asked for an opening nobody has read yet, and then for a few of
 * the oldest: an article about a monument is seldom rewritten. An opening the
 * run did not reach is among the failed, so its place keeps the line it has.
 *
 * A host's `ai-input=no` binds what is kept as it binds a new read: an opening
 * goes to a model only where the edition allows that on the day of the run.
 */

// ADR-0064: raw parameterized SQL on the pool, typed by the generated rows.
import { pool } from '../../../db/index.js';
import type { ArticleOpeningsRow } from '../../../db/schema.generated.js';
import { assertRobotsAllow, RobotsRefusal } from '../../robots/robotsSignals.js';
import { fetchPlainLeads, PlainLeads } from '../plainLeads.js';
import { LOG_PREFIX, type CategoryOptions } from '../wikipediaCategories.js';
import { fetchLeads, fetchWholeArticles, LeadsRead } from './warNarrowing.js';

/** An opening older than this is read again, a few each run. */
export const OPENING_KEPT_DAYS = 90;
/** How many old openings of one form one run reads again, over all editions. */
export const OPENINGS_RENEWED_PER_RUN = 100;

/** An opening in one form, and the revision it was read from. */
interface Opening { text: string; revid: number }

/** What an ask came to: the openings by the title asked, the titles there is none of, and those not read. */
interface Read {
  found: Map<string, Opening>;
  absent: Set<string>;
  failed: Set<string>;
}
const nothingRead = (): Read => ({ found: new Map(), absent: new Set(), failed: new Set() });

/** A form an opening is kept in: its table, the column of its text, and how Wikipedia is asked for it. */
interface Form {
  table: 'article_openings' | 'article_plain_openings' | 'article_texts';
  text: 'wikitext' | 'plain';
  named: string;
  ask: (titles: string[], options: CategoryOptions) => Promise<Read>;
}

/** What an ask for wikitext came to, as every form tells it. */
const asRead = (read: LeadsRead): Read => ({
  found: new Map([...read].map(([title, { wikitext, revid }]) => [title, { text: wikitext, revid }])),
  absent: read.absent, failed: read.failed,
});

const WIKITEXT: Form = {
  table: 'article_openings', text: 'wikitext', named: 'openings',
  ask: async (titles, options) => asRead(await fetchLeads(titles, options)),
};

const WHOLE: Form = {
  table: 'article_texts', text: 'wikitext', named: 'whole articles',
  ask: async (titles, options) => asRead(await fetchWholeArticles(titles, options)),
};

const PLAIN: Form = {
  table: 'article_plain_openings', text: 'plain', named: 'openings in plain words',
  ask: async (titles, options) => {
    const read = await fetchPlainLeads(titles, options);
    const out: Read = { ...nothingRead(), failed: read.failed };
    for (const [title, lead] of read) {
      if (lead === null) out.absent.add(title);
      // Without its revision nobody can tell later whether the article changed.
      else if (lead.revid === null) out.failed.add(title);
      else out.found.set(title, { text: lead.text, revid: lead.revid });
    }
    return out;
  },
};

/** The API of an edition: `en`, `th`. */
const apiOf = (wiki: string) => `https://${wiki}.wikipedia.org/w/api.php`;

async function readHeld(form: Form, wiki: string, titles: readonly string[]) {
  const { rows } = await pool.query<Pick<ArticleOpeningsRow, 'title' | 'revid'> & { text: string | null; old: boolean }>(
    `SELECT title, ${form.text} AS text, revid, read_at < now() - make_interval(days => $3) AS old
       FROM workbench.${form.table}
      WHERE wiki = $1 AND title = ANY($2::text[])
      ORDER BY read_at, title`,
    [wiki, titles, OPENING_KEPT_DAYS],
  );
  // A revision id is an int8, which arrives as a string.
  return rows.map(({ title, text, revid, old }) => ({
    title, old, opening: text !== null && revid !== null ? { text, revid: Number(revid) } : null,
  }));
}

async function keep(form: Form, wiki: string, { found, absent }: Read): Promise<void> {
  const titles = [...found.keys(), ...absent];
  if (titles.length === 0) return;
  await pool.query(
    `INSERT INTO workbench.${form.table} (wiki, title, revid, ${form.text}, read_at)
     SELECT $1, a.title, a.revid, a.text, now() FROM unnest($2::text[], $3::bigint[], $4::text[]) AS a(title, revid, text)
     ON CONFLICT (wiki, title) DO UPDATE SET revid = EXCLUDED.revid, ${form.text} = EXCLUDED.${form.text}, read_at = EXCLUDED.read_at`,
    [wiki, titles, titles.map((title) => found.get(title)?.revid ?? null), titles.map((title) => found.get(title)?.text ?? null)],
  );
}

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

/**
 * A run's door to the openings of one form: what was read before, then the
 * unread, then the oldest while the run's renewals last. The options are the
 * run's own, its transport, User-Agent, pace and patience.
 */
function keptOfRun(form: Form, options: CategoryOptions) {
  let renewalsLeft = OPENINGS_RENEWED_PER_RUN;
  return async (titles: readonly string[], forModel: boolean, host: string): Promise<Read> => {
    const wanted = [...new Set(titles)];
    const out = nothingRead();
    const held = await readHeld(form, host, wanted);
    if (forModel && held.some(({ opening }) => opening) && await refusesModels(host)) return out;
    for (const { title, opening } of held) {
      if (opening) out.found.set(title, opening);
      else out.absent.add(title);
    }
    const known = new Set(held.map(({ title }) => title));
    const unread = wanted.filter((title) => !known.has(title));
    const renewed = held.filter(({ old }) => old).slice(0, renewalsLeft).map(({ title }) => title);
    renewalsLeft -= renewed.length;
    if (unread.length + renewed.length === 0) return out;

    const read = await form.ask([...unread, ...renewed], {
      ...options, ...(forModel ? { modelInput: true } : {}), ...(host === 'en' ? {} : { endpoint: apiOf(host) }),
    });
    await keep(form, host, read);
    for (const [title, opening] of read.found) {
      out.found.set(title, opening);
      out.absent.delete(title);
    }
    for (const title of read.absent) {
      out.found.delete(title);
      out.absent.add(title);
    }
    // An old opening that was not read again stands as it was kept.
    for (const title of read.failed) if (!known.has(title)) out.failed.add(title);
    console.log(`${LOG_PREFIX} ${form.named} from ${host}.wikipedia.org: ${known.size} read before, `
      + `${unread.length - out.failed.size} read now, ${renewed.length} due again, ${out.failed.size} still unread`);
    return out;
  };
}

/** One edition's openings by the title asked; `host` is the edition, English where none is named. */
export type Openings = (titles: readonly string[], forModel?: boolean, host?: string) => Promise<LeadsRead>;

/** A run's door to the openings as wikitext. */
export const openingsOfRun = (options: CategoryOptions): Openings => wikitextOfRun(WIKITEXT, options);

/** A run's door to whole articles as wikitext. */
export const wholeArticlesOfRun = (options: CategoryOptions): Openings => wikitextOfRun(WHOLE, options);

function wikitextOfRun(form: Form, options: CategoryOptions): Openings {
  const kept = keptOfRun(form, options);
  return async (titles, forModel = false, host = 'en') => {
    const read = await kept(titles, forModel, host);
    const out = new LeadsRead();
    for (const [title, { text, revid }] of read.found) out.set(title, { wikitext: text, revid });
    for (const title of read.absent) out.absent.add(title);
    for (const title of read.failed) out.failed.add(title);
    return out;
  };
}

/** A run's door to the openings in plain words, which are always for a model. */
export function plainOpeningsOfRun(options: CategoryOptions): (titles: readonly string[], host?: string) => Promise<PlainLeads> {
  const kept = keptOfRun(PLAIN, options);
  return async (titles, host = 'en') => {
    const read = await kept(titles, true, host);
    const out = new PlainLeads();
    for (const [title, opening] of read.found) out.set(title, opening);
    for (const title of read.absent) out.set(title, null);
    for (const title of read.failed) out.failed.add(title);
    return out;
  };
}
