/**
 * #3133: a kind's membership starts at its opening or dedication where that
 * comes a year or more after the place began, after 1900 and not ahead: the
 * Valentin submarine pens stand from 1943 and are a memorial since 2015; and
 * none where the place was plainly built as a monument (ADR-0275): Mount
 * Rushmore, begun in 1925 and dedicated in 1941. The items are read from the
 * development subset (read on 2026-12-20), cut to their classes (P31), dated
 * statements (P571, P1619) and events (P793). The class trees and roots are
 * the subset's answers for the classes these items carry.
 */

import { describe, expect, it, vi } from 'vitest';
import type { CompactStatement } from '../../dumps/wikidata/compactEntity.js';

vi.mock('../subset/entities.js', () => ({
  entitiesOf: vi.fn(async (ids: string[]) => new Map(ids.filter((id) => Object.hasOwn(STATEMENTS, id)).map((id) => [id, {
    sitelinks: 0, entity: { id, labels: {}, descriptions: {}, claims: STATEMENTS[id] as Record<string, CompactStatement[]> },
  }]))),
  // No class has words here, so no dated class reads as a named use (#3133, `places/uses.ts`): the start is what is read.
  termsOf: vi.fn(async () => new Map()),
}));

/**
 * The tree under each root, cut to the classes the items carry: memorial holds war memorial, the
 * National Memorial of the United States, which protected area holds too, colossal statue of Jesus and
 * historic site; museum holds art museum.
 */
const TREES: Record<string, string[]> = vi.hoisted(() => ({
  Q5003624: ['Q5003624', 'Q575759', 'Q1967454', 'Q29168169', 'Q1081138'],
  Q473972: ['Q473972', 'Q1967454'],
  Q33506: ['Q33506', 'Q207694', 'Q17431399'],
}));

/**
 * The roots each class lies under, of museum (Q33506), museum building (Q24699794) and built
 * structure (Q811979), and of the roots that say a place was built as a monument (ADR-0275):
 * monument (Q4989906), memorial (Q5003624), statue (Q179700), sculpture (Q860861), war memorial
 * (Q575759), building (Q41176), fortification (Q57821), aerodrome (Q62447) and organisation (Q43229).
 * The National Memorial of the United States and historic site are under organisation, and under
 * memorial too.
 */
const ROOTS_OF: Record<string, string[]> = vi.hoisted(() => ({
  Q207694: ['Q33506', 'Q24699794', 'Q811979'],
  Q17431399: ['Q33506'],
  Q16560: ['Q811979'],
  Q170980: ['Q811979'],
  Q91122: ['Q57821', 'Q811979'], // bunker
  Q190928: ['Q41176', 'Q43229', 'Q811979'], // shipyard
  Q452020: ['Q41176', 'Q43229', 'Q57821', 'Q811979'], // submarine pen
  Q5003624: ['Q4989906', 'Q5003624', 'Q811979'],
  Q575759: ['Q4989906', 'Q5003624', 'Q575759', 'Q811979'],
  Q1967454: ['Q43229', 'Q473972', 'Q4989906', 'Q5003624', 'Q811979'],
  Q11755880: ['Q41176', 'Q811979'], // residential building
  Q1865249: ['Q33506', 'Q43229', 'Q811979'], // literary museum
  Q33506: ['Q33506', 'Q43229'],
  Q2772772: ['Q33506', 'Q43229'], // military museum
  Q3476533: ['Q4989906', 'Q811979', 'Q860861'], // monumental sculpture
  Q29168169: ['Q179700', 'Q4989906', 'Q5003624', 'Q811979', 'Q860861'], // colossal statue of Jesus
  Q15135589: ['Q811979'], // pilgrimage site
  Q1779653: ['Q179700', 'Q4989906', 'Q811979', 'Q860861'], // colossal statue
  Q179700: ['Q179700', 'Q860861'],
  Q4989906: ['Q4989906', 'Q811979'],
  Q1081138: ['Q43229', 'Q4989906', 'Q5003624', 'Q811979'], // historic site
  Q2319498: ['Q811979'], // architectural landmark
  Q12277: ['Q811979'], // arch
  Q41176: ['Q41176', 'Q811979'],
  Q24699794: ['Q24699794', 'Q41176', 'Q811979'], // museum building
  Q57831: ['Q57821', 'Q811979'], // fortress
  Q1248784: ['Q62447', 'Q811979'], // airport
  Q136310637: ['Q62447', 'Q811979'], // former aerodrome
  Q5124659: ['Q62447', 'Q811979'], // joint-use aerodrome
  Q2293362: ['Q860861'], // group of sculptures
  Q31855: ['Q43229'], // research institute
  Q811979: ['Q811979'], // built structure
}));

vi.mock('../subset/kit.js', async (actual) => ({
  ...(await actual<object>()),
  subsetClassTree: vi.fn(async (root: string) => new Set(TREES[root] ?? [root])),
}));
vi.mock('../subset/streetArt.js', async (actual) => ({
  ...(await actual<object>()),
  subsetRootsOfClasses: vi.fn(async (classes: string[], roots: readonly string[]) => new Map(classes.flatMap((cls) => {
    const found = (ROOTS_OF[cls] ?? []).filter((root) => roots.includes(root));
    return found.length > 0 ? [[cls, found] as const] : [];
  }))),
}));

import type { SourcedPeriod } from '../../../db/placePeriodsWriter.js';
import { MUSEUM_CLASS_ROOTS } from '../museum/venueTest.js';
import { subsetOnlyDoor } from '../subset/reader.js';
import type { StandingFacts } from '../subset/standing.js';
import { structureEnd, venueEnd } from './gone.js';
import { readLifetimes, type BuiltAsReading, type LifetimeReading } from './lifetime.js';
import { membershipStartOf } from './membershipStart.js';

const P31 = (qid: string, ...classes: string[]) => classes.map((cls, n) => ({ id: `${qid}$p31-${n}`, value: cls }));
const time = (at: string, precision: number) => ({ time: at, precision });
const since = (at: string, precision: number) => ({ P580: [time(at, precision)] });
const until = (from: string, to: string) => ({ P580: [time(from, 9)], P582: [time(to, 9)] });

const STATEMENTS: Record<string, Record<string, unknown>> = {
  // Valentin submarine pens, Bremen: a bunker, a shipyard, a museum and a memorial, built from February 1943, opened in 2015.
  Q466256: {
    P31: P31('Q466256', 'Q91122', 'Q190928', 'Q33506', 'Q5003624', 'Q452020'),
    P571: [{ id: 'Q466256$FDB127D8-62EC-4118-86F5-0BA1FAC9214B', value: time('+1943-02-00T00:00:00Z', 10) }],
    P1619: [{ id: 'Q466256$ba58d43b-4687-d263-acf5-096b39e1ce67', value: time('+2015-00-00T00:00:00Z', 9) }],
  },
  // Genbaku Dome: begun on 5 April 1915 and opened as an exhibition hall on 5 August 1915.
  Q231140: {
    P31: P31('Q231140', 'Q95652804', 'Q5003624'),
    P571: [{ id: 'Q231140$95944ac2-4bff-4fdf-978f-be52aa40702f', value: time('+1915-04-05T00:00:00Z', 11) }],
    P1619: [{ id: 'Q231140$3b0363b2-40e5-bd97-b34b-2a92243ba0e6', value: time('+1915-08-05T00:00:00Z', 11) }],
  },
  // National September 11 Memorial & Museum: from 11 September 2011, opened the next day, its museum on 21 May 2014.
  Q1136137: {
    P31: P31('Q1136137', 'Q33506', 'Q5003624'),
    P571: [{ id: 'Q1136137$508713A8-E745-43A7-8C9D-FC3E95427349', value: time('+2011-09-11T00:00:00Z', 11) }],
    P1619: [
      { id: 'Q1136137$F876051C-066B-4EFB-8A38-E290762CE6ED', value: time('+2011-09-12T00:00:00Z', 11) },
      { id: 'Q1136137$2eb4544f-4c65-b5a5-b94e-aa016f84627f', value: time('+2014-05-21T00:00:00Z', 11), qualifiers: { P518: ['Q33506'] } },
    ],
  },
  // Buddenbrookhaus, Lübeck: built in 1758, a residential building until 1942, a museum and a memorial since 1993.
  Q315187: {
    P31: [
      { id: 'Q315187$D4969AAF-F24B-4541-B9D5-AEC909DD36C1', value: 'Q33506', qualifiers: since('+1993-00-00T00:00:00Z', 9) },
      { id: 'Q315187$7a035c96-4c2a-d6f9-8d9c-4c293419bee5', value: 'Q5003624', qualifiers: since('+1993-00-00T00:00:00Z', 9) },
      { id: 'Q315187$6a9d58cc-4ada-fdc3-7c8c-dc3c4fab9b84', value: 'Q11755880', qualifiers: until('+1289-00-00T00:00:00Z', '+1942-00-00T00:00:00Z') },
      { id: 'Q315187$fb24b349-48af-5408-4f39-5b1856c5bd04', value: 'Q1865249' },
    ],
    P571: [{ id: 'Q315187$492a57ef-4965-272c-b5b3-f2f99e6be452', value: time('+1758-00-00T00:00:00Z', 9) }],
  },
  // Old State House, Hartford: a war memorial from 1921 to 1949, a museum since 1949.
  Q7085085: {
    P31: [
      { id: 'Q7085085$ecb153f3-4b3a-dbe2-a17c-275784f8591f', value: 'Q1021645', qualifiers: until('+1921-00-00T00:00:00Z', '+1949-00-00T00:00:00Z') },
      { id: 'Q7085085$14648ac2-4b2b-b07b-0b3c-79e3a50718ad', value: 'Q575759', qualifiers: until('+1921-00-00T00:00:00Z', '+1949-00-00T00:00:00Z') },
      { id: 'Q7085085$8302bdef-41f7-f289-fe98-882c20a52b6c', value: 'Q33506', qualifiers: since('+1949-00-00T00:00:00Z', 9) },
    ],
    P571: [{ id: 'Q7085085$a72977a3-4836-2cb4-b81b-c687aa76cf63', value: time('+1796-00-00T00:00:00Z', 9) }],
  },
  // National World War I Memorial, Kansas City: a war memorial opened on 11 November 1926, a National Memorial since 20 September 2006.
  Q6303624: {
    P31: [
      { id: 'Q6303624$728327F9-2847-47E0-AB85-B0AF3358E26B', value: 'Q575759' },
      { id: 'Q6303624$f2da3a5f-4c5f-afa1-f4f2-0486e6722096', value: 'Q1967454', qualifiers: since('+2006-09-20T00:00:00Z', 11) },
      { id: 'Q6303624$60ce8092-42d5-5df2-b19c-f5c79860b906', value: 'Q2772772' },
    ],
    P1619: [{ id: 'Q6303624$889D030B-DFCE-4F1C-8C73-7792A56754C3', value: time('+1926-11-11T00:00:00Z', 11) }],
  },
  // A constructed item: a war memorial built in 1950, a National Memorial of the United States since 2006, so a designation's class dates
  // its only start beside its building's.
  Q100000021: {
    P31: [
      { id: 'Q100000021$aa01', value: 'Q575759' },
      { id: 'Q100000021$aa02', value: 'Q1967454', qualifiers: since('+2006-09-20T00:00:00Z', 11) },
    ],
    P571: [{ id: 'Q100000021$aa03', value: time('+1950-00-00T00:00:00Z', 9) }],
  },
  // Washington Monument: from 1848, dedicated on 21 February 1885, opened in 1886 by its preferred statement.
  Q178114: {
    P31: P31('Q178114', 'Q170980', 'Q1967454'),
    P571: [{ id: 'Q178114$9253E859-9A82-4862-BCEA-8ADEA0B2421F', value: time('+1848-00-00T00:00:00Z', 9) }],
    P793: [{ id: 'Q178114$93d9fece-4278-b9f8-0a4b-67eb6317677b', value: 'Q1762010', qualifiers: { P585: [time('+1885-02-21T00:00:00Z', 11)] } }],
    P1619: [
      { id: 'Q178114$11E8EA93-F90E-4435-AED2-AFB2128509F2', value: time('+1885-00-00T00:00:00Z', 9) },
      { id: 'Q178114$095582ee-4f2b-9b8f-8951-fe115c7a777a', rank: 'preferred', value: time('+1886-00-00T00:00:00Z', 9) },
    ],
  },
  // Ulysses S. Grant Memorial, Washington: from 1919, unveiled on 27 April 1922, restored from 2015 to 2016.
  Q1571266: {
    P31: P31('Q1571266', 'Q2293362', 'Q575759'),
    P571: [
      { id: 'Q1571266$3626015B-D1B9-4A50-BF1A-B0109896261D', rank: 'deprecated', value: time('+1924-00-00T00:00:00Z', 9) },
      { id: 'Q1571266$219b9f0e-4bc3-da8e-0c34-36b7b1d33a60', value: time('+1919-00-00T00:00:00Z', 9) },
    ],
    P793: [
      { id: 'Q1571266$8bab01de-4000-dbdf-70df-5c0b6431546e', value: 'Q55651798', qualifiers: { P585: [time('+1922-04-27T00:00:00Z', 11)] } },
      { id: 'Q1571266$5ed82067-49d0-0c9f-0887-f98c3bb123b5', value: 'Q217102', qualifiers: until('+2015-00-00T00:00:00Z', '+2016-00-00T00:00:00Z') },
    ],
  },
  // Mount Rushmore: a National Memorial of the United States and a monumental sculpture, from 3 March 1925, dedicated on 31 October 1941.
  Q49529132: {
    P31: P31('Q49529132', 'Q1967454', 'Q3476533'),
    P571: [{ id: 'Q49529132$d89a96c3-4895-1a97-746b-f22933cf795d', value: time('+1925-03-03T00:00:00Z', 11) }],
    P1619: [{ id: 'Q49529132$cb2cf44c-494b-0d18-11ba-9da53532d65c', value: time('+1941-10-31T00:00:00Z', 11) }],
  },
  // Christ the Redeemer, Rio de Janeiro: a colossal statue and a monument from 1920, opened on 12 October 1931, a pilgrimage site since 2006.
  Q79961: {
    P31: [
      ...P31('Q79961', 'Q29168169', 'Q1779653', 'Q179700', 'Q4989906'),
      { id: 'Q79961$39e39ef4-4438-7e2f-7de3-10c49afe16b7', value: 'Q15135589', qualifiers: since('+2006-10-12T00:00:00Z', 11) },
    ],
    P571: [{ id: 'Q79961$bae6bd9d-4a6c-8f48-10d9-14abd5a4d570', value: time('+1920-00-00T00:00:00Z', 9) }],
    P1619: [{ id: 'Q79961$73d5d729-472c-d736-0c06-6e6b9f30bcfd', value: time('+1931-10-12T00:00:00Z', 11) }],
  },
  // The Motherland Calls, Volgograd: a colossal statue, a monument and a historic site, from 1959, opened on 15 October 1967.
  Q1601986: {
    P31: P31('Q1601986', 'Q1779653', 'Q4989906', 'Q179700', 'Q1081138'),
    P571: [{ id: 'Q1601986$33CE66A3-30F2-4BE2-AC28-7FEC57AC7522', value: time('+1959-01-01T00:00:00Z', 9) }],
    P1619: [{ id: 'Q1601986$fe89cfcd-4b19-8f71-87f8-de31738db320', value: time('+1967-10-15T00:00:00Z', 11) }],
  },
  // The Gateway Arch, St. Louis: a landmark, a park, a monument and an arch, from 28 October 1965, opened on 10 June 1967.
  Q2027162: {
    P31: P31('Q2027162', 'Q2319498', 'Q22698', 'Q4989906', 'Q12277'),
    P571: [
      { id: 'Q2027162$8AD2BACF-3E62-4D77-BFDE-22020BA197A3', value: time('+1965-10-28T00:00:00Z', 11) },
      { id: 'Q2027162$4ddd6a67-413b-76e5-ec7f-9c125230f538', value: time('+1968-05-25T00:00:00Z', 11) },
    ],
    P1619: [{ id: 'Q2027162$7e4b9065-4b05-155e-6a16-80f036d7b505', value: time('+1967-06-10T00:00:00Z', 11), qualifiers: { P518: ['Q18411786'] } }],
  },
  // Jam Gadang, Bukittinggi: a monument and a building, from 1925, opened on 25 July 1927.
  Q146009: {
    P31: P31('Q146009', 'Q4989906', 'Q41176', 'Q2065736'),
    P571: [{ id: 'Q146009$d2f82395-4b84-89a8-ec99-3fc46eb66af9', value: time('+1925-00-00T00:00:00Z', 9) }],
    P1619: [{ id: 'Q146009$024907d0-479a-8045-4303-fba8dd96eea3', value: time('+1927-07-25T00:00:00Z', 11) }],
  },
  // Cerro Fortress, Montevideo: a fortress and a museum building, from 1809, its museum opened on 12 October 1939.
  Q5472521: {
    P31: P31('Q5472521', 'Q24699794', 'Q2065736', 'Q57831'),
    P571: [{ id: 'Q5472521$DBCF0618-242D-4A96-88AD-6D7A7AC8D750', value: time('+1809-01-01T00:00:00Z', 9) }],
    P1619: [{ id: 'Q5472521$2532caee-4777-e1e3-5f9f-e1e4db4e6a47', value: time('+1939-10-12T00:00:00Z', 11), qualifiers: { P518: ['Q33506'] } }],
  },
  // Auckland War Memorial Museum: a museum and a military museum, from 1852, opened on 28 November 1929.
  Q758657: {
    P31: P31('Q758657', 'Q33506', 'Q2772772'),
    P571: [{ id: 'Q758657$ee531a25-4bf6-9cff-4604-ba48a5984fab', value: time('+1852-00-00T00:00:00Z', 9) }],
    P1619: [{ id: 'Q758657$A024A3CD-C3FA-4FEB-B31A-8065A322A101', value: time('+1929-11-28T00:00:00Z', 11) }],
  },
  // Floyd Bennett Field, New York: an airport from 1928, opened on 23 May 1931, a park since 1974.
  Q1430350: {
    P31: [
      ...P31('Q1430350', 'Q1248784', 'Q136310637'),
      { id: 'Q1430350$9214f0c0-4da4-19d0-68b1-9536707c5a91', value: 'Q22698', qualifiers: since('+1974-00-00T00:00:00Z', 9) },
      { id: 'Q1430350$bfb9ae73-4507-139d-a1e2-9f3d6d952fdb', value: 'Q5124659', qualifiers: until('+1931-00-00T00:00:00Z', '+1939-00-00T00:00:00Z') },
    ],
    P571: [{ id: 'Q1430350$ef1ed31a-41d2-99d0-c6e0-b81c80805a37', value: time('+1928-00-00T00:00:00Z', 9) }],
    P1619: [{ id: 'Q1430350$b718576c-4ac9-3e85-d4dc-db0e549e762b', value: time('+1931-05-23T00:00:00Z', 11) }],
  },
  // The Big Roundabout of Palangka Raya: a monument from the 1950s, reopened on 23 May 2024 after its rebuilding.
  Q133830814: {
    P31: P31('Q133830814', 'Q4989906'),
    P571: [
      { id: 'Q133830814$2b108890-41dd-413c-1bd7-6145a8a61000', value: time('+1950-00-00T00:00:00Z', 8) },
      { id: 'Q133830814$7073c410-4fa9-b84a-1e69-7d2ffc9f399e', value: time('+1960-00-00T00:00:00Z', 8) },
    ],
    P1619: [{ id: 'Q133830814$b9169fca-4ece-0b58-48b9-0caab6498002', value: time('+2024-05-23T00:00:00Z', 11) }],
  },
  // NS Documentation Centre, Cologne: a museum, a memorial and a research institute, from 11 June 1987, opened on 19 September 1988.
  Q560033: {
    P31: P31('Q560033', 'Q33506', 'Q5003624', 'Q31855'),
    P571: [
      { id: 'Q560033$00C96806-AE6A-4C1D-9E51-E7E6B461B727', rank: 'preferred', value: time('+1987-06-11T00:00:00Z', 11) },
      { id: 'Q560033$72b41188-4ece-577e-a28d-7a5a691117c5', value: time('+1979-12-13T00:00:00Z', 11) },
    ],
    P1619: [{ id: 'Q560033$D701A84D-3CDC-4523-B874-96E6790962DD', value: time('+1988-09-19T00:00:00Z', 11) }],
  },
  // Russia-Bashkir Monument of Friendship, Ufa: a built structure from 1957, opened on 7 August 1965.
  Q4302175: {
    P31: P31('Q4302175', 'Q811979'),
    P571: [{ id: 'Q4302175$55095ad8-4c87-12e5-7e25-1f3b3caa80ed', value: time('+1957-00-00T00:00:00Z', 9) }],
    P1619: [{ id: 'Q4302175$2be58182-4e35-990b-b429-53353e855768', value: time('+1965-08-07T00:00:00Z', 11) }],
  },
  // A constructed item: a structure built in 1980, a memorial since 1995 by its dated class.
  Q100000024: {
    P31: [{ id: 'Q100000024$cc01', value: 'Q5003624', qualifiers: since('+1995-00-00T00:00:00Z', 9) }],
    P571: [{ id: 'Q100000024$cc02', value: time('+1980-00-00T00:00:00Z', 9) }],
  },
  // A constructed item: a structure built in 1980, a memorial by a class that states two starts, 1995 and 2000.
  Q100000025: {
    P31: [{
      id: 'Q100000025$cc01', value: 'Q5003624',
      qualifiers: { P580: [time('+1995-00-00T00:00:00Z', 9), time('+2000-00-00T00:00:00Z', 9)] },
    }],
    P571: [{ id: 'Q100000025$cc02', value: time('+1980-00-00T00:00:00Z', 9) }],
  },
  // A constructed item: a structure built in 1980, a memorial by a class dated by a point in time, 1995.
  Q100000026: {
    P31: [{ id: 'Q100000026$cc01', value: 'Q5003624', qualifiers: { P585: [time('+1995-00-00T00:00:00Z', 9)] } }],
    P571: [{ id: 'Q100000026$cc02', value: time('+1980-00-00T00:00:00Z', 9) }],
  },
  // A constructed item: a monument from 1950, used as a market (P366) until 1955, dedicated in 1960.
  Q100000023: {
    P31: P31('Q100000023', 'Q4989906'),
    P366: [{ id: 'Q100000023$bb01', value: 'Q37654', qualifiers: until('+1950-00-00T00:00:00Z', '+1955-00-00T00:00:00Z') }],
    P571: [{ id: 'Q100000023$bb02', value: time('+1950-00-00T00:00:00Z', 9) }],
    P1619: [{ id: 'Q100000023$bb03', value: time('+1960-00-00T00:00:00Z', 9) }],
  },
  // The Forbidden City, Beijing: a palace and a museum, from 1420, opened in 1923.
  Q80290: {
    P31: P31('Q80290', 'Q16560', 'Q1497364', 'Q33506', 'Q6838244', 'Q10300916'),
    P571: [{ id: 'Q80290$C1240D0E-A470-4741-9B0A-093A76B26CA9', value: time('+1420-00-00T00:00:00Z', 9) }],
    P1619: [{ id: 'Q80290$2169C68A-B9EA-40FE-892F-DEB12CD7BC71', value: time('+1923-00-00T00:00:00Z', 9) }],
  },
  // Musée Rodin: an art museum and a national museum of France, from 1916 by its preferred statement, opened in 2018.
  Q650519: {
    P31: P31('Q650519', 'Q207694', 'Q17431399'),
    P571: [
      { id: 'Q650519$3b9fc685-4a22-eb82-6997-4078ee5f7faa', rank: 'preferred', value: time('+1916-00-00T00:00:00Z', 9) },
      { id: 'Q650519$D05B198C-18BF-44BB-B1ED-DE7C56DDC542', value: time('+1919-01-01T00:00:00Z', 9) },
    ],
    P1619: [{ id: 'Q650519$6f7a8311-43a4-d68b-1f53-cd8e14d5c63e', value: time('+2018-00-00T00:00:00Z', 9) }],
  },
};

/** Monuments & memorials' reading and Art Museums', as their runs name them (`BUILT_AS_MONUMENT` in `landmarkSyncService.ts`). */
const BUILT_AS: BuiltAsReading = {
  classRoots: ['Q4989906', 'Q5003624', 'Q179700', 'Q860861', 'Q575759'],
  otherUseRoots: ['Q41176', 'Q57821', 'Q62447', 'Q43229'],
  plainClasses: ['Q41176'],
  years: 20,
};
const MONUMENTS: LifetimeReading = {
  end: structureEnd, begins: { dedications: true, classRoots: ['Q5003624'], buildingsOnly: false, builtAs: BUILT_AS },
};
/** Monuments & memorials' reading without the rule of a monument built as one (ADR-0275): every later start. */
const EVERY_START: LifetimeReading = { end: structureEnd, begins: { dedications: true, classRoots: ['Q5003624'], buildingsOnly: false } };
const ART_MUSEUMS: LifetimeReading = {
  end: venueEnd, membership: { houses: MUSEUM_CLASS_ROOTS }, begins: { dedications: false, classRoots: [], buildingsOnly: true },
};

const keyed = (qids: readonly string[]) => qids.map((qid) => ({ key: qid, qid }));
const on = (y: number, rest: Record<string, unknown> = {}) =>
  expect.objectContaining({ year: y, month: null, day: null, span: null, circa: false, ...rest });
const open = (from: unknown) => ({ from, ended: false, until: null, ending: null, what: null });

describe('a monument\'s membership starts at its opening or dedication (#3133)', () => {
  it('starts the Valentin submarine pens\' at their opening of 2015, and the place stands from 1943', async () => {
    const read = await readLifetimes(subsetOnlyDoor(), keyed(['Q466256']), MONUMENTS);
    expect(read.get('Q466256')?.place.stood).toEqual([open(on(1943, { month: 2, property: 'P571' }))]);
    expect(read.get('Q466256')?.membership).toEqual([open(on(2015, { property: 'P1619', statement: 'Q466256$ba58d43b-4687-d263-acf5-096b39e1ce67' }))]);
  });

  it('starts the Grant Memorial\'s at its unveiling, and the Buddenbrookhaus\'s at its memorial class of 1993', async () => {
    // The Grant Memorial was built as one (ADR-0275), so only a reading of every start dates it.
    const read = await readLifetimes(subsetOnlyDoor(), keyed(['Q1571266', 'Q315187']), EVERY_START);
    expect(read.get('Q1571266')?.membership).toEqual([open(on(1922, { month: 4, day: 27, property: 'P793' }))]);
    expect(read.get('Q315187')?.membership).toEqual([open(on(1993, { property: 'P31', statement: 'Q315187$7a035c96-4c2a-d6f9-8d9c-4c293419bee5' }))]);
  });

  it('reads none where the opening is the building\'s, or the earliest of several is: Genbaku Dome, the September 11 memorial', async () => {
    const read = await readLifetimes(subsetOnlyDoor(), keyed(['Q231140', 'Q1136137']), MONUMENTS);
    expect(read.get('Q231140')?.membership).toEqual([]);
    // Its museum's opening of 2014 is a part's, not the memorial's start.
    expect(read.get('Q1136137')?.membership).toEqual([]);
  });

  it('reads none from a memorial class that ended, nor from a designation\'s class', async () => {
    const read = await readLifetimes(subsetOnlyDoor(), keyed(['Q7085085', 'Q6303624', 'Q100000021']), MONUMENTS);
    expect(read.get('Q7085085')?.membership).toEqual([]);
    // Opened in 1926, its own beginning, and a National Memorial since 2006: a listing, not a memorial's start.
    expect(read.get('Q6303624')?.membership).toEqual([]);
    expect(read.get('Q100000021')?.place.stood?.[0]?.from).toEqual(on(1950));
    expect(read.get('Q100000021')?.membership).toEqual([]);
  });

  it('reads none from before 1900: the Washington Monument was dedicated in 1885', async () => {
    const read = await readLifetimes(subsetOnlyDoor(), keyed(['Q178114']), MONUMENTS);
    expect(read.get('Q178114')?.place.stood?.[0]?.from).toEqual(on(1848));
    expect(read.get('Q178114')?.membership).toEqual([]);
  });

  it('reads nothing for a kind that names no start', async () => {
    const read = await readLifetimes(subsetOnlyDoor(), keyed(['Q466256', 'Q1571266']), { end: structureEnd });
    expect(read.get('Q466256')?.membership).toBeUndefined();
    expect(read.get('Q1571266')?.membership).toBeUndefined();
  });
});

describe('a monument built as one reads no later start (ADR-0275)', () => {
  const BUILT = ['Q49529132', 'Q79961', 'Q1601986', 'Q2027162', 'Q1571266', 'Q146009'];

  it('reads none on Mount Rushmore, Christ the Redeemer, the Motherland Calls, the Gateway Arch, the Grant Memorial and Jam Gadang, a plain building too', async () => {
    const read = await readLifetimes(subsetOnlyDoor(), keyed(BUILT), MONUMENTS);
    for (const qid of BUILT) expect([qid, read.get(qid)?.membership]).toEqual([qid, []]);
    // The place keeps its own beginning: Mount Rushmore stands from its first day of works.
    expect(read.get('Q49529132')?.place.stood?.[0]?.from).toEqual(on(1925, { month: 3, day: 3, property: 'P571' }));
  });

  it('reads each of their starts without the rule, so the rule is what takes them away', async () => {
    const read = await readLifetimes(subsetOnlyDoor(), keyed(BUILT), EVERY_START);
    const starts = Object.fromEntries(BUILT.map((qid) => [qid, read.get(qid)?.membership?.[0]?.from?.year]));
    expect(starts).toEqual({ Q49529132: 1941, Q79961: 1931, Q1601986: 1967, Q2027162: 1967, Q1571266: 1922, Q146009: 1927 });
  });

  it('still reads a change of use: the Valentin pens, the Buddenbrookhaus, Cerro Fortress, the Auckland War Memorial Museum', async () => {
    const read = await readLifetimes(subsetOnlyDoor(), keyed(['Q466256', 'Q315187', 'Q5472521', 'Q758657']), MONUMENTS);
    // A bunker and a museum; a residential building until 1942; a fortress and a museum building; a museum.
    expect(read.get('Q466256')?.membership?.[0]?.from).toEqual(on(2015, { property: 'P1619' }));
    expect(read.get('Q315187')?.membership?.[0]?.from).toEqual(on(1993, { property: 'P31' }));
    expect(read.get('Q5472521')?.membership?.[0]?.from).toEqual(on(1939, { month: 10, day: 12, property: 'P1619' }));
    expect(read.get('Q758657')?.membership?.[0]?.from).toEqual(on(1929, { month: 11, day: 28, property: 'P1619' }));
  });

  it('still reads a memorial with a class of another use, or a use that ended before it: the NS Documentation Centre', async () => {
    const read = await readLifetimes(subsetOnlyDoor(), keyed(['Q560033', 'Q100000023']), MONUMENTS);
    // A museum and a research institute, a year after it began.
    expect(read.get('Q560033')?.membership?.[0]?.from).toEqual(on(1988, { month: 9, day: 19, property: 'P1619' }));
    // A market until 1955: a life before the dedication.
    expect(read.get('Q100000023')?.membership?.[0]?.from).toEqual(on(1960, { property: 'P1619' }));
  });

  it('still reads a role its class dates after the place began: a structure of 1980, a memorial since 1995', async () => {
    const read = await readLifetimes(subsetOnlyDoor(), keyed(['Q100000024']), MONUMENTS);
    expect(read.get('Q100000024')?.membership?.[0]?.from).toEqual(on(1995, { property: 'P31', statement: 'Q100000024$cc01' }));
  });

  it('reads a role class whose start cannot be told as no evidence it was held from the beginning: two starts, 1995 and 2000', async () => {
    const read = await readLifetimes(subsetOnlyDoor(), keyed(['Q100000025']), MONUMENTS);
    expect(read.get('Q100000025')?.membership?.[0]?.from).toEqual(on(1995, { property: 'P31', statement: 'Q100000025$cc01' }));
  });

  it('reads a role class dated by a point in time as dated: a structure of 1980, a memorial in 1995', async () => {
    const read = await readLifetimes(subsetOnlyDoor(), keyed(['Q100000026']), MONUMENTS);
    expect(read.get('Q100000026')?.membership?.[0]?.from).toEqual(on(1995, { property: 'P31', statement: 'Q100000026$cc01' }));
  });

  it('still reads a monument whose item names no class of one: the Russia-Bashkir Monument of Friendship, a built structure', async () => {
    const read = await readLifetimes(subsetOnlyDoor(), keyed(['Q4302175']), MONUMENTS);
    expect(read.get('Q4302175')?.membership?.[0]?.from).toEqual(on(1965, { month: 8, day: 7, property: 'P1619' }));
  });

  it('still reads what no monument\'s works explain: Floyd Bennett Field\'s airport, the Big Roundabout\'s reopening 74 years on', async () => {
    const read = await readLifetimes(subsetOnlyDoor(), keyed(['Q1430350', 'Q133830814']), MONUMENTS);
    expect(read.get('Q1430350')?.membership?.[0]?.from).toEqual(on(1931, { month: 5, day: 23, property: 'P1619' }));
    expect(read.get('Q133830814')?.membership?.[0]?.from).toEqual(on(2024, { month: 5, day: 23, property: 'P1619' }));
  });
});

describe('an art museum\'s membership starts at its opening, on a building\'s item only (#3133)', () => {
  it('starts the Forbidden City\'s at its opening of 1923', async () => {
    const read = await readLifetimes(subsetOnlyDoor(), keyed(['Q80290']), ART_MUSEUMS);
    expect(read.get('Q80290')?.place.stood).toEqual([open(on(1420, { property: 'P571' }))]);
    expect(read.get('Q80290')?.membership).toEqual([open(on(1923, { property: 'P1619' }))]);
  });

  it('reads none on an institution\'s item: the Musée Rodin\'s opening of 2018 is a reopening', async () => {
    const read = await readLifetimes(subsetOnlyDoor(), keyed(['Q650519']), ART_MUSEUMS);
    expect(read.get('Q650519')?.membership ?? []).toEqual([]);
  });

  it('reads no dedication and no memorial class', async () => {
    const read = await readLifetimes(subsetOnlyDoor(), keyed(['Q1571266', 'Q315187']), ART_MUSEUMS);
    expect(read.get('Q1571266')?.membership ?? []).toEqual([]);
    expect(read.get('Q315187')?.membership ?? []).toEqual([]);
  });
});

describe('a membership\'s start on the live service, as the subset reads it (#3133)', () => {
  const e = (qid: string) => ({ type: 'uri', value: `http://www.wikidata.org/entity/${qid}` });
  const lit = (value: string) => ({ type: 'literal', value });
  const node = (id: string) => ({ type: 'uri', value: `http://www.wikidata.org/entity/statement/${id}` });
  const dated = (qid: string, property: string, statement: string, at: string, precision: string) => ({
    e: e(qid), datedProperty: lit(property), datedStatement: node(statement), dated: lit(at), datedPrecision: lit(precision),
  });
  const event = (qid: string, what: string, statement: string, at: string) => ({
    e: e(qid), datedEvent: e(what), eventStatement: node(statement), eventQualifier: lit('P585'), eventAt: lit(at), eventAtPrecision: lit('11'),
  });
  const classAt = (qid: string, cls: string, statement: string, at: string, ended = false) => ({
    e: e(qid), classStatement: node(statement), timedClass: e(cls), classQualifier: lit('P580'), classAt: lit(at), classAtPrecision: lit('9'),
    ...(ended ? { classEnded: lit('1949-01-01T00:00:00Z') } : {}),
  });

  /** The live answer, as the subset's: the memorial tree, and the roots each class the items carry lies under (`ROOTS_OF`). */
  const live = () => vi.fn(async (query: string, options?: { kind?: string }) => {
    if (options?.kind === 'classes' && /\?root/.test(query)) {
      const asked = (pattern: RegExp) => [...(query.match(pattern)?.[1].matchAll(/wd:(Q\d+)/g) ?? [])].map((m) => m[1]);
      const roots = asked(/VALUES \?root \{([^}]*)\}/);
      return asked(/VALUES \?c \{([^}]*)\}/).flatMap((cls) => (ROOTS_OF[cls] ?? []).filter((root) => roots.includes(root)).map((root) => ({ c: e(cls), root: e(root) })));
    }
    if (options?.kind === 'classes') return /wd:Q5003624 /.test(query) ? [{ c: e('Q5003624') }, { c: e('Q575759') }] : [];
    return [
        // The Grant Memorial, from 1919, unveiled on 27 April 1922.
        { e: e('Q1571266'), known: lit('20') }, { e: e('Q1571266'), class: e('Q575759') },
        dated('Q1571266', 'P571', 'Q1571266-219b9f0e', '1919-01-01T00:00:00Z', '9'),
        event('Q1571266', 'Q55651798', 'Q1571266-8bab01de', '1922-04-27T00:00:00Z'),
        // The Buddenbrookhaus, from 1758, a memorial since 1993.
        { e: e('Q315187'), known: lit('20') }, { e: e('Q315187'), class: e('Q5003624') },
        dated('Q315187', 'P571', 'Q315187-492a57ef', '1758-01-01T00:00:00Z', '9'),
        classAt('Q315187', 'Q5003624', 'Q315187-7a035c96', '1993-01-01T00:00:00Z'),
        // The Old State House, Hartford, from 1796, a war memorial from 1921 to 1949.
        { e: e('Q7085085'), known: lit('20') }, { e: e('Q7085085'), class: e('Q575759') },
        dated('Q7085085', 'P571', 'Q7085085-a72977a3', '1796-01-01T00:00:00Z', '9'),
        classAt('Q7085085', 'Q575759', 'Q7085085-14648ac2', '1921-01-01T00:00:00Z', true),
        // A constructed item: a church built in 1900 and consecrated in 1950.
        { e: e('Q100000022'), known: lit('1') }, { e: e('Q100000022'), class: e('Q16970') },
        dated('Q100000022', 'P571', 'Q100000022-1', '1900-01-01T00:00:00Z', '9'),
        event('Q100000022', 'Q125375', 'Q100000022-2', '1950-05-01T00:00:00Z'),
        // Mount Rushmore, from 3 March 1925, dedicated on 31 October 1941.
        { e: e('Q49529132'), known: lit('60') }, { e: e('Q49529132'), class: e('Q1967454') }, { e: e('Q49529132'), class: e('Q3476533') },
        dated('Q49529132', 'P571', 'Q49529132-d89a96c3', '1925-03-03T00:00:00Z', '11'),
        dated('Q49529132', 'P1619', 'Q49529132-cb2cf44c', '1941-10-31T00:00:00Z', '11'),
      ];
  });
  const ITEMS = keyed(['Q1571266', 'Q315187', 'Q7085085', 'Q100000022', 'Q49529132']);

  it('reads an unveiling and a memorial class, and no consecration nor a class that ended', async () => {
    const read = await readLifetimes(live(), ITEMS, EVERY_START);
    expect(read.get('Q1571266')?.membership).toEqual([open(on(1922, { month: 4, day: 27, property: 'P793', statement: 'Q1571266$8bab01de' }))]);
    expect(read.get('Q315187')?.membership).toEqual([open(on(1993, { property: 'P31', statement: 'Q315187$7a035c96' }))]);
    expect(read.get('Q49529132')?.membership).toEqual([open(on(1941, { month: 10, day: 31, property: 'P1619', statement: 'Q49529132$cb2cf44c' }))]);
    expect(read.get('Q7085085')?.membership).toEqual([]);
    expect(read.get('Q100000022')?.membership).toEqual([]);
  });

  it('reads none on a monument built as one, by the live service\'s roots (ADR-0275), and still the memorial in a house of 1758', async () => {
    const read = await readLifetimes(live(), ITEMS, MONUMENTS);
    expect(read.get('Q1571266')?.membership).toEqual([]);
    expect(read.get('Q49529132')?.membership).toEqual([]);
    expect(read.get('Q315187')?.membership).toEqual([open(on(1993, { property: 'P31', statement: 'Q315187$7a035c96' }))]);
  });
});

describe('a start is read only within the last period the place stands in (membershipStartOf)', () => {
  const TODAY = { year: 2026, month: 12, day: 20 };
  const year = (y: number) => ({ year: y, month: null, day: null, span: null, circa: false });
  const facts = (opened: number): StandingFacts => ({
    ended: false, endedYear: null, endedAt: null, classes: [], standingClasses: [], classTimes: [], use: [], conservation: [], heritage: false,
    designatedSince: [], inceptions: [], placedSince: [], events: [], made: false, datedEvents: [], coordinates: [], datedUses: [],
    dated: [{ property: 'P1619', time: { year: opened, month: 0, day: 0, precision: 9 }, julian: false, circa: false, statement: 'Q1$opened' }],
  });
  const period = (from: number, to: number | null): SourcedPeriod => ({
    from: { ...year(from), property: 'P571', statement: null }, ended: to !== null, until: to === null ? null : { ...year(to), property: 'P576', statement: null }, ending: null, what: null,
  });
  const BEGINS = { dedications: true, classes: new Set<string>() };

  it('reads an opening after the place was rebuilt', () => {
    expect(membershipStartOf(facts(2005), [period(1900, 1944), period(1990, null)], BEGINS, TODAY)).toEqual(expect.objectContaining({ year: 2005 }));
  });

  it('reads none from before the place was rebuilt, nor on a place gone, nor ahead', () => {
    expect(membershipStartOf(facts(1960), [period(1900, 1944), period(1990, null)], BEGINS, TODAY)).toBeNull();
    expect(membershipStartOf(facts(1960), [period(1900, 1990)], BEGINS, TODAY)).toBeNull();
    expect(membershipStartOf(facts(2030), [period(1950, null)], BEGINS, TODAY)).toBeNull();
  });

  it('reads none where the place reports no beginning', () => {
    expect(membershipStartOf(facts(2005), [], BEGINS, TODAY)).toBeNull();
  });
});
