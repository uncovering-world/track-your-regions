/**
 * What a kind's run gives its collected records of their makers: the lists the
 * pass's gather read, a building's held to its makers' trades, and each
 * maker's article. The rule itself is `makers.ts`, which reads nothing, so
 * that the two doors that build the lists can import it.
 */

import type { Maker } from '@tyr/shared/makers';
import { admittedExternalIds } from '../admission.js';
import { PUBLIC_ART_SOURCES } from '../passes.js';
import { fetchItemStatements, itemsRead } from '../publicArt/gardens.js';
import { fetchEnglishArticles, type QueryRunner } from '../wikidataQueries.js';
import type { GatheredPlaces } from './gather.js';
import { makersOfBuilding } from './makers.js';

/**
 * The items a works kind admits, for a source that fills none: their creators
 * are their artists whichever kind's run reads them, so that two kinds of one
 * place read one list. Null for a works kind itself, whose every place is one.
 */
export async function worksBeside(sourceId: number): Promise<ReadonlySet<string> | null> {
  if (PUBLIC_ART_SOURCES.includes(sourceId)) return null;
  const admitted = await Promise.all(PUBLIC_ART_SOURCES.map((source) => admittedExternalIds(source)));
  return new Set(admitted.flatMap((ids) => [...ids]));
}

/** What the pass has read of each maker so far, by item: one read each, whichever source asks. */
interface MakersRead {
  articles: Map<string, string | null>;
  /** Null where the door holds nothing of the maker, which is not a maker with no trade. */
  trades: Map<string, readonly string[] | null>;
}
const makersRead = new WeakMap<GatheredPlaces, MakersRead>();

/** The makers of the records under `ask`'s test that the pass has not read yet, each once. */
const unread = (items: ReadonlyArray<{ makers?: Maker[] }>, read: ReadonlyMap<string, unknown>, ask: (maker: Maker) => boolean): string[] =>
  [...new Set(items.flatMap(({ makers }) => (makers ?? []).flatMap((maker) => (maker.item && ask(maker) ? [maker.item] : []))))]
    .filter((qid) => !read.has(qid));

/**
 * Leave each building the makers of a building (`makersOfBuilding`), its
 * creators' trades asked once each for the pass. A building with a creator the
 * door does not hold, as a subset copy built before its scope kept the makers,
 * is given no list, so its run leaves the stored one as it stands.
 */
async function nameBuildingMakers(
  buildings: ReadonlyArray<{ makers?: Maker[] }>, trades: MakersRead['trades'], run: QueryRunner,
): Promise<void> {
  const creators = unread(buildings, trades, (maker) => maker.role === 'creator');
  if (creators.length > 0) {
    run.phase(`Reading the trades of ${creators.length} makers of buildings...`);
    await run.step();
    const answered = await fetchItemStatements(run.sparql, creators, 'P106');
    const read = await itemsRead(run.sparql, creators);
    for (const qid of creators) trades.set(qid, read.has(qid) ? answered.get(qid) ?? [] : null);
  }
  const notRead = ({ item, role }: Maker) => role === 'creator' && item !== undefined && trades.get(item) === null;
  for (const building of buildings) {
    building.makers = building.makers?.some(notRead) ? undefined : building.makers && makersOfBuilding(building.makers, trades);
  }
}

/**
 * Give each collected record the makers the pass's gather read of its item,
 * whichever kind's share asked after it: makers are the place's, so one read
 * serves every kind (#2651). A record whose item no share read keeps none,
 * and its run leaves the place's list as it stands.
 *
 * A record that is no work (`works`, `worksBeside`) keeps the makers of a
 * building (`makersOfBuilding`), its creators' trades asked the same way.
 *
 * Each maker carries its item's English Wikipedia article where it has one
 * (#2712), asked through the gather's door for the admitted records' makers
 * only, once per item for the pass: the card links Bernini's name on Saint
 * Peter's Square to his article. The subset holds a maker's sitelinks once its
 * scope keeps a seed's makers (`MAKER_PROPERTIES`); a copy built before holds
 * few, and those makers stay plain until it is rebuilt.
 */
export async function attachMakers<T extends { qid: string; makers?: Maker[] }>(
  items: readonly T[], { gathered, run }: { gathered: GatheredPlaces; run: QueryRunner }, works: ReadonlySet<string> | null,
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
  const { articles: read, trades } = makersRead.get(gathered) ?? { articles: new Map(), trades: new Map() };
  makersRead.set(gathered, { articles: read, trades });
  if (works) await nameBuildingMakers(items.filter((item) => !works.has(item.qid)), trades, run);
  const asked = unread(items, read, () => true);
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
