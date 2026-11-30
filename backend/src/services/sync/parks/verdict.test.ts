/**
 * What Parks & gardens admits and what it leaves to another kind (#2254),
 * asked on real entities with the classes the local Wikidata subset gave them
 * on 2026-11-03.
 */

import { why } from '@tyr/shared/admission';
import { describe, it, expect } from 'vitest';
import { parkVerdict, type ParkFacts, type ParkTrees } from './kind.js';

const PARK = 'Q22698';
const GARDEN = 'Q1107656';
const URBAN_PARK = 'Q22746';
const BOTANICAL_GARDEN = 'Q167346';
const HERBARIUM = 'Q181916';
const URBAN_GARDEN = 'Q56478984';
const DAIMYO_GARDEN = 'Q11433351';
const JAPANESE_STROLLING_GARDEN = 'Q11420231';
const JAPANESE_GARDEN = 'Q15835';
const HISTORIC_GARDEN_SPAIN = 'Q14946335';
const GIARDINO_ALL_ITALIANA = 'Q12781';
const HANGING_GARDEN = 'Q2332212';
const TOKYO_METROPOLITAN_PARK = 'Q95977092';
const LINEAR_PARK = 'Q6553474';
const ELEVATED_PARK = 'Q30326995';
const BAMBOO_GROVE = 'Q11599236';
const GARDEN_SQUARE = 'Q2026833';
const SQUARE = 'Q174782';
const AMUSEMENT_PARK = 'Q194195';
const THEME_PARK = 'Q2416723';
const ZOO = 'Q43501';
const PROTECTED_AREA_OF_RUSSIA = 'Q1959314';
const NATIONAL_PARK = 'Q46169';
const BUDDHIST_TEMPLE = 'Q5393308';
const CEMETERY = 'Q39614';
const ARCHAEOLOGICAL_SITE = 'Q839954';
const TELL = 'Q755017';
const PALACE = 'Q16560';
const DETACHED_PALACE = 'Q11659483';
const HISTORIC_HOUSE_MUSEUM = 'Q2087181';
const ENGLISH_COUNTRY_HOUSE = 'Q1343246';
const MUSEUM = 'Q33506';
const ESTATE = 'Q12292478';
const ARCHITECTURAL_ENSEMBLE = 'Q1497375';
const DESTROYED = 'Q19860854';
const WONDER = 'Q66108498';
const ROAD = 'Q34442';

const none = new Set<string>();
const botanical = new Set([BOTANICAL_GARDEN]);
const gardens = new Set([URBAN_GARDEN, DAIMYO_GARDEN, JAPANESE_STROLLING_GARDEN, JAPANESE_GARDEN, HISTORIC_GARDEN_SPAIN, GIARDINO_ALL_ITALIANA, HANGING_GARDEN, GARDEN]);
const trees: ParkTrees = {
  place: new Set([
    PARK, URBAN_PARK, TOKYO_METROPOLITAN_PARK, LINEAR_PARK, ELEVATED_PARK, BAMBOO_GROVE, GARDEN_SQUARE,
    AMUSEMENT_PARK, THEME_PARK, ZOO, NATIONAL_PARK, ...botanical, ...gardens,
  ]),
  types: { 'botanical-garden': botanical, garden: gardens },
  kills: { proposed: none, underConstruction: none },
  others: {
    nationalPark: new Set([NATIONAL_PARK]), statePark: none, provincialPark: none,
    worship: new Set([BUDDHIST_TEMPLE]), cemetery: new Set([CEMETERY]),
  },
  shared: {
    // Wikidata files the linear park under protected areas.
    protectedArea: new Set([PROTECTED_AREA_OF_RUSSIA, LINEAR_PARK, NATIONAL_PARK]),
    zoo: new Set([ZOO]), amusementPark: new Set([AMUSEMENT_PARK, THEME_PARK]), miniaturePark: none,
    square: new Set([SQUARE, GARDEN_SQUARE]), sportsVenue: none, sportsPark: none, outdoorGym: none, golfCourse: none,
    businessPark: none, industrialPark: none, sittingOutArea: none, allotment: none, communityGarden: none,
  },
  noClass: {},
  named: {
    archaeologicalSite: new Set([ARCHAEOLOGICAL_SITE, TELL]),
    residence: new Set([PALACE, DETACHED_PALACE, HISTORIC_HOUSE_MUSEUM, ENGLISH_COUNTRY_HOUSE]),
    plain: new Set([PARK, GARDEN]),
    plainGarden: new Set([GARDEN]),
  },
};

const at = (classes: string[]): ParkFacts => ({ classes, onEarth: true, lat: 1, lon: 1 });

describe('parkVerdict', () => {
  it.each([
    ['Central Park, an urban park', [URBAN_PARK], 'park'],
    ['Kew Gardens, a botanical garden and a garden', [BOTANICAL_GARDEN, HERBARIUM, GARDEN], 'botanical-garden'],
    ['the Jardin du Luxembourg, an urban park and an urban garden', [URBAN_PARK, URBAN_GARDEN], 'garden'],
    ['Kenroku-en, a daimyō garden', [DAIMYO_GARDEN, JAPANESE_STROLLING_GARDEN], 'garden'],
    ['Boboli, a garden Wikidata files as a museum too', [GIARDINO_ALL_ITALIANA, MUSEUM], 'garden'],
    ['Gorky Park, an amusement park and a protected area but a park', [AMUSEMENT_PARK, PARK, PROTECTED_AREA_OF_RUSSIA], 'park'],
    ['the High Line, a linear park and an urban park', [URBAN_PARK, LINEAR_PARK, ELEVATED_PARK], 'park'],
    ['the Lustgarten, a square and a park', [SQUARE, PARK], 'park'],
    ['the Generalife, a palace and a Historic Garden of Spain', [PALACE, HISTORIC_GARDEN_SPAIN], 'garden'],
    ['Hamarikyu, a Japanese garden and a detached palace', [JAPANESE_GARDEN, TOKYO_METROPOLITAN_PARK, DETACHED_PALACE], 'garden'],
    ['Tsaritsyno, a palace and a park', [PALACE, ESTATE, PARK], 'park'],
    ['Arashiyama\'s Bamboo Forest, a bamboo grove', [BAMBOO_GROVE], 'park'],
  ])('admits %s', (_name, classes, type) => {
    expect(parkVerdict(at(classes), trees)).toEqual({ pass: true, type });
  });

  it.each([
    ['the Simien Mountains National Park, a national park and a park', [NATIONAL_PARK, PARK], why('not-this-kind', { class: 'Q46169', label: 'national park' })],
    ['Kinkaku-ji, a Japanese garden and a Buddhist temple', [JAPANESE_GARDEN, BUDDHIST_TEMPLE], why('not-this-kind', { class: 'Q1370598', label: 'place of worship' })],
    ['Ohlsdorf Cemetery, a cemetery and a park', [CEMETERY, PARK], why('not-this-kind', { class: 'Q39614', label: 'cemetery' })],
    ['Russell Square, a garden square', [GARDEN_SQUARE], why('another-kind', { class: 'Q174782', label: 'square', kindId: 9 })],
    ['Disneyland, a theme park', [THEME_PARK], why('not-this-kind', { class: 'Q194195', label: 'amusement park' })],
    ['the Jardin d\'Acclimatation, an amusement park and a zoo', [AMUSEMENT_PARK, ZOO], why('not-this-kind', { class: 'Q43501', label: 'zoo' })],
    ['Alacahöyük, a site and a tell Wikidata files as a park', [ARCHAEOLOGICAL_SITE, TELL, PARK], why('not-this-kind', { class: 'Q839954', label: 'archaeological site' })],
    ['the Alhambra, a palace and a garden', [ARCHITECTURAL_ENSEMBLE, PALACE, GARDEN], why('not-this-kind', { class: 'Q16560', label: 'palace, house or castle with its garden' })],
    ['Blenheim Palace, a country house and a garden', [HISTORIC_HOUSE_MUSEUM, ENGLISH_COUNTRY_HOUSE, GARDEN], why('not-this-kind', { class: 'Q16560', label: 'palace, house or castle with its garden' })],
    ['a road no class of the kind names', [ROAD], why('no-class')],
  ])('refuses %s', (_name, classes, reason) => {
    expect(parkVerdict(at(classes), trees)).toEqual({ pass: false, why: reason });
  });

  it('admits the Hanging Gardens of Babylon, destroyed: a garden that went keeps its record, and its periods end (#2649)', () => {
    expect(parkVerdict(at([HANGING_GARDEN, WONDER, DESTROYED]), trees)).toEqual({ pass: true, type: 'garden' });
  });

  it('refuses a place with no point on Earth', () => {
    expect(parkVerdict({ classes: [URBAN_PARK], onEarth: true, lat: null, lon: null }, trees))
      .toEqual({ pass: false, why: why('no-coordinate') });
  });
});
