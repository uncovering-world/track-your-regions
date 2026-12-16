/**
 * The classes Towers reads (#1854, ADR-0131): what a tower is, the types a
 * reader filters it by, and the classes that make a candidate another kind's.
 *
 * Every id was checked with `wbgetentities` on 2026-10-22. A tower is visited
 * to climb or to look at, whatever it was built for: a bell tower, a minaret,
 * a pagoda, a clock tower, a TV tower, a fortified tower standing on its own,
 * a tower tomb.
 */

import type { PoolRoot } from '../places/gather.js';
import { why } from '@tyr/shared/admission';
import { notThis, type PlaceKindDeclaration } from '../places/declaredKind.js';
import { PUBLIC_CLOCK_CLASSES } from '../publicArt/classes.js';
import { typeValues, type PlaceTypeOf } from '@tyr/shared/placeTypes';

/** The roots the candidates are asked by, in fame bands on the live service. */
export const TOWER_ROOTS: readonly PoolRoot[] = [
  { qid: 'Q12518', label: 'tower' },
  { qid: 'Q200334', label: 'bell tower' },
  { qid: 'Q48356', label: 'minaret' },
  { qid: 'Q199451', label: 'pagoda' },
  { qid: 'Q853854', label: 'clock tower' },
  { qid: 'Q1440300', label: 'observation tower' },
  { qid: 'Q11166728', label: 'television tower' },
  { qid: 'Q1864226', label: 'campanile' },
  { qid: 'Q2455293', label: 'drum tower' },
];

/**
 * The classes a broadcast transmitter carries, each checked on the dev subset
 * on 2026-11-04 (#2275): a tower that carries these alone, and that nothing on
 * the map or among its statements marks as visited, is a mast (`masts.ts`).
 * Classes, not trees: "transmitter mast" also sits on Sydney Tower and the
 * Skytree beside an observation tower's class.
 */
export const TRANSMITTER_CLASSES: Readonly<Record<string, string>> = {
  Q11166728: 'television tower',
  Q1068623: 'transmitter mast',
  Q190157: 'radio transmitter',
  Q1798641: 'communication tower',
  Q5367899: 'transmitter station',
};

/** The types a tower is filed under, the most telling first (`towerType`). */
export const TOWER_TYPES = typeValues('towers');
export type TowerType = PlaceTypeOf<'towers'>;

/** Each type but the last, and the roots whose trees name it. */
const TYPE_ROOTS: Readonly<Record<Exclude<TowerType, 'tower'>, readonly string[]>> = {
  pagoda: ['Q199451'],
  minaret: ['Q48356'],
  'clock-tower': ['Q853854'],
  // A campanile and a drum tower are bell towers to a reader.
  'bell-tower': ['Q200334', 'Q1864226', 'Q2455293'],
  // A guyed mast (#2275): the KVLY-TV mast is seen from the ground, never climbed.
  // Most masts carry no class that says so, and are filed by `masts.ts`.
  mast: ['Q5622819'],
  // A TV tower is climbed for its deck: the CN Tower is both.
  'observation-tower': ['Q1440300', 'Q11166728'],
  'fortified-tower': ['Q81917'],
};

/**
 * What makes a candidate another kind's, or no place to visit, with the
 * sentence a refusal names it by. A lighthouse, a bridge, a city gate and a
 * gate tower have kinds of their own (ADR-0131 decision 2); a statue is a
 * monument or public art; a skyscraper or a bare high-rise is Skyscrapers' (#1857), and an
 * office building no class of that kind names belongs to no kind.
 */
const OTHER_KINDS: PlaceKindDeclaration<TowerType>['others'] = {
  lighthouse: notThis('Q39715', 'lighthouse'),
  bridge: notThis('Q12280', 'bridge'),
  gate: notThis('Q82117', 'city gate'),
  gateTower: notThis('Q685204', 'gate tower'),
  sculpture: notThis('Q860861', 'sculpture'),
  // A TV or observation tower Wikidata also calls a skyscraper is still a tower
  // (the Oriental Pearl Tower): its type names what it is visited for.
  skyscraper: { ...notThis('Q11303', 'skyscraper'), unlessTyped: ['observation-tower'] },
  officeBuilding: { ...notThis('Q1021645', 'office building'), unlessTyped: ['observation-tower'] },
  towerBlock: { ...notThis('Q18142', 'tower block'), unlessTyped: ['observation-tower'] },
};

/**
 * Never a place to visit as a tower, beside the gone and the unbuilt: ruins.
 * A mast is a tower of its own type, never refused for being one (#2275).
 */
const KILLS: PlaceKindDeclaration<TowerType>['kills'] = {
  ruins: notThis('Q109607', 'ruins'),
};

/**
 * A building complex (Q1497364), the class alone and not its tree: Wikidata
 * files Cœur Défense, a complex of office towers, as a building complex and a
 * tower. The tree holds twin towers, monasteries and convents, and Kharaqan's
 * twin tower tombs are towers a traveller visits (#2136).
 */
const BUILDING_COMPLEX = 'Q1497364';

/** The plain `tower` class, which names a complex's towers by their height alone. */
const PLAIN_TOWER = 'Q12518';

/** A place of worship (Q1370598), whose tower classes may name only its part. */
const WORSHIP_ROOT = 'Q1370598';

/**
 * An archaeological site (Q839954): a nuraghe or a broch is a tower of an
 * ended past and stays Archaeology's (ADR-0131 decision 2), while the Minaret
 * of Jam, a site that is a minaret, is a tower too.
 */
const ARCHAEOLOGICAL_SITE_ROOT = 'Q839954';

/**
 * The tower classes that can name a part of a place of worship rather than
 * the place: Hagia Sophia carries `minaret` (Q48356), and the Meenakshi
 * Temple `gopuram` (Q1435771); a church its `steeple` (Q5191724). A worship
 * building that only these name is refused; a bell tower with a chapel in it
 * stays a tower (Ivan the Great).
 */
const WORSHIP_PART_ROOTS = ['Q48356', 'Q1435771', 'Q5191724'];

/**
 * A sea fort (Q20097897), whose tree reaches the tower tree through the
 * Maunsell fort (Q1911186), filed under `fortified tower` for its legs: HM
 * Fort Roughs, the platform of "Sealand", and the Red Sands and Shivering
 * Sands forts in the Thames Estuary are gun platforms out at sea, not towers
 * a visitor climbs or stands under (#2272). A sea fort another tower class
 * names stays a tower: Fort Denison in Sydney Harbour is a Martello tower.
 */
const SEA_FORT_ROOT = 'Q20097897';

/**
 * Towers, declared (#2318). After the classes of a tower named a candidate,
 * the exceptions, in order:
 * - a public clock no clock-tower class names: Wikidata files the Prague
 *   Astronomical Clock as a bell tower for its bells, and Public art offers it
 *   (#2136). Big Ben and the Tower of the Winds are clock towers;
 * - a building complex that only the plain `tower` class names: Cœur
 *   Défense's office towers (#2136). Bologna's Two Towers, a complex of
 *   inclined towers, stay;
 * - a place of worship whose only tower class names its part (Hagia Sophia's
 *   minarets): Places of worship offers it. A worship class that is itself a
 *   tower class does not make one, since Wikidata files a minaret under
 *   structures of worship and the Qutb Minar is nothing but a minaret;
 * - a sea fort whose only tower class is a sea fort's: HM Fort Roughs is a gun
 *   platform at sea, and Fort Denison, a Martello tower too, stays;
 * - an archaeological site no type of tower names (a nuraghe, a broch):
 *   Archaeology offers it.
 */
export const TOWERS_DECLARATION: PlaceKindDeclaration<TowerType> = {
  name: 'towers',
  what: 'a tower',
  logPrefix: '[Towers]',
  tag: 'tower',
  types: TOWER_TYPES,
  fallback: 'tower',
  pool: TOWER_ROOTS,
  place: { roots: TOWER_ROOTS.map((root) => root.qid) },
  typeClasses: Object.fromEntries(Object.entries(TYPE_ROOTS).map(([type, roots]) => [type, { roots }])),
  kills: KILLS,
  others: OTHER_KINDS,
  noClass: { why: why('no-class') },
  trees: {
    publicClock: { classes: Object.keys(PUBLIC_CLOCK_CLASSES) },
    buildingComplex: { classes: [BUILDING_COMPLEX] },
    plainTower: { classes: [PLAIN_TOWER] },
    worship: { roots: [WORSHIP_ROOT] },
    worshipParts: { roots: WORSHIP_PART_ROOTS },
    seaFort: { roots: [SEA_FORT_ROOT] },
    archaeologicalSite: { roots: [ARCHAEOLOGICAL_SITE_ROOT] },
  },
  exceptions: [
    { refuse: 'untyped', when: 'publicClock', unlessTyped: ['clock-tower'], why: why('another-kind', { class: 'Q5275', label: 'astronomical clock', kindId: 3 }) },
    { refuse: 'only', when: 'buildingComplex', only: 'plainTower', why: why('not-this-kind', { class: BUILDING_COMPLEX, label: 'building complex' }) },
    { refuse: 'only', when: 'worship', outsideKind: true, only: 'worshipParts', why: why('not-this-kind', { class: WORSHIP_ROOT, label: 'place of worship with a tower' }) },
    { refuse: 'only', only: 'seaFort', why: why('not-this-kind', { class: SEA_FORT_ROOT, label: 'sea fort' }) },
    { refuse: 'untyped', when: 'archaeologicalSite', why: why('not-this-kind', { class: ARCHAEOLOGICAL_SITE_ROOT, label: 'archaeological site' }) },
  ],
};
