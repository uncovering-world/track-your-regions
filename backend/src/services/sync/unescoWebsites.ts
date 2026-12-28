/**
 * The official website of each World Heritage component's item (#3650), read
 * from the local Wikidata subset beside what the run reads live, so a part
 * shows the address a kind reading the same item would give it.
 */

import { subsetWebsites } from './subset/websites.js';
import { componentItemsOf, type WorldHeritageIndex } from './unescoWikidata.js';

/**
 * The index with the websites of each component's item the subset keeps
 * (`websites`). A read that fails costs the run the websites alone: the parts
 * keep the ones they hold, and everything else Wikidata answered stands.
 */
export async function withWebsites(index: WorldHeritageIndex): Promise<WorldHeritageIndex> {
  try {
    return { ...index, websites: await subsetWebsites(componentItemsOf(index)) };
  } catch (error) {
    console.warn('[UNESCO Sync] The parts\' websites could not be read from the Wikidata subset; the parts keep what they hold:', (error as Error).message);
    return index;
  }
}
