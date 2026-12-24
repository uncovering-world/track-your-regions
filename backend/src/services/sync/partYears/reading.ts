/**
 * When each part of the extended World Heritage sites joined the List (#3562,
 * ADR-0322), worked out from what the catalogue holds and what is written of
 * the sites. For each site, in this order:
 *
 * 1. What a curator set stands, and tells of its neighbours.
 * 2. A part the runs saw arrive came with the decision they saw it after, and
 *    one they saw on the list before a decision did not come with it.
 * 3. The suffix of the parts' numbers, where they carry different ones
 *    (`numbering.ts`), as this run reads them or as an earlier one did.
 * 4. The site's Wikipedia articles, read by Jev a part at a time and weighed
 *    together with the order of the numbers (`cuts.ts`).
 *
 * A part none of them dates surely enough is not known, never guessed.
 *
 * No run uses this yet: `npm run part-years:measure` does.
 */

import { askJevChoices, JEV_MODEL } from '../../jev/jevClient.js';
import { askPairs, type AskedPerson, type Answered, type AskOptions, type UnreadWhy } from '../../jev/askPairs.js';
import {
  keptAnswers, partYearAskKey, partYearAsks, PART_YEAR_QUESTION_VERSION, saidOf, type KeptAnswer, type PartYearAsk,
} from '../../jev/partYearQuestion.js';
import { mayAskLive } from '../../liveRequests.js';
import type { DecisionYears } from '../decisionYears.js';
import type { Openings } from '../places/articleOpenings.js';
import { articleKey, articlesToRead, readArticles, type ReadArticles } from './articles.js';
import { datedYears, readCuts, YEAR_TAKEN_AT, type CutOptions, type PartEvidence } from './cuts.js';
import type { ListingStart } from './heldStart.js';
import { inListOrder, partNumber, yearsByNumber } from './numbering.js';
import { passagesOf, type ArticleText } from './passages.js';
import type { PartYearStore } from './readingStore.js';
import type { ArticleName, ExtendedSite, SitePart } from './sites.js';

/** One part of a site with the years it may have joined in. */
export interface PlannedPart {
  part: SitePart;
  /** More than one where only the articles can tell. */
  years: number[];
  /** What says when it joined with no article read, a curator's word (`settled`) included; null where only they can tell. */
  basis: 'arrival' | 'number' | 'settled' | null;
}

/** A site with what is known of its parts before anything is read, in the order of their numbers. */
export interface SitePlan {
  site: ExtendedSite;
  decisions: DecisionYears;
  parts: PlannedPart[];
  unnamed: boolean;
  ordered: boolean;
}

/**
 * What a run settled of a part before, by its arrival or by its number, or
 * null. A later decision may leave its number saying nothing, with every part
 * renumbered under the new suffix, and it stands all the same, while its year
 * is still one of UNESCO's.
 */
function settledBefore({ held: { basis, year } }: SitePart, decisions: readonly number[]): Pick<PlannedPart, 'years' | 'basis'> | null {
  return (basis === 'arrival' || basis === 'number') && year !== null && decisions.includes(year) ? { years: [year], basis } : null;
}

/** The years of `years` a part may have joined in by when the runs saw it, given the parts they saw arrive. */
function yearsBySight(part: SitePart, years: readonly number[], arrived: readonly SitePart[]): number[] {
  const seen = years.filter((year) => year <= part.seen_year
    && !arrived.some((other) => other.held.year === year && part.seen_at < other.seen_at));
  return seen.length > 0 ? seen : [...years];
}

/** What stands of a site's parts without reading anything. */
export function planSite(site: ExtendedSite, decisions: DecisionYears): SitePlan {
  const own = (part: SitePart): string => partNumber(part.ref)?.own ?? '';
  const parts = [...site.parts].sort((a, b) => inListOrder(own(a) || '0', own(b) || '0') || a.record - b.record);
  const numbers = parts.map(own);
  const { years: byNumber, unnamed } = yearsByNumber(
    parts.map((part) => part.ref), decisions.inscribed, decisions.later, { whole: !site.lost_parts },
  );
  const all = [decisions.inscribed, ...decisions.later];
  const arrived = parts.filter((part) => part.held.basis === 'arrival');
  return {
    site, decisions, unnamed,
    ordered: !numbers.includes('') && new Set(numbers).size === numbers.length,
    parts: parts.map((part, at) => {
      const { settled: byCurator, year } = part.held;
      // The curator's year tells of the neighbours where it is one of UNESCO's.
      if (byCurator) return { part, years: year !== null && all.includes(year) ? [year] : all, basis: 'settled' };
      const settled = settledBefore(part, all);
      if (settled) return { part, ...settled };
      const years = yearsBySight(part, byNumber[at], arrived);
      if (years.length > 1) return { part, years, basis: null };
      return { part, years, basis: byNumber[at].length === 1 ? 'number' : 'arrival' };
    }),
  };
}

/** What the articles say of each part, by the part's record: null for a refused answer. */
export type PartAnswers = ReadonlyMap<number, KeptAnswer>;

/** The start of each part of a planned site, `not-known` where nothing says it surely enough. */
export function startsOf(
  { site, decisions, parts, unnamed, ordered }: SitePlan, answers: PartAnswers | null,
  { takenAt = YEAR_TAKEN_AT, outOfOrder }: { takenAt?: number } & Pick<CutOptions, 'outOfOrder'> = {},
): Array<{ part: SitePart; start: ListingStart; sure: number }> {
  const all = [decisions.inscribed, ...decisions.later];
  const evidence = parts.map(({ part, years }): PartEvidence => {
    const answer = answers?.get(part.record);
    return { years, ...(answer ? saidOf(answer, all) : { said: null }) };
  });
  const read = answers ? readCuts(evidence, all, { unnamed, ordered, whole: !site.lost_parts, outOfOrder }) : [];
  const dated = datedYears(evidence, read, takenAt);
  return parts.map(({ part, years, basis }, at) => {
    if (basis === 'settled') {
      const { year, basis: by } = part.held;
      return { part, start: year === null ? 'not-known' : { year, basis: by }, sure: 1 };
    }
    if (basis) return { part, start: { year: years[0], basis }, sure: 1 };
    const year = dated[at] ?? null;
    return { part, start: year === null ? 'not-known' : { year, basis: 'article' }, sure: read[at]?.sure ?? 0 };
  });
}

/** The parts of a site only its articles can date. */
const partsToRead = ({ parts }: SitePlan): SitePart[] => parts.filter(({ basis }) => basis === null).map(({ part }) => part);

/** Whether some part of the site is dated by its articles or not at all. */
export const toBeRead = (plan: SitePlan): boolean => partsToRead(plan).length > 0;

/**
 * Why parts were left unread: Jev's reasons, an article Wikipedia did not
 * give, one the run had no request of its share left for (ADR-0303), or a
 * Cancel.
 */
export type PartsUnreadWhy = UnreadWhy | 'articles' | 'requests' | 'cancelled';

/** What the articles say of the sites' parts, by the site; one that was not read is absent. */
export interface PartReadings {
  bySite: Map<string, PartAnswers>;
  why: PartsUnreadWhy | null;
  /** The sites there is no article of that says anything. */
  silent: Set<string>;
}

/** A call as `askPairs` asks it: about a site, by everything it sends. */
interface SiteAsk extends AskedPerson {
  key: string;
  ask: PartYearAsk;
  records: number[];
  articles: ArticleText[];
}

/** The calls about a site, or none where there is no article of it. */
export function asksOf(plan: SitePlan, read: ReadArticles): SiteAsk[] {
  const { site, decisions, unnamed } = plan;
  const parts = partsToRead(plan);
  const { inscribed } = decisions;
  // A decision none of these parts can be of is not offered, so one the runs saw being taken asks nothing again.
  const later = decisions.later.filter((year) => plan.parts.some(({ basis, years }) => basis === null && years.includes(year)));
  const wanted = articlesToRead(site);
  const textOf = (names: readonly ArticleName[]) => names.flatMap((article) => read.get(articleKey(article)) ?? []);
  const [own, ofParts] = [textOf(wanted.own), textOf(wanted.parts)];
  const names = parts.flatMap(({ listed, name }) => [`${listed ?? ''} ${name}`]);
  const passages = passagesOf({ own, parts: ofParts }, names, [inscribed, ...later]);
  if (passages.length === 0) return [];
  let from = 0;
  return partYearAsks(
    { name: site.name, inscribed, later, unnamed },
    parts.map(({ ref, listed, name }) => ({ number: partNumber(ref)?.own ?? ref, listed, name })), passages,
  ).map((ask) => {
    const records = parts.slice(from, from + ask.parts.length).map((part) => part.record);
    from += ask.parts.length;
    return { person: site.site, name: site.name, key: partYearAskKey(ask), ask, records, articles: [...own, ...ofParts] };
  });
}

/**
 * One call to Jev, whole: an answer it refused leaves its part unread, the
 * others standing. One with no answer at all is no reading, so `askPairs`
 * counts it among the failures it stops after.
 */
async function askSite({ person: site, key, ask, articles }: SiteAsk, store: PartYearStore): Promise<Answered<readonly KeptAnswer[]>> {
  const { answers, model, inputTokens } = await askJevChoices(ask.state, ask.questions);
  const kept = keptAnswers(ask, answers);
  return {
    readings: [kept.some((answer) => answer !== null) ? kept : null],
    inputTokens,
    keep: () => store.keep({
      site, key, question: PART_YEAR_QUESTION_VERSION, model, answers: kept, inputTokens,
      articles: articles.map(({ wiki, title, revid }) => ({ wiki, title, revid })),
    }),
  };
}

/** Why some of the sites' articles were not read. */
function whyArticles(isCancelled: AskOptions['isCancelled']): PartsUnreadWhy {
  if (isCancelled?.()) return 'cancelled';
  return mayAskLive() ? 'articles' : 'requests';
}

/** Read the sites whose parts only their articles can date: the articles first, then what Jev says of each. */
export async function readPartYears(
  plans: readonly SitePlan[], { door, store, ...options }: { door: Openings; store: PartYearStore } & AskOptions,
): Promise<PartReadings> {
  const toRead = plans.filter(toBeRead);
  const wanted = new Map(toRead.map((plan) => {
    const { own, parts } = articlesToRead(plan.site);
    return [plan, [...own, ...parts]];
  }));
  const read = await readArticles([...wanted.values()].flat(), door);
  // A site is asked about once all its articles are in: half of them would be asked about twice.
  const whole = toRead.filter((plan) => wanted.get(plan)!.every((article) => read.has(articleKey(article))));
  const notWhole = whole.length < toRead.length ? whyArticles(options.isCancelled) : null;
  const asks = new Map(whole.map((plan) => [plan.site.site, asksOf(plan, read)]));
  const { byPair, why } = await askPairs([...asks.values()].flat(), {
    keyOf: ({ key }) => key,
    kept: (sites) => store.kept(sites, PART_YEAR_QUESTION_VERSION, JEV_MODEL),
    ask: ([ask]) => askSite(ask, store),
  }, options);
  const bySite = new Map<string, PartAnswers>();
  for (const [site, calls] of asks) {
    if (calls.length === 0 || calls.some(({ key }) => !byPair.has(key))) continue;
    bySite.set(site, new Map(calls.flatMap(({ key, records }) => records.map((record, at) => [record, byPair.get(key)![at] ?? null] as const))));
  }
  // `askPairs` names a call refused whole, and not one refused of some of its parts.
  const refused = [...bySite.values()].some((answers) => [...answers.values()].includes(null)) ? 'failed' : null;
  const stopped = options.isCancelled?.() && [...asks].some(([site, calls]) => calls.length > 0 && !bySite.has(site)) ? 'cancelled' : null;
  return {
    bySite, why: why ?? stopped ?? notWhole ?? refused,
    silent: new Set([...asks].filter(([, calls]) => calls.length === 0).map(([site]) => site)),
  };
}
