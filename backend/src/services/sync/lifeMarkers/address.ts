/**
 * The address a marker hangs at (#3462, ADR-0309), told from the OpenStreetMap
 * objects around it: the houses, the points that hold a house number and the
 * named streets. The plaque that says Pushkin lived in this house in 1831
 * hangs on number 53 of Galernaya Street, and 53 is that building's own number.
 *
 * A wrong number sends a visitor to another door, and the street alone never
 * does, so the rule gives a number only where the map leaves no doubt:
 * - **the marker's own** street and number come before anything around it;
 * - **the house** is the building the marker lies in, or else the one whose
 *   wall is nearest, within `WALL_REACH_M`. On the wall between two houses, or
 *   as far from one as from the other, the marker is at both, and only a number
 *   both have is its number;
 * - **its number** is the one everything at the house agrees on: the building's
 *   own number and those of the address points in it, on its wall and before
 *   its door. The building of 12 The Mall in London is drawn as one with 10 to
 *   15 Carlton House Terrace, so Gladstone's plaque there has no number. The
 *   nearest point is no answer: Sully Prudhomme's plaque hangs two metres from
 *   32 rue du Faubourg Poissonnière, and he was born at 34;
 * - **with no number**, the address is the house's name with the street, or the
 *   street alone, or nothing.
 */

/**
 * How far from the marker a wall may stand and still be the wall it hangs on,
 * in metres. Sándor Ferenczi's plaque in Budapest is mapped 6.7 m from the
 * house he worked in, 11 Lisznyai utca. Farther off than that, little on the
 * map says whose wall it is.
 */
export const WALL_REACH_M = 7;
/** How far in front of a house an address point may stand and still be its door's, in metres. */
export const DOOR_REACH_M = 3;
/** How far a street may run from a marker or a door and still be the one it is on, in metres. */
export const STREET_REACH_M = 45;
/**
 * How far from the marker the point may stand that its number is read from, in
 * metres. Samuel Pepys's plaque in London is 23 m from the point of 85 Fleet
 * Street, the house it hangs on. A point 27 m from Georges Clemenceau's in
 * Nantes is that of a door round the corner, on another street than the plaque says.
 */
export const POINT_REACH_M = 25;
/**
 * How much nearer than the next a street must run for the map to say a thing
 * with no street of its own is on it, in metres. The house Charles Dickens was
 * born in, 393 Old Commercial Road in Portsmouth, is 16.1 m from Mill Lane and
 * 16.5 m from its own street.
 */
export const STREET_APART_M = 1;

/** What stands this near a wall hangs on it, in metres, and is at two houses where both walls are. */
const ON_WALL_M = 0.1;
/**
 * How much nearer to one house than to the next a thing off the wall must
 * stand, in metres, for the map to say whose it is. Rosa Luxemburg's plaque in
 * Berlin is mapped on the pavement, half a metre nearer to number 59 than to
 * 58, where she lived.
 */
const APART_M = 0.5;

/**
 * The ways that give an address their name only where no other street is near:
 * an underground car park's drive in Paris is named *Accès Parking Victor Hugo -
 * Pompe*, and a lane in Marseille *Bande cyclable*, both nearer to a plaque than
 * the avenue and the street the house is on.
 */
const SIDE_WAYS: ReadonlySet<string> = new Set(['service', 'cycleway']);

/** A longitude and a latitude. */
export type Position = readonly [number, number];

/** An object of the map near a marker, with every ring or line it is drawn by; a point is one line of one position. */
export interface MapObject {
  /** The object, as `way/76628542`. */
  ref: string;
  tags: Readonly<Record<string, string>>;
  lines: readonly (readonly Position[])[];
}

/** What stands around a marker, told apart by what the rule asks of it. */
export interface Surroundings {
  /** The marker itself, whose tags may hold its address. */
  marker: MapObject | null;
  /** The areas tagged as a building. */
  buildings: readonly MapObject[];
  /** The points that hold a house number. */
  addressPoints: readonly MapObject[];
  /** The named streets, as lines or as the edges of a pedestrian area. */
  streets: readonly MapObject[];
}

/** The address of one marker. All of it is null where the map gives none. */
export interface MarkerAddress {
  street: string | null;
  streetEn: string | null;
  houseNumber: string | null;
  houseName: string | null;
  houseNameEn: string | null;
  /** The object the address was read from: the one that holds the number, else the named house, else the one that says the street. */
  readFrom: string | null;
}

const METRES_PER_DEGREE = 111_320;

/** Metres east and north of the marker. */
type Local = readonly [number, number];

/** `object`'s lines as metres around `at`: over a hundred metres the ground is flat. */
function around(at: Position, object: MapObject): Local[][] {
  const east = METRES_PER_DEGREE * Math.cos((at[1] * Math.PI) / 180);
  return object.lines.map(line => line.map(([lon, lat]) => [(lon - at[0]) * east, (lat - at[1]) * METRES_PER_DEGREE] as const));
}

/** How far the stretch from `a` to `b` passes from the origin. */
function stretchDistance(a: Local, b: Local): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const length = dx * dx + dy * dy;
  const along = length === 0 ? 0 : Math.max(0, Math.min(1, -(a[0] * dx + a[1] * dy) / length));
  return Math.hypot(a[0] + along * dx, a[1] + along * dy);
}

/** How far `object`'s nearest line passes from `at`, in metres. */
function lineDistance(at: Position, object: MapObject): number {
  return Math.min(...around(at, object).flatMap(line => line.slice(1).map((point, i) => stretchDistance(line[i], point))));
}

/** Whether `at` lies in the ground `area`'s rings enclose, a courtyard being outside. */
function liesIn(at: Position, area: MapObject): boolean {
  const crossings = around(at, area).flatMap(ring => ring.slice(1).filter((to, i) => {
    const from = ring[i];
    return (from[1] > 0) !== (to[1] > 0) && from[0] - (from[1] * (to[0] - from[0])) / (to[1] - from[1]) > 0;
  }));
  return crossings.length % 2 === 1;
}

/**
 * The buildings `at` stands at: the nearest within `reach` metres, one it lies
 * in being at none, and any other the map does not tell from it, as the two
 * houses a party wall parts are.
 */
function standsAt(at: Position, buildings: readonly MapObject[], reach: number): MapObject[] {
  const near = buildings
    .map(building => ({ building, metres: liesIn(at, building) ? 0 : lineDistance(at, building) }))
    .sort((a, b) => a.metres - b.metres);
  const least = near[0]?.metres ?? Infinity;
  if (least > reach) return [];
  const apart = least <= ON_WALL_M ? ON_WALL_M : APART_M;
  return near.filter(({ metres }) => metres < least + apart).map(({ building }) => building);
}

/** A street's name as it is compared: letter case and kinds of space aside. */
const spelt = (name: string): string => name.normalize('NFKC').toLowerCase().replaceAll(/\s+/g, ' ').trim();

/** The named streets within reach of `at`, nearest first and each once, the side ways after all others. */
function streetsNear(at: Position, streets: readonly MapObject[], reach = STREET_REACH_M): Array<{ street: MapObject; metres: number; side: boolean }> {
  const near = streets
    .map(street => ({ street, metres: lineDistance(at, street), side: SIDE_WAYS.has(street.tags.highway) }))
    .filter(({ metres }) => metres <= reach)
    .sort((a, b) => Number(a.side) - Number(b.side) || a.metres - b.metres);
  return near.filter(({ street }, i) => near.findIndex(each => spelt(each.street.tags.name) === spelt(street.tags.name)) === i);
}

/** The streets the map draws near the marker, by their names as compared, nearest first. */
type Streets = ReadonlyMap<string, { street: MapObject; metres: number }>;

/** The name of the street `at` is plainly on: the nearest, where the next is `STREET_APART_M` farther. */
function plainStreet(at: Position, streets: readonly MapObject[]): string | null {
  const [nearest, next] = streetsNear(at, streets);
  const plain = nearest && (!next || (next.side && !nearest.side) || next.metres - nearest.metres >= STREET_APART_M);
  return plain ? nearest.street.tags.name : null;
}

/** The street an object's tags put it on; a village with no street names is addressed by the place. */
const taggedStreet = (tags: MapObject['tags']): string | null => tags['addr:street'] ?? tags['addr:place'] ?? null;

/** A house number the map gives a house, with its street where the map says which. */
interface Claim {
  number: string;
  street: string | null;
  from: MapObject;
  /** Whether the object names the street itself; else it is the one it plainly stands on. */
  named: boolean;
  /** How far from the marker the object stands; the house itself is where the marker is. */
  metres: number;
  /** Whether it is the building's own number, and whether it is this house's for sure. */
  own: boolean;
  sure: boolean;
}

/** The single numbers in a house number: 24 and 2 in "24/2", 15a in "15a". */
const partsOf = (number: string): string[] => number.toLowerCase().replaceAll(/(\d) (bis|ter|quater)\b/g, '$1$2').match(/\d+(?:bis|ter|quater|\p{L})?/gu) ?? [number.toLowerCase()];

/** Whether the number `whole` holds `part`: "26-29" holds 26-27, "1672/76" holds 76, and "39" does not hold 39a. */
function holds(whole: string, part: string): boolean {
  const parts = partsOf(whole);
  const range = /^(\d+)\s*[-–]\s*(\d+)/.exec(whole);
  return partsOf(part).every(each => (
    parts.includes(each) || (range !== null && /^\d+$/.test(each) && Number(range[1]) <= Number(each) && Number(each) <= Number(range[2]))
  ));
}

/**
 * Whether two claims are one address: one number holds the other, on one
 * street. A street the map draws nowhere near under that name is a second
 * spelling, "High St" for "High Street", and a number like "2/5" is that of a
 * corner, which each of its streets writes its own way round.
 */
function agree(a: Claim, b: Claim, mapped: Streets): boolean {
  if (!holds(a.number, b.number) && !holds(b.number, a.number)) return false;
  if (a.street === null || b.street === null || spelt(a.street) === spelt(b.street)) return true;
  return !mapped.has(spelt(a.street)) || !mapped.has(spelt(b.street)) || [a.number, b.number].every(number => number.includes('/'));
}

/** Every number the map gives `house`: its own, and those of the points in it, on its wall and before its door. */
function claimsOn(house: MapObject, at: Position, { buildings, addressPoints, streets }: Surroundings): Claim[] {
  const claim = (from: MapObject, stands: Position, rest: Pick<Claim, 'metres' | 'own' | 'sure'>): Claim[] => {
    const number = from.tags['addr:housenumber'];
    const tagged = taggedStreet(from.tags);
    return number === undefined ? [] : [{ number, street: tagged ?? plainStreet(stands, streets), named: tagged !== null, from, ...rest }];
  };
  return addressPoints.reduce((claims, point) => {
    const door = point.lines[0][0];
    const houses = standsAt(door, buildings, DOOR_REACH_M);
    const sure = houses.length === 1;
    // Before the doors of two houses a point is one of theirs and tells nothing; on the wall they share it may be either's.
    const stands = houses.includes(house) && (sure || lineDistance(door, house) <= ON_WALL_M);
    return stands ? claims.concat(claim(point, door, { metres: Math.hypot(...around(at, point)[0][0]), own: false, sure })) : claims;
  }, claim(house, at, { metres: 0, own: true, sure: true }));
}

/** A number every one of `claims` agrees with, or null where two of them are at odds or there is none. */
function agreedOn(claims: readonly Claim[], mapped: Streets): string | null {
  return claims.find(claim => claims.every(other => agree(claim, other, mapped)))?.number ?? null;
}

/**
 * The number of one `house` the marker stands at: the one all its claims agree
 * on. Where they do not, it may be a corner house, numbered on each of its
 * streets. Then the points of a street plainly farther from the marker are
 * left out, unless one of them is the nearest point of all; the building's own
 * number never is.
 */
function numberOf(house: MapObject, at: Position, near: Surroundings, mapped: Streets): Claim | null {
  const claims = claimsOn(house, at, near).sort((a, b) => Number(b.own) - Number(a.own) || a.metres - b.metres);
  const claimed = new Set(claims.flatMap(({ street }) => (street === null ? [] : [spelt(street)])));
  // A street the map does not draw under its name is taken for the nearest one no claim names.
  const other = [...mapped].find(([name]) => !claimed.has(name))?.[1].metres ?? Infinity;
  const away = ({ street }: Claim) => (street === null ? other : mapped.get(spelt(street))?.metres ?? other);
  const nearest = Math.min(...claims.map(away));
  const here = claims.filter(claim => claim.own || !mapped.has(spelt(claim.street ?? '')) || away(claim) < nearest + STREET_APART_M);
  const number = agreedOn(claims, mapped) ?? (here[0] === claims[0] ? agreedOn(here, mapped) : null);
  const saying = claims.filter(claim => claim.number === number && claim.sure && claim.metres <= POINT_REACH_M);
  return saying.find(({ named, street }) => named && mapped.has(spelt(street!))) ?? saying.find(({ named }) => named) ?? saying[0] ?? null;
}

const nameOf = (tags: MapObject['tags']): string | null => tags.name ?? tags['name:en'] ?? null;

/**
 * The street of a marker with no number, and the object that says so: of the
 * streets its houses are addressed on, the nearest the map draws; or else the
 * one a house is tagged with, the nearest street, or what an address point says.
 */
function streetOf(at: Position, houses: readonly MapObject[], near: Surroundings): { name: string; from: MapObject } | null {
  const named = (from: MapObject) => { const name = taggedStreet(from.tags); return name === null ? [] : [{ name, from }]; };
  const tagged = houses.flatMap(named);
  const said = houses.flatMap(house => claimsOn(house, at, near)).filter(({ sure }) => sure)
    .sort((a, b) => a.metres - b.metres).flatMap(({ from }) => named(from));
  const streets = streetsNear(at, near.streets).map(({ street }) => ({ name: street.tags.name, from: street }));
  return streets.find(({ name }) => [...tagged, ...said].some(each => spelt(each.name) === spelt(name))) ?? tagged[0] ?? streets[0] ?? said[0] ?? null;
}

/** A street and number, and the object that says them. */
interface Numbered { number: string; street: string; from: MapObject }

/** What the marker's own tags say: Henry Irving's plaque in London is tagged 15a Grafton Street. */
function markersOwn(marker: MapObject | null): Numbered | null {
  const number = marker?.tags['addr:housenumber'];
  const street = marker && taggedStreet(marker.tags);
  return number !== undefined && street ? { number, street, from: marker! } : null;
}

/** The number of the houses the marker stands at. Two houses at one wall give one where it is that of both. */
function housesNumber(at: Position, houses: readonly MapObject[], near: Surroundings): Numbered | null {
  const mapped: Streets = new Map(streetsNear(at, near.streets, Infinity).map(drawn => [spelt(drawn.street.tags.name), drawn]));
  const found = houses.map(house => numberOf(house, at, near, mapped));
  const said = new Set(found.map(each => each?.street && JSON.stringify([each.number, spelt(each.street)])));
  if (said.size !== 1 || !found[0]?.street) return null;
  const { number, street, from } = found[0];
  return { number, street: mapped.get(spelt(street))?.street.tags.name ?? street, from };
}

/** The address of the marker standing at `at`, as `near` tells it. */
export function addressOf(at: Position, near: Surroundings): MarkerAddress {
  const houses = standsAt(at, near.buildings, WALL_REACH_M);
  const numbered = markersOwn(near.marker) ?? housesNumber(at, houses, near);
  const unnumbered = numbered ? null : streetOf(at, houses, near);
  const street = numbered?.street ?? unnumbered?.name ?? null;
  // Of two houses at one wall, the name is that of the one the marker lies in.
  const house = houses.length === 1 ? houses[0] : houses.find(each => nameOf(each.tags) !== null && liesIn(at, each));
  const houseName = house ? nameOf(house.tags) : null;
  const inEnglish = near.streets.filter(({ tags }) => street !== null && spelt(tags.name) === spelt(street) && tags['name:en']);
  return {
    street,
    streetEn: streetsNear(at, inEnglish, Infinity)[0]?.street.tags['name:en'] ?? null,
    houseNumber: numbered?.number ?? null,
    houseName,
    houseNameEn: house?.tags['name:en'] ?? null,
    readFrom: (numbered?.from ?? (houseName === null ? unnumbered?.from : house))?.ref ?? null,
  };
}
