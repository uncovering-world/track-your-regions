/**
 * Skyscrapers as a place kind over the place gather (#1857): built from its
 * declaration (`classes.ts`), its tree and pool class, its rule and the world
 * bars.
 *
 * The world tier admits by the three bars of ADR-0175 over the kind's own pool
 * (`places/worldBars.ts`), at the shared levels of the register and no line of
 * its own; the kind's calibration list is `db/catalogue-coverage/calibration/skyscrapers.jsonl`,
 * read before its first run (ADR-0175 decision 4).
 *
 * The verdict, in the order `places/declaredKind.ts` reads it: what is no
 * place to visit (never built); what another kind holds or no skyscraper a
 * traveller goes to (`OTHER_KINDS` in `classes.ts`: an observation or television
 * tower, Towers'; a place of worship; a casino); a candidate no class of the kind
 * names; a candidate with no point on this planet.
 */

import { declaredKind, type DeclaredTrees, type PlaceFacts } from '../places/declaredKind.js';
import type { PlaceClassifier } from '../landmarkSyncService.js';
import { SKYSCRAPERS_DECLARATION, type SkyscraperType } from './classes.js';
import { storedTypes } from '../admission.js';
import { fileDecks } from './decks.js';

/**
 * The source that fills Skyscrapers (migration 327), and the kind it fills: the
 * first kind whose id is not its source's, since source 10 to 12 fill no kind.
 */
export const SKYSCRAPERS_SOURCE_ID = 13;
export const SKYSCRAPERS_KIND_ID = 10;

const SKYSCRAPERS = declaredKind(SKYSCRAPERS_DECLARATION);

export type SkyscraperTrees = DeclaredTrees<SkyscraperType>;
export type SkyscraperFacts = PlaceFacts;
export const SKYSCRAPERS_KIND = SKYSCRAPERS.kind;
export const skyscraperVerdict = SKYSCRAPERS.verdict;
export const skyscraperType = SKYSCRAPERS.typeOf;
export const classifySkyscrapers = SKYSCRAPERS.classify;
export const SKYSCRAPERS_SURROUNDINGS = SKYSCRAPERS.surroundings;
export const SKYSCRAPERS_CLASSIFIER: PlaceClassifier = {
  ...SKYSCRAPERS.classifier,
  retype: (items, sparql) => fileDecks(items, sparql, SKYSCRAPERS_DECLARATION.logPrefix, (qids) => storedTypes(SKYSCRAPERS_SOURCE_ID, qids)),
};
