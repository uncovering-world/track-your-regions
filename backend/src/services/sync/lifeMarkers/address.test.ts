import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { surroundingsIn } from '../../dumps/osm/layerMarkers.js';
import { addressOf, type MapObject, type MarkerAddress, type Surroundings } from './address.js';

/** What stands around twenty-six plaques, as `osmium export` wrote it of the planet of 2026-12-22 (`cuts/README.md`). */
const CUT = join(import.meta.dirname, '..', '..', 'dumps', 'cuts', 'osm', 'around-markers-20261222.geojsonseq');

const PLAQUES = {
  pushkin: { ref: 'node/6035389440', lat: 59.9317172, lon: 30.2886504 },
  grillparzer: { ref: 'node/8385021247', lat: 48.2086021, lon: 16.3662661 },
  musset: { ref: 'node/5159208076', lat: 48.8590078, lon: 2.3306249 },
  churchill: { ref: 'node/5243791157', lat: 51.4913059, lon: -0.1451765 },
  hitchcock: { ref: 'node/10891203169', lat: 51.5600495, lon: 0.00739 },
  prudhomme: { ref: 'node/4934430481', lat: 48.8731512, lon: 2.3479881 },
  hugo: { ref: 'node/12758209727', lat: 48.8677532, lon: 2.2805182 },
  pagnol: { ref: 'node/12146117961', lat: 43.2963565, lon: 5.3898615 },
  renaud: { ref: 'node/4934408912', lat: 48.8645884, lon: 2.2926145 },
  chopin: { ref: 'node/11105022005', lat: 48.8669869, lon: 2.329972 },
  akhvlediani: { ref: 'node/9701414811', lat: 41.9141204, lon: 45.4724748 },
  luxemburg: { ref: 'node/7402701909', lat: 52.4682128, lon: 13.3422093 },
  ravel: { ref: 'node/12770053640', lat: 48.875265, lon: 2.2940005 },
  irving: { ref: 'node/2934755369', lat: 51.5102767, lon: -0.142505 },
  rizal: { ref: 'node/4895730633', lat: 51.0521856, lon: 3.7260086 },
  gladstone: { ref: 'node/8094435217', lat: 51.506527, lon: -0.1312173 },
  bevin: { ref: 'node/1331703760', lat: 51.5141873, lon: -0.1487983 },
  dickens: { ref: 'node/1725123019', lat: 50.8070423, lon: -1.0871721 },
  voltaire: { ref: 'node/5162623915', lat: 48.8591513, lon: 2.3302013 },
  clemenceau: { ref: 'node/3425084306', lat: 47.2186746, lon: -1.5482441 },
  pepys: { ref: 'node/1736624650', lat: 51.5139559, lon: -0.1061485 },
  ferenczi: { ref: 'node/11538111984', lat: 47.4945658, lon: 19.0331353 },
  massenet: { ref: 'node/12028817084', lat: 45.4666209, lon: 4.3788996 },
  mozhaysky: { ref: 'node/6376396965', lat: 59.9328231, lon: 30.3484683 },
  marx: { ref: 'node/5441757123', lat: 51.5140023, lon: -0.132649 },
  shevchenko: { ref: 'node/8765580337', lat: 59.9385686, lon: 30.2870269 },
} as const;

describe('the address of a real plaque (#3462, ADR-0309)', () => {
  let around: Map<string, Surroundings>;
  beforeAll(async () => { around = await surroundingsIn(CUT, Object.values(PLAQUES)); });
  const at = (plaque: keyof typeof PLAQUES): MarkerAddress => {
    const { ref, lat, lon } = PLAQUES[plaque];
    return addressOf([lon, lat], around.get(ref)!);
  };

  it('is the number the building holds: Pushkin lived at 53 Galernaya Street', () => {
    expect(at('pushkin')).toMatchObject({ street: 'Галерная улица', houseNumber: '53', houseName: null });
    expect(at('pushkin').readFrom).toMatch(/^(way|relation)\//);
  });

  it('keeps the name of the house beside its number: Palais Wilczek is Herrengasse 5', () => {
    expect(at('grillparzer')).toMatchObject({ street: 'Herrengasse', houseNumber: '5', houseName: 'Palais Wilczek' });
  });

  it('takes the street a French address point stands on, since it holds a number alone', () => {
    expect(at('musset')).toMatchObject({ street: 'Quai Voltaire', houseNumber: '25', readFrom: expect.stringMatching(/^node\//) });
  });

  it('parts the numbers of a corner house by the street each stands on: 18 avenue du Président Wilson, not 7 rue de Longchamp', () => {
    expect(at('renaud')).toMatchObject({ street: 'Avenue du Président Wilson', houseNumber: '18' });
  });

  it('names the avenue and not a car park\'s drive or a cycle lane nearer to the plaque', () => {
    expect(at('hugo')).toMatchObject({ street: 'Avenue Victor Hugo', houseNumber: '124' });
    expect(at('pagnol')).toMatchObject({ street: 'Rue Terrusse', houseNumber: '51' });
  });

  it('gives the English name of a street where the map has one', () => {
    expect(at('akhvlediani')).toMatchObject({ street: 'ელენე ახვლედიანის ქუჩა', streetEn: 'Elene Akhvlediani Street', houseNumber: '39' });
  });

  it('never takes a neighbour\'s number: 32 Eccleston Square stands five metres from Churchill\'s plaque', () => {
    expect(at('churchill')).toMatchObject({ street: 'St George\'s Drive', houseNumber: null, houseName: null });
  });

  it('gives no number on the wall two buildings share: the shop beside Hitchcock\'s plaque is 509-515, and he was born at 517', () => {
    expect(at('hitchcock')).toMatchObject({ street: 'High Road Leytonstone', houseNumber: null, houseName: null });
    // Ravel lived at 4 avenue Carnot; the point on the shared corner stands nearer to another street.
    expect(at('ravel')).toMatchObject({ houseNumber: null });
  });

  it('gives no number between two houses: Rosa Luxemburg\'s plaque is mapped half a metre nearer to 59, and she lived at 58', () => {
    expect(at('luxemburg')).toMatchObject({ street: 'Cranachstraße', houseNumber: null });
  });

  it('gives no number where the building has several on the street: Sully Prudhomme\'s plaque is nearer to 32, and he was born at 34', () => {
    expect(at('prudhomme')).toMatchObject({ street: 'Rue du Faubourg Poissonnière', houseNumber: null });
    // Place Vendôme 10 and 12 are one building on the map, and Chopin died at 12.
    expect(at('chopin')).toMatchObject({ street: 'Place Vendôme', houseNumber: null, houseName: 'Ancien hôtel de Latour-Maubourg' });
    // 20 and 20 bis are two doors.
    expect(at('massenet')).toMatchObject({ street: 'Place Massenet', houseNumber: null });
  });

  it('is the marker\'s own before that of the building around it, 166 New Bond Street and 27-71 Henegouwenstraat', () => {
    expect(at('irving')).toMatchObject({ street: 'Grafton Street', houseNumber: '15a', readFrom: 'node/2934755369' });
    expect(at('rizal')).toMatchObject({ street: 'Henegouwenstraat', houseNumber: '9', readFrom: 'node/4895730633' });
  });

  it('gives no number where the building is numbered on one street and its doors on the marker\'s', () => {
    // 12 The Mall is drawn as one with 10 to 15 Carlton House Terrace; Gladstone lived at 11.
    expect(at('gladstone')).toMatchObject({ street: 'Carlton House Terrace', houseNumber: null });
    // 373 Oxford Street is one with 34 to 36 South Molton Street; Bevin lived at 34, and 35 is the nearest.
    expect(at('bevin')).toMatchObject({ street: 'South Molton Street', houseNumber: null });
  });

  it('takes the street from the point that says the same number, not from a street half a metre nearer: 393 Old Commercial Road, not Mill Lane', () => {
    expect(at('dickens')).toMatchObject({ street: 'Old Commercial Road', houseNumber: '393', readFrom: 'node/1316959498' });
  });

  it('gives no number at a corner whose nearest door is on the farther street: Voltaire died at 27 quai Voltaire, which is 1 rue de Beaune', () => {
    expect(at('voltaire')).toMatchObject({ street: 'Quai Voltaire', houseNumber: null });
  });

  it('reads a number 23 metres off, and none 27 metres off: Clemenceau\'s school is on the street that bears his name, not at 12 rue Henri IV', () => {
    expect(at('pepys')).toMatchObject({ street: 'Fleet Street', houseNumber: '85' });
    expect(at('clemenceau')).toMatchObject({ street: 'Rue Georges Clemenceau', houseNumber: null });
  });

  it('reads the house behind its front garden, 6.7 metres off', () => {
    expect(at('ferenczi')).toMatchObject({ street: 'Lisznyai utca', houseNumber: '11' });
  });

  it('reads one address written two ways', () => {
    // The building is 64/78 on Liteyny Prospekt and 78/64 on Nevsky, which the plaque looks at.
    expect(at('mozhaysky')).toMatchObject({ street: 'Невский проспект', houseNumber: '78/64' });
    // The restaurant in 26-29 Dean Street says 26-27.
    expect(at('marx')).toMatchObject({ street: 'Dean Street', houseNumber: '26-29' });
    // The building is on the 5th Line, and the map draws the street as the 4th and 5th Lines.
    expect(at('shevchenko')).toMatchObject({ street: '5-я линия В.О.', houseNumber: '8' });
  });
});

/** Metres east and north of the marker, which stands at the equator for the arithmetic's sake. */
const ground = (metres: ReadonlyArray<readonly [number, number]>) => metres.map(([x, y]) => [x / 111_320, y / 111_320] as const);
const box = (west: number, south: number, east: number, north: number) => ground([[west, south], [east, south], [east, north], [west, north], [west, south]]);
const building = (id: number, ring: ReturnType<typeof ground>, tags: Record<string, string> = {}, ...courts: Array<ReturnType<typeof ground>>): MapObject => (
  { ref: `way/${id}`, tags: { building: 'yes', ...tags }, lines: [ring, ...courts] }
);
const point = (id: number, x: number, y: number, tags: Record<string, string>): MapObject => ({ ref: `node/${id}`, tags, lines: [ground([[x, y]])] });
const street = (id: number, name: string, y: number, tags: Record<string, string> = {}): MapObject => (
  { ref: `way/${id}`, tags: { highway: 'residential', name, ...tags }, lines: [ground([[-100, y], [100, y]])] }
);
const read = (near: Partial<Surroundings>) => addressOf([0, 0], { marker: null, buildings: [], addressPoints: [], streets: [], ...near });

describe('the address of a marker, case by case', () => {
  const HOUSE = building(1, box(-5, 0.05, 5, 10));
  const NEXT = building(2, box(5, 0.05, 15, 10), { 'addr:housenumber': '4', 'addr:street': 'High Street' });
  const HIGH_STREET = street(3, 'High Street', -8);

  it('is nothing where the map has nothing', () => {
    expect(read({})).toEqual({ street: null, streetEn: null, houseNumber: null, houseName: null, houseNameEn: null, readFrom: null });
  });

  it('is the street alone beside a house with no number, whatever the next house holds', () => {
    expect(read({ buildings: [HOUSE, NEXT], streets: [HIGH_STREET] })).toMatchObject({ street: 'High Street', houseNumber: null, readFrom: 'way/3' });
  });

  it('is the name of the house where it has no number, with the object it is read from', () => {
    const named = building(1, box(-5, 0.05, 5, 10), { name: 'Дом', 'name:en': 'The House' });
    expect(read({ buildings: [named], streets: [HIGH_STREET] }))
      .toMatchObject({ street: 'High Street', houseName: 'Дом', houseNameEn: 'The House', readFrom: 'way/1' });
    expect(read({ buildings: [named] })).toMatchObject({ street: null, houseName: 'Дом' });
  });

  it('holds no number that has no street to it', () => {
    const numbered = building(1, box(-5, 0.05, 5, 10), { 'addr:housenumber': '2' });
    expect(read({ buildings: [numbered] })).toMatchObject({ houseNumber: null, readFrom: null });
  });

  it('reads a point on the wall as the house\'s, and one on the corner two houses share as neither\'s', () => {
    const onTheWall = point(4, -2, 0.05, { 'addr:housenumber': '2' });
    const onTheCorner = point(5, 5, 0.05, { 'addr:housenumber': '4' });
    const houses = [HOUSE, building(2, box(5, 0.05, 15, 10))];
    expect(read({ buildings: houses, streets: [HIGH_STREET], addressPoints: [onTheWall] })).toMatchObject({ houseNumber: '2', readFrom: 'node/4' });
    expect(read({ buildings: houses, streets: [HIGH_STREET], addressPoints: [onTheCorner] })).toMatchObject({ houseNumber: null });
    expect(read({ buildings: houses, streets: [HIGH_STREET], addressPoints: [onTheWall, onTheCorner] })).toMatchObject({ houseNumber: null });
  });

  it('reads a point before the door as the house\'s only where it stands plainly nearer to it than to the next', () => {
    const houses = [HOUSE, building(2, box(5, 0.05, 15, 10))];
    const door = (x: number) => read({ buildings: houses, streets: [HIGH_STREET], addressPoints: [point(4, x, -1, { 'addr:housenumber': '2' })] });
    expect(door(0)).toMatchObject({ houseNumber: '2' });
    expect(door(4.9)).toMatchObject({ houseNumber: null });
    expect(door(8)).toMatchObject({ houseNumber: null });
  });

  it('finds two numbers of one house at odds, on its wall, in it and before its door, and one number that holds the other not', () => {
    const at = (x: number, y: number, number: string, id = x + 10) => point(id, x, y, { 'addr:housenumber': number, 'addr:street': 'High Street' });
    const number = (own: string | null, ...points: MapObject[]) => read({
      buildings: [building(1, box(-5, 0.05, 5, 10), own === null ? {} : { 'addr:housenumber': own, 'addr:street': 'High Street' })], streets: [HIGH_STREET], addressPoints: points,
    }).houseNumber;
    expect(number(null, at(-2, 0.05, '2'), at(1, -2, '4'))).toBeNull();
    expect(number('2', at(1, -2, '4'))).toBeNull();
    expect(number('2', at(1, 5, '2a'))).toBeNull();
    expect(number('2', at(1, 5, '2/7'))).toBe('2');
    expect(number('2-6', at(1, 5, '4'), at(2, 5, '6'))).toBe('2-6');
    expect(number('2 к1', at(1, 5, '2'))).toBe('2 к1');
    // Four metres before the door is the pavement's, or the house's across a lane.
    expect(number(null, at(0, -3.95, '4'))).toBeNull();
    expect(number(null, at(-2, 0.05, '2'), at(1, -3.95, '4'))).toBe('2');
  });

  it('finds a point a hand off the wall two houses share at odds with the house\'s own, and one a step off it no news', () => {
    const between = (y: number) => read({
      buildings: [HOUSE, building(2, box(5, 0.05, 15, 10))], streets: [HIGH_STREET],
      addressPoints: [point(4, 0, 1, { 'addr:housenumber': '2' }), point(5, 5, y, { 'addr:housenumber': '4' })],
    }).houseNumber;
    expect(between(0)).toBeNull();
    expect(between(-0.25)).toBe('2');
  });

  it('takes a street the map does not draw for a second spelling, and leaves out only the doors of one it draws farther off', () => {
    const doors = (other: string, number: string, ...streets: MapObject[]) => read({
      buildings: [HOUSE], streets: [HIGH_STREET, ...streets],
      addressPoints: [point(4, 0, 1, { 'addr:housenumber': '2', 'addr:street': 'High Street' }), point(5, 1, 9, { 'addr:housenumber': number, 'addr:street': other })],
    });
    expect(doors('High St', '4')).toMatchObject({ street: 'High Street', houseNumber: null });
    expect(doors('High St', '2')).toMatchObject({ street: 'High Street', houseNumber: '2' });
    expect(doors('HIGH  street', '2')).toMatchObject({ street: 'High Street', houseNumber: '2' });
    expect(doors('Back Lane', '4', street(6, 'Back Lane', 20))).toMatchObject({ street: 'High Street', houseNumber: '2' });
    expect(doors('Back Lane', '4', street(6, 'Back Lane', 8.5))).toMatchObject({ houseNumber: null });
  });

  it('names the street of a bare number only where one is plainly nearest', () => {
    const bare = building(1, box(-5, 0.05, 5, 10), { 'addr:housenumber': '2' });
    expect(read({ buildings: [bare], streets: [HIGH_STREET, street(6, 'Back Lane', 9.5)] })).toMatchObject({ street: 'High Street', houseNumber: '2' });
    expect(read({ buildings: [bare], streets: [HIGH_STREET, street(6, 'Back Lane', 8.5)] })).toMatchObject({ street: 'High Street', houseNumber: null });
  });

  it('reads the place of a village that names no streets', () => {
    const inVillage = building(1, box(-5, 0.05, 5, 10), { 'addr:housenumber': '12', 'addr:place': 'Lipnice' });
    expect(read({ buildings: [inVillage] })).toMatchObject({ street: 'Lipnice', houseNumber: '12' });
  });

  it('gives the English name of its own street, not of another', () => {
    expect(read({ streets: [HIGH_STREET, street(6, 'Nebenweg', 10, { 'name:en': 'Side Way' })] })).toMatchObject({ street: 'High Street', streetEn: null });
  });

  it('reads the marker\'s own tags only where they hold a street and a number', () => {
    const marker = (tags: Record<string, string>) => point(9, 0, 0, tags);
    const numbered = building(1, box(-5, 0.05, 5, 10), { 'addr:housenumber': '2', 'addr:street': 'High Street' });
    expect(read({ marker: marker({ 'addr:housenumber': '4', 'addr:street': 'Back Lane' }), buildings: [numbered] })).toMatchObject({ street: 'Back Lane', houseNumber: '4', readFrom: 'node/9' });
    expect(read({ marker: marker({ 'addr:street': 'Back Lane' }), buildings: [numbered] })).toMatchObject({ street: 'High Street', houseNumber: '2', readFrom: 'way/1' });
  });

  it('is on the street its house is tagged with, though another runs nearer', () => {
    const tagged = building(1, box(-5, 0.05, 5, 10), { 'addr:street': 'Station Road' });
    expect(read({ buildings: [tagged], streets: [HIGH_STREET] })).toMatchObject({ street: 'Station Road', houseNumber: null, readFrom: 'way/1' });
  });

  it('takes no number for a marker no house is near', () => {
    const far = building(1, box(-5, 7.5, 5, 20), { 'addr:housenumber': '2', 'addr:street': 'High Street', name: 'The House' });
    expect(read({ buildings: [far], streets: [HIGH_STREET] })).toMatchObject({ street: 'High Street', houseNumber: null, houseName: null });
  });

  it('stands outside a house in its courtyard, and still at its wall', () => {
    const around = building(1, box(-30, -30, 30, 30), { 'addr:housenumber': '2', 'addr:street': 'High Street' }, box(-20, -20, 20, 20));
    expect(read({ buildings: [around] })).toMatchObject({ houseNumber: null });
    const narrow = building(1, box(-30, -30, 30, 30), { 'addr:housenumber': '2', 'addr:street': 'High Street' }, box(-6, -20, 20, 20));
    expect(read({ buildings: [narrow] })).toMatchObject({ houseNumber: '2' });
  });

  it('reads a side way only where no other street is near, and no street too far off', () => {
    const drive = street(5, 'Accès Parking', -2, { highway: 'service' });
    expect(read({ streets: [drive, HIGH_STREET] })).toMatchObject({ street: 'High Street' });
    expect(read({ streets: [drive, street(3, 'High Street', -46)] })).toMatchObject({ street: 'Accès Parking' });
  });
});
