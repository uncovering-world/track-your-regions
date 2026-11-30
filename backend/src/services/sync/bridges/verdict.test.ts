/**
 * What Bridges & engineering marvels admits and what it leaves out (#1860,
 * #1947), asked on real entities with the classes Wikidata gave them on
 * 2026-10-22, and for the locks and lifts on 2026-10-24 (the local subset).
 */

import { why } from '@tyr/shared/admission';
import { describe, it, expect } from 'vitest';
import { CANAL as CANAL_REFUSAL } from './classes.js';
import { bridgeVerdict, type BridgeFacts, type BridgeTrees } from './kind.js';

const BRIDGE = 'Q12280';
const STONE_BRIDGE = 'Q3397526';
const ARCH_BRIDGE = 'Q158438';
const FOOTBRIDGE = 'Q1068842';
const ROMAN_BRIDGE = 'Q1223230';
const CONCRETE_BRIDGE = 'Q3397516';
const BRIDGE_TUNNEL = 'Q5456378';
const AQUEDUCT = 'Q474';
const ROMAN_AQUEDUCT = 'Q13218676';
const NAVIGABLE_AQUEDUCT = 'Q1030403';
const DAM = 'Q12323';
const ARCH_GRAVITY_DAM = 'Q357679';
const CANAL = 'Q12284';
const SHIP_CANAL = 'Q949819';
const GRACHT = 'Q523166';
const TUNNEL = 'Q44377';
const LOCK = 'Q105731';
const SEA_LOCK = 'Q81671041';
const FLIGHT_OF_LOCKS = 'Q1784096';
const STAIRCASE_LOCKS = 'Q2239533';
const BOAT_LIFT = 'Q14908';
const INCLINED_PLANE = 'Q912618';
const RAILWAY_TUNNEL = 'Q1311958';
const UNDERSEA_TUNNEL = 'Q1317590';
const METRO_TUNNEL = 'Q41971160';
const HYDRO_STATION = 'Q15911738';
const STREET = 'Q79007';
const ANCIENT_ROMAN_STRUCTURE = 'Q14752696';
const DESTROYED = 'Q19860854';
const PROPOSED_TUNNEL = 'Q27464969';
const UNDER_CONSTRUCTION = 'Q12377751';
const ARCHAEOLOGICAL_SITE = 'Q839954';
const RIVER = 'Q4022';
const RAILWAY_LINE = 'Q728937';
const RAPID_TRANSIT_LINE = 'Q15079663';

const none = new Set<string>();
const bridges = new Set([BRIDGE, STONE_BRIDGE, ARCH_BRIDGE, FOOTBRIDGE, ROMAN_BRIDGE, CONCRETE_BRIDGE, BRIDGE_TUNNEL, NAVIGABLE_AQUEDUCT]);
const aqueducts = new Set([AQUEDUCT, ROMAN_AQUEDUCT, NAVIGABLE_AQUEDUCT]);
const dams = new Set([DAM, ARCH_GRAVITY_DAM]);
// Wikidata files a flight of locks and a navigable aqueduct under canal too.
const canals = new Set([CANAL, SHIP_CANAL, GRACHT, FLIGHT_OF_LOCKS, STAIRCASE_LOCKS, NAVIGABLE_AQUEDUCT]);
const tunnels = new Set([TUNNEL, RAILWAY_TUNNEL, UNDERSEA_TUNNEL, METRO_TUNNEL, BRIDGE_TUNNEL]);
const locks = new Set([LOCK, SEA_LOCK]);
const flights = new Set([FLIGHT_OF_LOCKS, STAIRCASE_LOCKS]);
// A canal inclined plane is filed under boat lift.
const lifts = new Set([BOAT_LIFT, INCLINED_PLANE]);
const inclinedPlanes = new Set([INCLINED_PLANE]);
const trees: BridgeTrees = {
  place: new Set([...bridges, ...aqueducts, ...dams, ...tunnels, ...locks, ...flights, ...lifts]),
  types: {
    aqueduct: aqueducts, bridge: bridges, dam: dams, 'inclined-plane': inclinedPlanes, 'boat-lift': lifts,
    'lock-flight': flights, lock: locks, tunnel: tunnels,
  },
  kills: {
    proposed: none, proposedTunnel: new Set([PROPOSED_TUNNEL]),
    underConstruction: new Set([UNDER_CONSTRUCTION]), ruins: none,
  },
  others: { river: new Set([RIVER]), railwayLine: new Set([RAILWAY_LINE, RAPID_TRANSIT_LINE]) },
  noClass: { [CANAL_REFUSAL.root]: canals },
  shared: {},
  named: { archaeologicalSite: new Set([ARCHAEOLOGICAL_SITE]), powerStation: new Set(['Q159719', HYDRO_STATION]) },
};

const at = (classes: string[]): BridgeFacts => ({ classes, onEarth: true, lat: 1, lon: 1 });

describe('bridgeVerdict', () => {
  it.each([
    ['the Charles Bridge, which Prague also files as a street', [STONE_BRIDGE, ARCH_BRIDGE, FOOTBRIDGE, STREET], 'bridge'],
    ['the Pont du Gard, an aqueduct before a bridge', [ARCH_BRIDGE, STONE_BRIDGE, ROMAN_AQUEDUCT, ROMAN_BRIDGE, ANCIENT_ROMAN_STRUCTURE], 'aqueduct'],
    ['a Roman bridge still standing, though also a site', [BRIDGE, ARCH_BRIDGE, ROMAN_BRIDGE, ARCHAEOLOGICAL_SITE], 'bridge'],
    ['the Magdeburg water bridge', [NAVIGABLE_AQUEDUCT], 'aqueduct'],
    ['the Hong Kong–Zhuhai–Macau link, a bridge before a tunnel', [BRIDGE_TUNNEL], 'bridge'],
    ['the Hoover Dam, a power station too', [ARCH_GRAVITY_DAM, HYDRO_STATION], 'dam'],
    ['the Channel Tunnel', [RAILWAY_TUNNEL, UNDERSEA_TUNNEL], 'tunnel'],
    ['the Falkirk Wheel', [BOAT_LIFT], 'boat-lift'],
    ['the Peterborough Lift Lock, a lift before a lock', [BOAT_LIFT, LOCK], 'boat-lift'],
    ['the Ronquières inclined plane, which Wikidata files under boat lift', [INCLINED_PLANE], 'inclined-plane'],
    ['a staircase of locks, which Wikidata files under canal', [STAIRCASE_LOCKS], 'lock-flight'],
    ['the Caen Hill Locks', [LOCK], 'lock'],
    ['Seattle\'s Ballard Locks, which Wikidata also files as a dam', [LOCK, DAM], 'lock'],
    ['the Kyiv hydroelectric plant, a power station\'s dam a lock passes', [DAM, HYDRO_STATION, LOCK], 'dam'],
  ])('admits %s', (_name, classes, type) => {
    expect(bridgeVerdict(at(classes), trees)).toEqual({ pass: true, type });
  });

  it.each([
    ['the Brenner Base Tunnel, not open yet', [RAILWAY_TUNNEL, PROPOSED_TUNNEL], why('not-built', { class: 'Q27464969', label: 'proposed tunnel' })],
    ['the Fehmarn Belt link, being built', [RAILWAY_TUNNEL, UNDER_CONSTRUCTION], why('not-built', { class: 'Q12377751', label: 'under construction' })],
    ['the Amstel, a river', [RIVER, GRACHT], why('not-this-kind', { class: 'Q4022', label: 'river' })],
    ['the Waterloo & City line', [RAPID_TRANSIT_LINE, METRO_TUNNEL], why('not-this-kind', { class: 'Q728937', label: 'railway line' })],
    ['Aqua Marcia, an aqueduct that stands only as a site', [ROMAN_AQUEDUCT, ARCHAEOLOGICAL_SITE], why('not-this-kind', { class: 'Q839954', label: 'archaeological site' })],
    ['a street no class of the kind names', [STREET], why('no-class')],
    ['the Panama Canal, a long object (#1948)', [SHIP_CANAL], CANAL_REFUSAL.why],
    ['the Canal du Midi', [CANAL], CANAL_REFUSAL.why],
  ])('refuses %s', (_name, classes, reason) => {
    expect(bridgeVerdict(at(classes), trees)).toEqual({ pass: false, why: reason });
  });

  it('admits the Polcevera Viaduct, collapsed in 2018: a work that went keeps its record, and its periods end (#2649)', () => {
    expect(bridgeVerdict(at([CONCRETE_BRIDGE, DESTROYED]), trees)).toEqual({ pass: true, type: 'bridge' });
  });

  it('refuses a work with no point on Earth', () => {
    expect(bridgeVerdict({ classes: [BRIDGE], onEarth: true, lat: null, lon: null }, trees))
      .toEqual({ pass: false, why: why('no-coordinate') });
  });
});
