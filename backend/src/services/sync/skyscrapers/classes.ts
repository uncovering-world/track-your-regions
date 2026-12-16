/**
 * The classes Skyscrapers reads (#1857, ADR-0131): what a skyscraper is, and
 * the classes that make a candidate another kind's.
 *
 * A skyscraper is in when a traveller looks at it from the street or goes up
 * it for the view: the Chrysler Building, the Petronas Towers, the Empire
 * State Building, Taipei 101. Wikidata types them `skyscraper` (Q11303), a
 * class under `multi-story urban building` and outside the tower tree, so
 * Towers' classes never name one; Towers refuses a skyscraper or a high-rise its
 * tree reaches by another class unless an observation-tower class names it too.
 *
 * Every id is one the place kinds already read: Q11303, the high-rise and the
 * observation and television tower classes in `towers/classes.ts`, the place
 * of worship in `squares/classes.ts`.
 */

import type { PoolRoot } from '../places/gather.js';
import { why } from '@tyr/shared/admission';
import { notThis, type PlaceKindDeclaration } from '../places/declaredKind.js';
import { typeValues, type PlaceTypeOf } from '@tyr/shared/placeTypes';

/** The skyscraper class (Q11303), whose tree is the kind's pool and gives the `skyscraper` type. */
export const SKYSCRAPER = 'Q11303';

/**
 * A high-rise building (Q18142), asked for by itself and not by its tree, as
 * Squares & streets asks for the bare thoroughfare: Wikidata files the Burj Al
 * Arab, Marina Bay Sands, Melbourne's Eureka Tower and the Lloyd's building as
 * a high-rise and nothing narrower, while the tree beneath it holds residential
 * and office blocks of every kind. Read off the subset of 2026-12-07, 2,166
 * items carry the class itself; with them in the pool the shared bars admit 19
 * a skyscraper class never names (#1857).
 */
export const HIGH_RISE = 'Q18142';

/**
 * The Seven Sisters (Q521935), Moscow's Stalinist high-rises, asked for by
 * itself: Wikidata files the main building of Moscow State University as one of
 * the Seven Sisters, an architectural landmark and a vertical campus, and as no
 * skyscraper or high-rise (#1857).
 */
export const SEVEN_SISTERS = 'Q521935';

/** The root the candidates are asked by. A label is singular: the progress line adds the plural. */
export const SKYSCRAPER_ROOTS: readonly PoolRoot[] = [{ qid: SKYSCRAPER, label: 'skyscraper' }];

export const SKYSCRAPER_TYPES = typeValues('skyscrapers');
export type SkyscraperType = PlaceTypeOf<'skyscrapers'>;

/**
 * What another kind offers, or no skyscraper a traveller goes to, with the
 * sentence a refusal names it by. A skyscraper an observation-tower or
 * television-tower class names is Towers', which files it under its
 * observation-tower type (the Oriental Pearl Tower is a TV tower and a
 * skyscraper to Wikidata); a place of worship is Places of worship's, whatever
 * its height. A casino, a casino hotel among them, is a place to gamble and not
 * a building a traveller looks at or goes up: Wikidata types the Bellagio, the
 * Venetian and MGM Grand Las Vegas skyscrapers, and on the subset of 2026-12-07
 * the bars admitted 31 casinos, 25 of them on the Strip and in downtown Las
 * Vegas. Marina Bay Sands, a casino hotel to Wikidata, is refused with them; its
 * deck, the SkyPark, is an item of its own (#1857).
 */
const OTHER_KINDS: PlaceKindDeclaration<SkyscraperType>['others'] = {
  observationTower: notThis('Q1440300', 'observation tower'),
  televisionTower: notThis('Q11166728', 'television tower'),
  worship: notThis('Q1370598', 'place of worship'),
  casino: notThis('Q133215', 'casino'),
};

/**
 * Skyscrapers, declared: every class under the skyscraper, the bare high-rise
 * and the Seven Sisters are the kind's. The classes give the `skyscraper`
 * type, and `decks.ts` the `observation-deck` type once the tiers decide.
 */
export const SKYSCRAPERS_DECLARATION: PlaceKindDeclaration<SkyscraperType> = {
  name: 'skyscrapers',
  what: 'a skyscraper',
  logPrefix: '[Skyscrapers]',
  tag: 'skyscraper',
  types: SKYSCRAPER_TYPES,
  fallback: 'skyscraper',
  pool: SKYSCRAPER_ROOTS,
  place: { roots: [SKYSCRAPER], classes: [HIGH_RISE, SEVEN_SISTERS] },
  typeClasses: {},
  others: OTHER_KINDS,
  noClass: { why: why('no-class') },
};
