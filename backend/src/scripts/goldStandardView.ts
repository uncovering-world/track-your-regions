/**
 * The traveller's view of a city's gold standard (#3277, ADR-0270 decision 5):
 *
 *   npm run gold:view -- --city rome      print what the region list and the place card show, in Markdown
 *
 * It aligns the gold with the catalogue as gold:compare does, then reads each found place's card, the list of each
 * region a card names as its own, and the works on each venue's card, through the backend's public reads, as a
 * signed-out traveller's screen makes them. `GOLD_VIEW_API` names the backend (the dev stack's by default). The reads
 * are paced under the public read limit, so a city of three hundred places takes some minutes. Like gold:compare, its
 * result never blocks a merge: it is a measurement, run in a slot the dev stack's keeper gives. The backend serves no
 * commit of its own, so a reading posted on the epic names the commit the dev stack was serving.
 */
import { pathToFileURL } from 'node:url';
import { goldApi, reader, readCards, readRegionList, type PublicGet, type RegionList } from '../services/goldStandard/publicReads.js';
import type { RowFacts } from '../services/goldStandard/view/cardFacts.js';
import { joinRows, ownRegions, renderView, viewCity, viewWants, type CardRead, type ListRead, type ViewReads, type WorkRead } from '../services/goldStandard/view/view.js';
import { WORLD_HERITAGE_KIND_ID } from '../db/inscription.js';
import { cityOrExit, CityReadError, readCity } from './goldStandardCompare.js';

/** A region's list as the view's checks read it: which places each part of it shows. */
export function listIds(list: RegionList): ListRead {
  const ids = (rows: { id: number }[]): Set<number> => new Set(rows.map((row) => row.id));
  const facts = new Map<number, RowFacts>();
  for (const row of [...list.head, ...list.tail, ...list.noLonger]) {
    const delisted = row.no_longer?.cause === 'delisted' && row.kind_id === WORLD_HERITAGE_KIND_ID ? row.no_longer : null;
    facts.set(row.id, joinRows(facts.get(row.id) ?? null, { inDanger: row.in_danger, dangerSince: row.danger_since, delisted }));
  }
  return { name: list.name, facts, head: ids(list.head), tail: ids(list.tail), noLonger: ids(list.noLonger) };
}

/** The lists of each region the cards name as their own, by region id. */
export async function readOwnLists(get: PublicGet, cards: Map<number, CardRead>): Promise<Map<number, RegionList>> {
  const lists = new Map<number, RegionList>();
  const regions = new Set([...cards.values()].flatMap((card) => ownRegions(card).map((region) => region.id)));
  for (const id of regions) {
    const list = await readRegionList(get, id);
    if (list) lists.set(id, list);
  }
  return lists;
}

async function readAll(api: string, places: number[], venues: number[], log: (line: string) => void): Promise<ViewReads> {
  const get = reader(api);
  const cards = await readCards(get, places, log);
  const lists = await readOwnLists(get, cards);
  const reads: ViewReads = { cards, lists: new Map([...lists].map(([id, list]) => [id, listIds(list)])), works: new Map() };
  for (const id of venues) {
    const held = await get<{ treasures: WorkRead[] }>(`/experiences/${id}/treasures`);
    if (held) reads.works.set(id, held.treasures);
  }
  return reads;
}

async function main(): Promise<void> {
  const read = await readCity(cityOrExit(process.argv, 'gold:view'));
  const api = goldApi();
  const wants = viewWants(read.city, read.subjects, read.alignment);
  const reads = await readAll(api, wants.places, wants.venues, (line) => console.error(line));
  const checks = viewCity(read, reads);
  const header = [
    `# The traveller's view of ${read.city}'s gold`,
    '',
    `Read from ${api} on ${new Date().toISOString()}: ${reads.cards.size} cards,`
      + ` ${reads.lists.size} region lists with their tails, ${reads.works.size} venues' works.`,
  ].join('\n');
  process.stdout.write(renderView(checks, header));
}

// Only run main() when invoked directly, not when imported by a spec.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    if (err instanceof CityReadError) {
      console.error(err.message);
      process.exit(err.exitCode);
    }
    console.error(err);
    process.exit(1);
  });
}
