/**
 * What Towers admits and what it leaves to another kind (#1854), asked on real
 * entities with the classes Wikidata gave them on 2026-10-22 (the clocks and
 * the building complexes on 2026-10-30, #2136; the sea forts on the subset of
 * 2026-11-02, #2272; the KVLY-TV mast on the subset of 2026-11-04, #2275), so a rule that passes here has been tried on the places
 * a traveller would name.
 */

import { why } from '@tyr/shared/admission';
import { describe, it, expect } from 'vitest';
import { PUBLIC_CLOCK_CLASSES } from '../publicArt/classes.js';
import { towerVerdict, type TowerFacts, type TowerTrees } from './kind.js';

const TOWER = 'Q12518';
const BELL_TOWER = 'Q200334';
const CHURCH_TOWER = 'Q72926449';
const STEEPLE = 'Q5191724';
const FREE_STANDING_TOWER = 'Q127038589';
const INCLINED_TOWER = 'Q797765';
const MINARET = 'Q48356';
const PAGODA = 'Q199451';
const CLOCK_TOWER = 'Q853854';
const OBSERVATION_TOWER = 'Q1440300';
const TELEVISION_TOWER = 'Q11166728';
const FORTIFIED_TOWER = 'Q81917';
const NURAGHE = 'Q688292';
const SKYSCRAPER = 'Q11303';
const LIGHTHOUSE = 'Q39715';
const ANCIENT_LIGHTHOUSE = 'Q3378136';
const GUYED_MAST = 'Q5622819';
const DESTROYED = 'Q19860854';
const MUSEUM = 'Q33506';
const RELIGIOUS_MUSEUM = 'Q92755865';
const CHURCH_BUILDING = 'Q16970';
const MOSQUE = 'Q32815';
const MINOR_BASILICA = 'Q120560';
const ARCHAEOLOGICAL_SITE = 'Q839954';
const MONUMENT = 'Q4989906';
const LANDMARK = 'Q2319498';
const BUILDING_COMPLEX = 'Q1497364';
const ASTRONOMICAL_CLOCK = 'Q5275';
const CARILLON = 'Q505174';
const TWIN_TOWERS = 'Q118896406';
const LATTICE_TOWER = 'Q1440476';
const TRANSMITTER_MAST = 'Q1068623';
const COMMUNICATION_TOWER = 'Q1798641';
const SEA_FORT = 'Q20097897';
const MAUNSELL_FORT = 'Q1911186';
const MARTELLO_TOWER = 'Q91285';
const MILITARY_MUSEUM = 'Q2772772';
const ISLAND = 'Q23442';

const none = new Set<string>();
const MAUSOLEUM = 'Q162875';

const trees: TowerTrees = {
  place: new Set([
    TOWER, BELL_TOWER, CHURCH_TOWER, STEEPLE, FREE_STANDING_TOWER, INCLINED_TOWER, MINARET, PAGODA,
    CLOCK_TOWER, OBSERVATION_TOWER, TELEVISION_TOWER, FORTIFIED_TOWER, NURAGHE, LATTICE_TOWER,
    TRANSMITTER_MAST, COMMUNICATION_TOWER, MAUNSELL_FORT, MARTELLO_TOWER,
  ]),
  types: {
    pagoda: new Set([PAGODA]),
    minaret: new Set([MINARET]),
    'clock-tower': new Set([CLOCK_TOWER]),
    'bell-tower': new Set([BELL_TOWER, CHURCH_TOWER, STEEPLE]),
    mast: new Set([GUYED_MAST]),
    'observation-tower': new Set([OBSERVATION_TOWER, TELEVISION_TOWER]),
    'fortified-tower': new Set([FORTIFIED_TOWER, MAUNSELL_FORT, MARTELLO_TOWER]),
  },
  others: {
    lighthouse: new Set([LIGHTHOUSE, ANCIENT_LIGHTHOUSE]),
    bridge: none, gate: none, gateTower: none, sculpture: none,
    skyscraper: new Set([SKYSCRAPER]),
    officeBuilding: none, towerBlock: none,
  },
  kills: { proposed: none, ruins: none },
  noClass: {}, shared: {},
  named: {
    publicClock: new Set(Object.keys(PUBLIC_CLOCK_CLASSES)),
    buildingComplex: new Set([BUILDING_COMPLEX]),
    plainTower: new Set([TOWER]),
    // Wikidata files a minaret under structures of worship.
    worship: new Set([CHURCH_BUILDING, MOSQUE, MINOR_BASILICA, MINARET]),
    archaeologicalSite: new Set([ARCHAEOLOGICAL_SITE]),
    worshipParts: new Set([MINARET, STEEPLE]),
    // A Maunsell fort is a sea fort, and Wikidata files it under fortified towers too.
    seaFort: new Set([SEA_FORT, MAUNSELL_FORT]),
  },
};

const at = (classes: string[]): TowerFacts => ({ classes, onEarth: true, lat: 1, lon: 1 });

describe('towerVerdict', () => {
  it.each([
    ['the Eiffel Tower', [LATTICE_TOWER, OBSERVATION_TOWER, LANDMARK], 'observation-tower'],
    ['the Tokyo Skytree, a TV tower and a transmitter mast with a deck', [OBSERVATION_TOWER, TELEVISION_TOWER, TRANSMITTER_MAST, COMMUNICATION_TOWER], 'observation-tower'],
    ['Fort Denison, a sea fort that is a Martello tower', [MILITARY_MUSEUM, SEA_FORT, ISLAND, MARTELLO_TOWER], 'fortified-tower'],
    ['the Leaning Tower of Pisa, a museum too', [MUSEUM, RELIGIOUS_MUSEUM, CHURCH_TOWER, INCLINED_TOWER, FREE_STANDING_TOWER], 'bell-tower'],
    ['Big Ben, a clock tower before a steeple', [CLOCK_TOWER, STEEPLE, INCLINED_TOWER], 'clock-tower'],
    ['the Giralda, a steeple no church class names', [STEEPLE, MONUMENT], 'bell-tower'],
    ['the Galata Tower, a museum too', [TOWER, MUSEUM], 'tower'],
    ['Ivan the Great, a bell tower with a church in it', [CHURCH_BUILDING, BELL_TOWER, LANDMARK], 'bell-tower'],
    ['the Minaret of Jam, a site that is a minaret', [MINARET, ARCHAEOLOGICAL_SITE], 'minaret'],
    ['the Qutb Minar, a minaret and nothing else', [MINARET], 'minaret'],
    ['Monar Jonban, a mausoleum with minarets', [MAUSOLEUM, MINARET], 'minaret'],
    ['the Oriental Pearl Tower, a TV tower Wikidata also calls a skyscraper', [SKYSCRAPER, OBSERVATION_TOWER, TELEVISION_TOWER], 'observation-tower'],
    ['Hoằng Phúc pagoda, whose fame is the line\'s to judge', [PAGODA], 'pagoda'],
    // #2275: a mast is a tower of its own type, never refused for being one.
    ['the KVLY-TV mast, a guyed mast before a communication tower', [GUYED_MAST, LATTICE_TOWER, COMMUNICATION_TOWER], 'mast'],
  ])('admits %s', (_name, classes, type) => {
    expect(towerVerdict(at(classes), trees)).toEqual({ pass: true, type });
  });

  it.each([
    ['Bologna\'s Two Towers, a complex of inclined towers', [INCLINED_TOWER, BUILDING_COMPLEX], 'tower'],
    ['the Kharaqan Towers, twin tower tombs', [MAUSOLEUM, TOWER, TWIN_TOWERS], 'tower'],
    ['an astronomical clock that is a clock tower', [ASTRONOMICAL_CLOCK, CARILLON, CLOCK_TOWER], 'clock-tower'],
  ])('admits %s, which a building complex or a public clock class does not refuse', (_name, classes, type) => {
    expect(towerVerdict(at(classes), trees)).toEqual({ pass: true, type });
  });

  it.each([
    ['the Tower of Hercules, a lighthouse', [ANCIENT_LIGHTHOUSE, MONUMENT, FORTIFIED_TOWER, LIGHTHOUSE], why('not-this-kind', { class: 'Q39715', label: 'lighthouse' })],
    ['the Burj Khalifa, a skyscraper', [SKYSCRAPER, LANDMARK], why('not-this-kind', { class: 'Q11303', label: 'skyscraper' })],
    ['Hagia Sophia, a mosque with minarets', [MINOR_BASILICA, MOSQUE, MUSEUM, CHURCH_BUILDING, MINARET], why('not-this-kind', { class: 'Q1370598', label: 'place of worship with a tower' })],
    ['Su Nuraxi, a nuraghe', [ARCHAEOLOGICAL_SITE, NURAGHE, MUSEUM], why('not-this-kind', { class: 'Q839954', label: 'archaeological site' })],
    ['a monument no tower class names', [MONUMENT], why('no-class')],
    ['Cœur Défense, a complex of office towers', [TOWER, BUILDING_COMPLEX], why('not-this-kind', { class: 'Q1497364', label: 'building complex' })],
    ['the Prague Astronomical Clock, filed as a bell tower for its bells', [ASTRONOMICAL_CLOCK, BELL_TOWER], why('another-kind', { class: 'Q5275', label: 'astronomical clock', kindId: 3 })],
    ['HM Fort Roughs, the sea fort of "Sealand"', [MAUNSELL_FORT], why('not-this-kind', { class: 'Q20097897', label: 'sea fort' })],
    ['the Red Sands Fort, a Maunsell fort', [MAUNSELL_FORT], why('not-this-kind', { class: 'Q20097897', label: 'sea fort' })],
  ])('refuses %s', (_name, classes, reason) => {
    expect(towerVerdict(at(classes), trees)).toEqual({ pass: false, why: reason });
  });

  it('admits the Warsaw radio mast, collapsed in 1991: a tower that went keeps its record, and its periods end (#2649)', () => {
    expect(towerVerdict(at([TOWER, GUYED_MAST, DESTROYED]), trees)).toEqual({ pass: true, type: 'mast' });
  });

  it('refuses a tower with no point on Earth', () => {
    expect(towerVerdict({ classes: [TOWER], onEarth: true, lat: null, lon: null }, trees))
      .toEqual({ pass: false, why: why('no-coordinate') });
    expect(towerVerdict({ classes: [TOWER], onEarth: false, lat: 1, lon: 1 }, trees))
      .toEqual({ pass: false, why: why('off-earth') });
  });
});
