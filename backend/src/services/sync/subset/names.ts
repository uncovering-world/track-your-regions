/**
 * An item's name where it has no label in the reading languages (#3164): an
 * id is never a name. The subset keeps labels in the label service's
 * languages only (`LANGUAGES`), and a place a reader saw as "Q96781729",
 * the memorial to the children killed in the war at Krasny Bereg, Belarus,
 * has none in them, but has articles on the Belarusian and Russian
 * Wikipedias. Its name is then an article's title, without the edition's
 * disambiguation in brackets: the English article's where there is one, else
 * the article in the language of the country it stands in (`placedCountriesOf`,
 * `ownArticleOf`), else the first edition's by name. An item with none of them has no name, and a reader of
 * it decides what an unnamed item is.
 */

import { pool } from '../../../db/index.js';
import { entitiesOf, termsOf, type Kept, type Terms } from './entities.js';
import { NOT_WIKIPEDIA } from './kit.js';
import { subsetLanguageFacts } from './ownLanguage.js';
import { ownArticleOf } from '../places/ownLanguage.js';
import { placedCountriesOf, type ItemPoint } from '../places/placedCountries.js';
import { parseWktPoint, preferredCoordinate } from '../wikidataUtils.js';
import { bestStatements, wktOf } from './values.js';

/**
 * The title as a name: an edition's disambiguation in brackets at its end
 * dropped ("Воданапорныя вежы (Гродна)"), and nothing for a title that is all
 * disambiguation. `subsetNamesOf` (`kit.ts`) drops it the same way in SQL.
 */
function nameOfTitle(title: string | undefined): string | null {
  if (!title) return null;
  const open = title.lastIndexOf('(');
  const bracketed = title.endsWith(')') && open > 0 && /\s/.test(title[open - 1])
    && !title.slice(open + 1, -1).includes(')');
  const name = (bracketed ? title.slice(0, open) : title).trim();
  return name || null;
}

/** Where each item says it stands on the Earth, for the ones that do: a point on another globe is written with its globe in front. */
function pointsOf(kept: ReadonlyMap<string, Kept>): Map<string, ItemPoint> {
  return new Map([...kept].flatMap(([id, { entity }]) => {
    const wkt = preferredCoordinate(bestStatements(entity.claims.P625).map((s) => wktOf(s.value)));
    const at = wkt && !wkt.startsWith('<') ? parseWktPoint(wkt) : null;
    return at ? [[id, at] as const] : [];
  }));
}

/** Each of `ids`'s name from its Wikipedia articles, for the items that have one. */
async function articleNamesOf(ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!ids.length) return out;
  // The items with an article at all, from the sitelinks' index: only they are read whole.
  const { rows } = await pool.query<{ id: string }>(
    `SELECT DISTINCT id FROM wikidata_sitelinks WHERE id = ANY($1::text[]) AND site LIKE '%wiki' AND site <> ALL($2::text[])`,
    [ids, NOT_WIKIPEDIA],
  );
  const withArticles = rows.map((row) => row.id);
  if (!withArticles.length) return out;
  const facts = await subsetLanguageFacts(withArticles, await placedCountriesOf(withArticles, pointsOf(await entitiesOf(withArticles))));
  for (const id of withArticles) {
    const sitelinks = facts.sitelinks.get(id) ?? {};
    const name = nameOfTitle(sitelinks.enwiki)
      ?? nameOfTitle(ownArticleOf(id, facts)?.title)
      ?? Object.keys(sitelinks).sort().map((site) => nameOfTitle(sitelinks[site])).find((title) => title !== null)
      ?? null;
    if (name) out.set(id, name);
  }
  return out;
}

/**
 * `termsOf`, with each item that has no label in the reading languages named
 * from its articles. An item named by neither keeps a null label, never its
 * id.
 */
export async function namedTermsOf(ids: string[]): Promise<Map<string, Terms>> {
  const terms = await termsOf(ids);
  const unnamed = [...new Set(ids)].filter((id) => !terms.get(id)?.label);
  const names = await articleNamesOf(unnamed);
  for (const [id, label] of names) terms.set(id, { label, description: terms.get(id)?.description ?? null });
  return terms;
}
