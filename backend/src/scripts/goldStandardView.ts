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
import { WHOLE_REGION_LIMIT } from '@tyr/shared/catalogue';
import { ownRegions, renderView, viewCity, viewWants, type CardRead, type ListRead, type ViewReads, type WorkRead } from '../services/goldStandard/view/view.js';
import { cityOrExit, CityReadError, readCity } from './goldStandardCompare.js';

const DEFAULT_API = 'http://localhost:3001/api';

/** Between two reads: the public read limit is sixty a minute from one address. */
const PACE_MS = 1100;

const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/** A paced reader of the backend's public reads. */
function reader(api: string): <T>(path: string) => Promise<T | null> {
  let last = 0;
  return async <T>(path: string): Promise<T | null> => {
    await pause(Math.max(0, last + PACE_MS - Date.now()));
    last = Date.now();
    const response = await fetch(`${api}${path}`);
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`GET ${path}: ${response.status}`);
    return await response.json() as T;
  };
}

interface ListResponse { region: { name: string }; experiences: { id: number }[]; noLonger: { id: number }[] }

async function readAll(api: string, places: number[], venues: number[], log: (line: string) => void): Promise<ViewReads> {
  const get = reader(api);
  const reads: ViewReads = { cards: new Map(), lists: new Map(), works: new Map() };
  for (const [at, id] of places.entries()) {
    const card = await get<CardRead>(`/experiences/${id}`);
    if (card) reads.cards.set(id, card);
    if ((at + 1) % 50 === 0) log(`read ${at + 1} of ${places.length} cards`);
  }
  const regions = new Set([...reads.cards.values()].flatMap((card) => ownRegions(card).map((region) => region.id)));
  for (const id of regions) {
    const head = await get<ListResponse>(`/experiences/by-region/${id}?limit=${WHOLE_REGION_LIMIT}`);
    const tail = await get<{ experiences: { id: number }[] }>(`/experiences/by-region/${id}/tail?limit=${WHOLE_REGION_LIMIT}`);
    if (!head) continue;
    const ids = (rows: { id: number }[] | undefined): Set<number> => new Set((rows ?? []).map((row) => row.id));
    const list: ListRead = { name: head.region.name, head: ids(head.experiences), tail: ids(tail?.experiences), noLonger: ids(head.noLonger) };
    reads.lists.set(id, list);
  }
  for (const id of venues) {
    const held = await get<{ treasures: WorkRead[] }>(`/experiences/${id}/treasures`);
    if (held) reads.works.set(id, held.treasures);
  }
  return reads;
}

async function main(): Promise<void> {
  const read = await readCity(cityOrExit(process.argv, 'gold:view'));
  const api = process.env.GOLD_VIEW_API ?? DEFAULT_API;
  const wants = viewWants(read.city, read.subjects, read.alignment);
  const reads = await readAll(api, wants.places, wants.venues, (line) => console.error(line));
  const checks = viewCity(read.city, read.subjects, read.registry, read.alignment, reads);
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
