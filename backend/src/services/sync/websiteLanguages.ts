/**
 * In which languages a place's official website stands (#1799), kept where a
 * reader route may read it.
 *
 * A place shows one website, and its Wikidata item often states the same
 * website once a language: the Mauritshuis at `https://www.mauritshuis.nl` in
 * Dutch and at `https://www.mauritshuis.nl/en/` in English. No reader route
 * reads the local Wikidata subset (ADR-0124), so the end of every real run
 * copies those addresses into the serving table `experience_websites`, and the
 * web opens the reader's. The website a place shows is not touched, so nobody
 * is asked anything.
 *
 * **Only addresses that differ by their language are a choice.** An address
 * counts where it is among the item's best-ranked ones and says its language
 * (P407), and the one the place shows must be among them: Chepstow Castle's
 * item states its page with no language, beside the English page of the
 * museum in the town, which is another website. A place with fewer than two
 * such addresses keeps none, since there is nothing to choose.
 *
 * The item is one of the place's records': the one a kind knows it by, or the
 * one its component's record resolves to, whichever states the address shown.
 *
 * The table is replaced whole in one transaction, as the Wikipedia editions
 * are (`wikipediaEditions.ts`): under a lock that a second run's copy waits
 * for, and with what the places show read under it.
 */

import type { PoolClient } from 'pg';
import { pool } from '../../db/index.js';
import { MEMBERSHIPS } from '../../db/membership.js';
import { COLUMN_WIDTHS } from '../../db/schema.generated.js';
import { lockWebsites, replaceWebsites, type PlaceWebsite } from '../../db/websiteWriter.js';
import { isStorableHttpUrl } from '../../types/urlSafety.js';
import type { CompactStatement } from '../dumps/wikidata/compactEntity.js';
import { heldSubset } from '../dumps/wikidata/subsetTables.js';
import { bestStatements, qualifierItemsOf, textOf, websitesOf } from './subset/values.js';

const { url: URL_WIDTH, languages: CODE_WIDTH } = COLUMN_WIDTHS.experience_websites;

/** What the table's checks ask of an address: `experience_websites_are_http` and `experience_websites_not_whc`. */
const IS_HTTP = /^https?:\/\/[^ ]+$/;
const IS_WHC = /^https?:\/\/[a-z0-9.-]*whc\.unesco\.org/i;

/** May the table hold this address? Asked of each one, since a single address it refuses would undo the whole copy. */
function isKeepable(url: string): boolean {
  return url.length <= URL_WIDTH && IS_HTTP.test(url) && !IS_WHC.test(url) && isStorableHttpUrl(url);
}

/** One item of a place, with the website the place shows and every website the item states. */
interface StatedWebsites {
  id: number;
  shown: string;
  stated: CompactStatement[];
}

/** The official addresses of an item (`websitesOf`, so none that has ended beside one that stands) that say a language, in its order, each once with all its languages. */
function addressesInLanguages(stated: CompactStatement[], codes: ReadonlyMap<string, string>): Map<string, string[]> {
  const found = new Map<string, string[]>();
  const official = new Set(websitesOf(stated));
  for (const statement of bestStatements(stated)) {
    const url = textOf(statement.value);
    if (!url || !official.has(url) || !isKeepable(url)) continue;
    const languages = qualifierItemsOf(statement, ['P407']).flatMap(item => codes.get(item) ?? []);
    if (languages.length) found.set(url, [...new Set([...(found.get(url) ?? []), ...languages])]);
  }
  return found;
}

/** What is kept of a place, or nothing where its website is no choice of languages. */
function choiceOf({ id, shown, stated }: StatedWebsites, codes: ReadonlyMap<string, string>): PlaceWebsite[] {
  const found = addressesInLanguages(stated, codes);
  if (found.size < 2 || !found.has(shown)) return [];
  return [...found].map(([url, languages], ordinal) => ({ experience_id: id, url, languages, ordinal }));
}

/** Each language's code as Wikimedia writes it (`P424`), of the languages the subset keeps with one. */
async function languageCodes(client: Pick<PoolClient, 'query'>, items: string[]): Promise<Map<string, string>> {
  const { rows } = await client.query<{ id: string; codes: CompactStatement[] }>(
    `SELECT id, entity -> 'claims' -> 'P424' AS codes FROM wikidata_entities
      WHERE id = ANY($1::text[]) AND entity -> 'claims' ? 'P424'`, [items],
  );
  const codes = new Map<string, string>();
  for (const row of rows) {
    const code = textOf(bestStatements(row.codes)[0]?.value);
    if (code && code.length <= CODE_WIDTH) codes.set(row.id, code);
  }
  return codes;
}

/**
 * Copies the languages of every shown website from the subset into
 * `experience_websites`, replacing what it held. Answers how many places and
 * addresses it kept, or null where no subset is held and nothing was replaced.
 */
export async function refreshWebsiteLanguages(): Promise<{ places: number; addresses: number } | null> {
  if (!await heldSubset()) return null;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await lockWebsites(client);
    const { rows } = await client.query<StatedWebsites>(
      `SELECT e.id, e.metadata ->> 'website' AS shown, w.entity -> 'claims' -> 'P856' AS stated
         FROM experiences e
         JOIN ${MEMBERSHIPS} m ON m.experience_id = e.id
        CROSS JOIN LATERAL (SELECT m.external_id AS item WHERE m.kind_id IS NOT NULL
                            UNION SELECT unnest(m.wikidata_items)) known
         JOIN wikidata_entities w ON w.id = known.item
        WHERE nullif(e.metadata ->> 'website', '') IS NOT NULL
          AND jsonb_array_length(w.entity -> 'claims' -> 'P856') > 1
        ORDER BY e.id, m.kind_id IS NULL, m.id, known.item`,
    );
    const named = rows.flatMap(row => row.stated.flatMap(statement => qualifierItemsOf(statement, ['P407'])));
    const codes = await languageCodes(client, [...new Set(named)]);
    const kept = new Map<number, PlaceWebsite[]>();
    for (const row of rows) {
      if (kept.has(row.id)) continue;
      const choice = choiceOf(row, codes);
      if (choice.length) kept.set(row.id, choice);
    }
    const websites = [...kept.values()].flat();
    await replaceWebsites(client, websites);
    await client.query('COMMIT');
    return { places: kept.size, addresses: websites.length };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
