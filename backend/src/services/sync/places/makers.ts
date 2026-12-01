/**
 * A place's makers as the place pass reads them from Wikidata (#2651): its
 * creators (`P170`) and its architects (`P84`), each with its item and label,
 * in the order they worked (`makersOfStatements`). Both doors, the live service
 * (`publicArt/queries.ts fetchEntityFacts`) and the local subset
 * (`subset/publicArt.ts subsetEntityFacts`), build the list here, so the two
 * read one rule.
 *
 * A creator statement whose own role qualifier names a role of
 * `@tyr/shared/makers` is filed under it (`ROLE_QUALIFIER_ITEMS`): a creator
 * typed an architect is an architect. Any other creator is a creator: the
 * Statue of Liberty names Bartholdi, Eiffel and Hunt as its creators, and only
 * Bartholdi's statement carries a role, sculptor.
 */

import { foldLabel } from '@tyr/shared/labels';
import { ROLE_QUALIFIER_ITEMS, type Maker, type MakerRole } from '@tyr/shared/makers';
import { isQid } from '../wikidataUtils.js';
import { fetchEnglishArticles, type QueryRunner } from '../wikidataQueries.js';
import type { GatheredPlaces } from './gather.js';

/** The role of a creator statement whose role qualifiers name `roles`. */
export function creatorRoleOf(roles: readonly string[]): MakerRole {
  for (const role of roles) {
    if (Object.hasOwn(ROLE_QUALIFIER_ITEMS, role)) return ROLE_QUALIFIER_ITEMS[role];
  }
  return 'creator';
}

/** One maker as a door reads its statement, before the list is put in order. */
export interface MakerStatement {
  item: string;
  label: string | undefined | null;
  role: MakerRole;
  /** The statement's start time (`P580`) as the door spells it, where it states one. */
  start: string | undefined;
}

/**
 * Add one maker to `into` where it says anything new: one maker holds a role
 * once, by its item and by its folded name, and a label that *is* an item id
 * (the label service answering for an item with no name in the languages
 * asked) names nobody.
 */
function addMaker(into: Maker[], maker: MakerStatement): void {
  const label = maker.label?.trim();
  if (!label || isQid(label) || !isQid(maker.item)) return;
  const folded = foldLabel(label);
  if (into.some((held) => held.role === maker.role && (held.item === maker.item || foldLabel(held.label) === folded))) return;
  into.push({ item: maker.item, label, role: maker.role });
}

/**
 * A start time as one number that sorts as the calendar does, or null where
 * none is stated: the dump's `+1806-00-00T00:00:00Z` and the live service's
 * `1806-01-01T00:00:00Z` alike.
 */
function startKey(start: string | undefined): number | null {
  const match = start ? /^([+-]?)(\d+)-(\d\d)-(\d\d)/.exec(start) : null;
  if (!match) return null;
  const year = match[1] === '-' ? -Number(match[2]) : Number(match[2]);
  return (year * 100 + Number(match[3])) * 100 + Number(match[4]);
}

/**
 * The makers one item's statements name, in the order they worked: within a
 * role, a statement that states its start (`P580`) comes by that start, the
 * rest after it in the order the door read them, which is Wikidata's
 * statement order in the subset. The Arc de Triomphe's four architects
 * follow one another, Chalgrin from 1806, Goust from 1811, Huyot from 1823
 * and Blouet from 1832, and are listed so. Roles keep the order they were
 * first read in.
 */
export function makersOfStatements(statements: readonly MakerStatement[]): Maker[] {
  const roles = [...new Set(statements.map((statement) => statement.role))];
  const makers: Maker[] = [];
  for (const role of roles) {
    const ofRole = statements
      .filter((statement) => statement.role === role)
      .map((statement, read) => ({ statement, read, start: startKey(statement.start) }))
      .sort((a, b) => {
        if (a.start !== null && b.start !== null && a.start !== b.start) return a.start - b.start;
        if ((a.start === null) !== (b.start === null)) return a.start === null ? 1 : -1;
        return a.read - b.read;
      });
    for (const { statement } of ofRole) addMaker(makers, statement);
  }
  return makers;
}

/** Each maker item's English article, as the pass has read them so far: one read per item, whichever source asks. */
const articlesRead = new WeakMap<GatheredPlaces, Map<string, string | null>>();

/**
 * Give each collected record the makers the pass's gather read of its item,
 * whichever kind's share asked after it: makers are the place's, so one read
 * serves every kind (#2651). A record whose item no share read keeps none,
 * and its run leaves the place's list as it stands.
 *
 * Each maker carries its item's English Wikipedia article where it has one
 * (#2712), asked through the gather's door for the admitted records' makers
 * only, once per item for the pass: the card links Bernini's name on Saint
 * Peter's Square to his article. The subset holds a maker's sitelinks once its
 * scope keeps a seed's makers (`MAKER_PROPERTIES`); a copy built before holds
 * few, and those makers stay plain until it is rebuilt.
 */
export async function attachMakers<T extends { qid: string; makers?: Maker[] }>(
  items: readonly T[], { gathered, run }: { gathered: GatheredPlaces; run: QueryRunner },
): Promise<void> {
  for (const item of items) {
    for (const share of gathered.shares.values()) {
      const facts = share.facts.get(item.qid);
      if (facts) {
        item.makers = facts.makers;
        break;
      }
    }
  }
  const read = articlesRead.get(gathered) ?? new Map<string, string | null>();
  articlesRead.set(gathered, read);
  const asked = [...new Set(items.flatMap((item) => (item.makers ?? []).flatMap((maker) => (maker.item ? [maker.item] : []))))]
    .filter((qid) => !read.has(qid));
  if (asked.length > 0) {
    run.phase(`Reading the English articles of ${asked.length} makers...`);
    const articles = await fetchEnglishArticles(run.sparql, asked, run.step);
    for (const qid of asked) read.set(qid, articles.get(qid) ?? null);
  }
  for (const item of items) {
    // A copy per record: the gather's list is shared by every kind's records of the item.
    item.makers = item.makers?.map((maker) => {
      const article = maker.item ? read.get(maker.item) : null;
      return article ? { ...maker, article } : maker;
    });
  }
}
