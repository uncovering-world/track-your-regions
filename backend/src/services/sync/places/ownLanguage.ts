/**
 * The article of a place in the language of the country it stands in
 * (#2491): where a monument's English lead names no dedication, or it has no
 * English article, the lead step reads this one (`leadDedication.ts`). The
 * Monument to Peter the Great in Arkhangelsk says on the Russian Wikipedia
 * whom it was raised to; the Democracy Monument in Bangkok on the Thai one
 * what it commemorates.
 *
 * The language is the one of the country the place stands in: its placement's
 * countries under the neutral point of view, or, for an arrival not placed
 * yet, the one its own coordinate lies in (`placedCountriesOf`, #2977), never
 * a country its item names (`P17`, ADR-0252); each country's official
 * languages as Wikidata states them (`P37` at its best rank, no end time, and
 * none confined to a part of the country by `REGIONAL_QUALIFIERS`), each
 * language's Wikimedia language code (`P424`, or, where it has none, its
 * nearest ancestor's up its `P279` chain that names an edition,
 * `codesOfLanguages`: Standard Chinese reads Chinese's `zh`), and the edition
 * that code names (`wikiOfLanguage`). The first of them, country by country in
 * item order and language by language, whose edition holds an article about
 * the place is its own (`ownArticleOf`); English is passed over, since the
 * step has read the English lead already: a place in the United Kingdom has
 * none, a place in India is read in Hindi, a place in Canada in French. A
 * place whose countries give no language, since it stands in none that is
 * known, or in one Wikidata states no nationwide official language of (the
 * United States; Martinique, where Fort-de-France Cathedral stands), is read
 * in any: the reading languages after English (`FALLBACK_LANGUAGES`), as the
 * target model looks for a name past the reading languages, in the country's,
 * then in any. Languages are taken in their statements' order in the subset
 * and in item order where the live query service answers, which keeps none (as
 * `fetchSubjectClaims` sorts its live answer).
 *
 * The rule is a country's, and it is temporary (ADR-0208): it is replaced by
 * the languages each region lists once regions store them (#1905), and this
 * module and its subset twin are then deleted, not kept beside them. Until
 * then a regional language its country does not hold officially is not read: a
 * monument in Barcelona is read in Spanish, since Catalan is Catalonia's
 * official language and not Spain's, and one in Kazan in Russian, not Tatar.
 */

import { editionHost } from '@tyr/shared/wikipedia';
import { readsSubset } from '../subset/reader.js';
import { REGIONAL_QUALIFIERS, subsetLanguageFacts, type LanguageFacts } from '../subset/ownLanguage.js';
import { chunk, EDITION_SITE, fetchWikipediaArticles, standing, values, type SparqlFn } from '../wikidataQueries.js';
import { extractQid, isQid, LABEL_LANGS } from '../wikidataUtils.js';
import { wikiOfLanguage } from '../../wikipediaEditionNames.js';
import { codesOfLanguages, type LanguageNode } from './languageCodes.js';
import { placedCountriesOf, type ItemPoint } from './placedCountries.js';

const BATCH = 50;

/** English Wikipedia, whose lead the step reads first. */
const ENGLISH = 'enwiki';

/**
 * A Wikipedia host as an edition's code spells it (`ru`, `be-tarask`,
 * `zh-min-nan`), as `wikipediaArticles.ts` reads a tag's: a host built from
 * anything else is asked nothing, whatever a language item's code says.
 */
const EDITION_HOST = /^[a-z][a-z-]{1,15}$/;

/** A place's article in its country's language. */
export interface OwnArticle {
  /** The edition, as Wikidata's sitelinks name it: `ruwiki`. */
  wiki: string;
  /** Its host before `.wikipedia.org`: `ru`. */
  host: string;
  /** The Wikimedia language code the country's language carries: `ru`. */
  language: string;
  /** The article's title on that edition. */
  title: string;
}

/**
 * The languages a place whose countries give none is read in: the reading
 * languages (`LABEL_LANGS`) after English, whose lead the step has read, and
 * leaving out `mul`, which names no edition.
 */
export const FALLBACK_LANGUAGES: readonly string[] = LABEL_LANGS.split(',').filter((code) => code !== 'mul' && !code.startsWith('en'));

/**
 * The place's article in the first language of its countries that has one and
 * is not English, in the reading languages where its countries give no
 * language at all, or null.
 */
export function ownArticleOf(qid: string, facts: LanguageFacts): OwnArticle | null {
  const sitelinks = facts.sitelinks.get(qid) ?? {};
  const ofCountries = (facts.countries.get(qid) ?? []).flatMap((country) => facts.languages.get(country) ?? []);
  for (const language of ofCountries.length ? ofCountries : FALLBACK_LANGUAGES) {
    const wiki = wikiOfLanguage(language);
    const title = wiki === ENGLISH ? undefined : sitelinks[wiki];
    const host = editionHost(wiki);
    if (title && EDITION_HOST.test(host)) return { wiki, host, language, title };
  }
  return null;
}

/** Item ids by their number. */
const byItem = (a: string, b: string) => Number(a.slice(1)) - Number(b.slice(1));

/** Each country's nationwide official languages, live, in item order. */
async function liveLanguagesOf(sparql: SparqlFn, countries: string[]): Promise<Map<string, string[]>> {
  const languagesOf = new Map<string, string[]>();
  for (const batch of chunk(countries, BATCH)) {
    const answer = await sparql(`
      SELECT ?country ?language WHERE {
        VALUES ?country { ${values(batch)} }
        ${standing('?country', 'P37', '?language')}
        ${REGIONAL_QUALIFIERS.map((qualifier) => `FILTER NOT EXISTS { ?st37 pq:${qualifier} ?confined${qualifier.slice(1)} }`).join('\n        ')}
      }`, { kind: 'edges', label: `the official languages of ${batch.length} countries` });
    for (const row of answer) {
      const [country, language] = [row.country, row.language].map((cell) => extractQid(cell?.value ?? ''));
      if (isQid(country) && isQid(language)) languagesOf.set(country, [...(languagesOf.get(country) ?? []), language]);
    }
  }
  for (const [country, languages] of languagesOf) languagesOf.set(country, [...new Set(languages)].sort(byItem));
  return languagesOf;
}

/** What each language item says of itself, live (`codesOfLanguages`): its codes sorted, its parents in item order. */
async function liveLanguageNodes(sparql: SparqlFn, ids: string[]): Promise<Map<string, LanguageNode>> {
  const out = new Map<string, LanguageNode>();
  for (const batch of chunk(ids, BATCH)) {
    const answer = await sparql(`
      SELECT ?l ?code ?parent WHERE {
        VALUES ?l { ${values(batch)} }
        { ?l wdt:P424 ?code } UNION { ?l wdt:P279 ?parent }
      }`, { kind: 'edges', label: `the codes and parents of ${batch.length} languages` });
    for (const row of answer) {
      const id = extractQid(row.l?.value ?? '');
      if (!isQid(id)) continue;
      const node = out.get(id) ?? { codes: [], parents: [] };
      const parent = extractQid(row.parent?.value ?? '');
      if (row.code?.value && !node.codes.includes(row.code.value)) node.codes.push(row.code.value);
      if (isQid(parent) && !node.parents.includes(parent)) node.parents.push(parent);
      out.set(id, node);
    }
  }
  for (const node of out.values()) {
    node.codes.sort();
    node.parents.sort(byItem);
  }
  return out;
}

/** The codes whose edition the live query service knows as a Wikipedia; a code that spells no host is none. */
async function liveEditionCodes(sparql: SparqlFn, codes: string[]): Promise<Set<string>> {
  const hostOf = new Map(codes.map((code) => [code, editionHost(wikiOfLanguage(code))] as const));
  const hosts = [...new Set([...hostOf.values()].filter((host) => EDITION_HOST.test(host)))];
  if (!hosts.length) return new Set();
  const answer = await sparql(`
    SELECT ?site WHERE {
      VALUES ?site { ${hosts.map((host) => `<https://${host}.wikipedia.org/>`).join(' ')} }
      ?site wikibase:wikiGroup "wikipedia" .
    }`, { kind: 'edges', label: `which of ${hosts.length} language codes name a Wikipedia` });
  const known = new Set(answer.map((row) => EDITION_SITE.exec(row.site?.value ?? '')?.[1]).filter((host): host is string => Boolean(host)));
  return new Set(codes.filter((code) => known.has(hostOf.get(code)!)));
}

/**
 * The facts live: the countries' languages, each language's code by the same
 * walk as the subset's (`codesOfLanguages`), and the places' articles.
 * Languages and parents are taken in item order, the live answer keeping none.
 */
async function fetchLanguageFacts(sparql: SparqlFn, qids: string[], countries: Map<string, string[]>): Promise<LanguageFacts> {
  const languagesOf = await liveLanguagesOf(sparql, [...new Set([...countries.values()].flat())]);
  const codesOf = await codesOfLanguages(
    [...new Set([...languagesOf.values()].flat())],
    (ids) => liveLanguageNodes(sparql, ids),
    (codes) => liveEditionCodes(sparql, codes),
  );
  const languages = new Map<string, string[]>([...languagesOf].map(([country, official]) => [
    country, [...new Set(official.flatMap((language) => codesOf.get(language) ?? []))],
  ]));
  const sitelinks = await fetchWikipediaArticles(sparql, qids);
  return { countries, languages, sitelinks };
}

/**
 * Each place's article in its country's language (in a reading language where
 * its country gives none, `ownArticleOf`), where it has one that is not
 * English, read through the run's door: the local subset where the run reads
 * it, the live query service otherwise. `points` says where each place stands,
 * for the ones the catalogue has not placed yet.
 */
export async function fetchOwnLanguageArticles(
  sparql: SparqlFn, qids: string[], points: ReadonlyMap<string, ItemPoint> = new Map(),
): Promise<Map<string, OwnArticle>> {
  const asked = [...new Set(qids)];
  if (!asked.length) return new Map();
  const countries = await placedCountriesOf(asked, points);
  const facts = readsSubset(sparql) ? await subsetLanguageFacts(asked, countries) : await fetchLanguageFacts(sparql, asked, countries);
  return new Map(asked.flatMap((qid) => {
    const own = ownArticleOf(qid, facts);
    return own ? [[qid, own] as const] : [];
  }));
}
