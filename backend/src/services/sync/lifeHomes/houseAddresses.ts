/**
 * The two addresses a run of Famous people's houses writes on a house's record
 * (#1193, ADR-0312): what Wikidata says of its item, and what the map says of
 * the marker at it, one that became the house (`controllers/experience/lifeHouseJoin.ts`)
 * and that no run of the markers reads any more. Which of them is shown is the
 * catalogue's rule, and a curator's own comes before both.
 *
 * The map's is given only by a marker that marks the life of the house's own
 * people by the kept answer (`lifeMarkers/readingStore.ts`), so this run asks
 * Jev nothing of markers. Where that cannot be told of a marker at the house,
 * the address it holds stands.
 */

import { distanceMeters } from '@tyr/shared/moves';
import { LIFE_HOMES_SOURCE_ID } from '@tyr/shared/commemorates';
import { pool } from '../../../db/index.js';
import type { AddressOrigin, AddressSaid } from '../../../db/recordAddressWriter.js';
import type { ListedPerson } from '../../famousPeople/people.js';
import { layerState } from '../../dumps/osm/layerTables.js';
import { LIFE_QUESTION_VERSION } from '../../jev/lifeQuestion.js';
import { JEV_MODEL } from '../../jev/jevClient.js';
import { addressesOf } from '../lifeMarkers/addressStore.js';
import { readLifeMarkers, type LifeMarker } from '../lifeMarkers/candidates.js';
import { ONE_PLACE_METERS } from '../lifeMarkers/choice.js';
import type { House, LifePlace } from '../lifeMarkers/houses.js';
import { pairKey } from '../lifeMarkers/pairs.js';
import { admits, type PairReading } from '../lifeMarkers/reading.js';
import { databaseReadings } from '../lifeMarkers/readingStore.js';
import { ADDRESSED_SOURCES } from '../passes.js';
import { addressTally, heldAddresses, writeSaidAddress, type Held, type Said } from '../recordAddresses.js';
import { fromWikidata, noneAtSites, placesHeld, renewWikidataAddresses, type HeldPlace, type RecordToRenew } from '../wikidataAddresses.js';
import type { AddressTally } from '../types.js';

const ORIGINS = ['wikidata', 'osm'] as const satisfies readonly AddressOrigin[];

export type HouseAddresses = Readonly<Record<AddressOrigin, Said>>;

export const NO_ADDRESSES: HouseAddresses = { wikidata: new Map(), osm: new Map() };

/** Whose life a marker marks by the kept answers; `unsure` where one of its people has no answer, as at a marker the map gives no words of. */
interface MarkedLives {
  marker: Pick<LifeMarker, 'ref' | 'lon' | 'lat'>;
  named: string[];
  lives: string[];
  unsure: boolean;
}

export function livesMarked(markers: readonly LifeMarker[], readings: ReadonlyMap<string, PairReading>): MarkedLives[] {
  return markers.map((marker) => {
    const named = marker.people.map(({ wikidata }) => wikidata);
    const readingOf = (person: string) => (marker.inscription === null ? undefined : readings.get(pairKey(person, marker.inscription)));
    return { marker, named, lives: named.filter(person => admits(readingOf(person))), unsure: named.some(person => readingOf(person) === undefined) };
  });
}

/** What the markers at a house say of its address. */
interface AtHouse {
  /** The markers that are it, that whose address it holds first, then the nearest. */
  markers: Array<{ ref: string; away: number }>;
  /** Whether one more may be it, and nothing says. */
  unsure: boolean;
}

/** Which house each marker is, the one that holds its address or else the nearest: of the house's own people, within 150 m, and not set apart by a curator. */
export function markersAtHouses(
  houses: readonly House[], marked: readonly MarkedLives[], holds: (house: string, marker: string) => boolean, apart: (house: string, marker: string) => boolean,
): Map<string, AtHouse> {
  const at = new Map<string, AtHouse>(houses.map(({ externalId }) => [externalId, { markers: [], unsure: false }]));
  for (const { marker, named, lives, unsure } of marked) {
    const [its] = houses.map(house => ({ house, away: distanceMeters(house.lon, house.lat, marker.lon, marker.lat), held: holds(house.externalId, marker.ref) }))
      .filter(({ house, away }) => away <= ONE_PLACE_METERS && !apart(house.externalId, marker.ref)
        && (unsure ? named.some(person => house.people.includes(person)) : lives.length > 0 && lives.every(person => house.people.includes(person))))
      .sort((a, b) => Number(b.held) - Number(a.held) || a.away - b.away);
    if (!its) continue;
    const there = at.get(its.house.externalId)!;
    // An answer is missing of a marker with no words too, and the address the house holds of it says it is the one.
    if (unsure && !its.held) there.unsure = true;
    else there.markers.push({ ref: marker.ref, away: its.away });
  }
  for (const [house, { markers }] of at) {
    markers.sort((a, b) => Number(holds(house, b.ref)) - Number(holds(house, a.ref)) || a.away - b.away || (a.ref < b.ref ? -1 : 1));
  }
  return at;
}

/** The first address the markers of a house give; null where none does, and undefined where one that might was not looked at. */
export function addressAt({ markers, unsure }: AtHouse, addresses: Said): AddressSaid | null | undefined {
  const given = markers.map(({ ref }) => addresses.get(ref));
  return given.find(address => address) ?? (unsure || given.includes(undefined) ? undefined : null);
}

/** What the map says of the marker at each house; nothing where no layer is held. */
async function fromTheMap(
  houses: readonly House[], listed: ReadonlyMap<string, ListedPerson>, held: Held, markerPlaces: readonly LifePlace[], places: ReadonlyMap<string, HeldPlace>,
): Promise<Said> {
  if (!await layerState()) return new Map();
  const markers = (await readLifeMarkers(listed))
    .filter(marker => houses.some(house => distanceMeters(house.lon, house.lat, marker.lon, marker.lat) <= ONE_PLACE_METERS));
  const readings = new Map((await databaseReadings.kept([...listed.keys()], LIFE_QUESTION_VERSION, JEV_MODEL))
    .map(({ person, inscription, ...reading }) => [pairKey(person, inscription), reading]));
  const addresses = await addressesOf(markers);
  const apartFrom = new Map(markerPlaces.map(({ externalId, apartFrom: others }) => [externalId, others]));
  const at = markersAtHouses(houses, livesMarked(markers, readings),
    (house, marker) => {
      const readFrom = held.get(house)?.osm?.readFrom;
      return readFrom !== undefined && addresses.get(marker)?.readFrom === readFrom;
    },
    (house, marker) => apartFrom.get(marker)?.includes(places.get(house)?.id ?? -1) ?? false);
  return new Map([...at].flatMap(([house, found]) => {
    const address = addressAt(found, addresses);
    return address === undefined ? [] : [[house, address] as const];
  }));
}

/** What both sources say of the addresses of `houses`, and what that changes on the records. */
export async function addressesOfHouses(
  houses: readonly House[], listed: ReadonlyMap<string, ListedPerson>, markerPlaces: readonly LifePlace[], readAt: string,
): Promise<{ said: HouseAddresses; tally: Record<AddressOrigin, AddressTally> }> {
  const held = await heldAddresses(LIFE_HOMES_SOURCE_ID);
  const places = await placesHeld(LIFE_HOMES_SOURCE_ID, houses.map(({ externalId }) => externalId));
  const said = {
    wikidata: noneAtSites(await fromWikidata(LIFE_HOMES_SOURCE_ID, houses.map(({ externalId, lon, lat }) => ({ item: externalId, lon, lat })), places, readAt), places),
    osm: noneAtSites(await fromTheMap(houses, listed, held, markerPlaces, places), places),
  };
  const tallyOf = (origin: AddressOrigin) => addressTally(said[origin], item => held.get(item)?.[origin]);
  return { said, tally: { wikidata: tallyOf('wikidata'), osm: tallyOf('osm') } };
}

/** Writes on the house's record what each source says now; one that did not say leaves what is held. */
export async function writeHouseAddresses(item: string, said: HouseAddresses): Promise<void> {
  for (const origin of ORIGINS) await writeSaidAddress(LIFE_HOMES_SOURCE_ID, item, origin, said[origin]);
}

/**
 * Writes what Wikidata says now on every record that holds an address of its,
 * is no house of this run, and is no other run's to renew: that of a house that
 * left the kind, and the bridge that was one, which gets none. One whose item
 * the copy does not hold keeps what it has.
 *
 * An item whose record of a source of `ADDRESSED_SOURCES` at the place holds the
 * address is left to that source's run, whether its kind admits the place or
 * not: that run alone renews a place that left it (`wikidataAddresses.ts`). Only
 * one that is a house of this run too is also written by it, as a house, with
 * the same words from the same copy (#1193).
 */
export async function renewOtherAddresses(ofThisRun: readonly string[], readAt: string): Promise<void> {
  const { rows } = await pool.query<RecordToRenew>(
    `SELECT r.source_id AS "sourceId", r.external_id AS item, ST_X(r.reported_location) AS lon, ST_Y(r.reported_location) AS lat
       FROM record_addresses a JOIN source_records r ON r.id = a.record_id
      WHERE a.origin = 'wikidata' AND r.kind_id IS NOT NULL AND r.reported_location IS NOT NULL
        AND NOT (r.source_id = $1 AND r.external_id = ANY ($2))
        AND NOT EXISTS (SELECT 1 FROM record_addresses its JOIN source_records other ON other.id = its.record_id
                         WHERE its.origin = 'wikidata' AND other.source_id = ANY ($3) AND other.kind_id IS NOT NULL AND other.reported_location IS NOT NULL
                           AND other.experience_id = r.experience_id AND other.external_id = r.external_id)
      ORDER BY r.id`,
    [LIFE_HOMES_SOURCE_ID, ofThisRun, ADDRESSED_SOURCES],
  );
  await renewWikidataAddresses(rows, readAt);
}
