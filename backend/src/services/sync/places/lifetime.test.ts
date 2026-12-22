/**
 * #2578, #1719: a place's periods as its item states them, read through the subset's
 * reader from the statements the development subset holds (dump of
 * 2026-10-26, read on 2026-11-16), cut to what the rule and the gone rules
 * read: the dated statements (P571, P1619, P576, P3999), the state of use
 * (P5817) and of conservation (P5816), the heritage designations (P1435) and
 * the significant events of a destruction or a rebuilding (P793) with the
 * qualifiers that date them and the one that names a part (P518). Times keep
 * their calendar model only where it is Julian.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CompactStatement } from '../../dumps/wikidata/compactEntity.js';

const claimsOf = vi.hoisted(() => new Map<string, Record<string, unknown>>());
vi.mock('../subset/entities.js', () => ({
  entitiesOf: vi.fn(async (ids: string[]) => new Map(ids.filter((id) => claimsOf.has(id)).map((id) => [id, {
    sitelinks: 0, entity: { id, labels: {}, descriptions: {}, claims: claimsOf.get(id) as Record<string, CompactStatement[]> },
  }]))),
}));

import { eventWordOf, standingFactsOf, subsetStandingFacts } from '../subset/standing.js';
import { buildingEnd, siteEnd, structureEnd, venueEnd, workEnd, type EndReading, type EndRule, type StandingFacts } from './gone.js';
import { endsSinceItBegan, lifetimeOf, readLifetimes, type UsesReading } from './lifetime.js';
import type { UsesRead } from './uses.js';

const JULIAN = 'http://www.wikidata.org/entity/Q1985786';

const STATEMENTS: Record<string, Record<string, unknown>> = {
  // Göbekli Tepe
  Q214944: {"P571": [{"id": "Q214944$899b45c8-40f2-5adb-2e34-0709364b6161", "value": {"time": "-9999-01-01T00:00:00Z", "precision": 6}, "qualifiers": {"P1480": ["Q5727902"]}}], "P576": [{"id": "Q214944$50d835b9-4a90-f4cb-aade-f9eaac2895ac", "value": {"time": "-7000-00-00T00:00:00Z", "precision": 6, "calendarmodel": "http://www.wikidata.org/entity/Q1985786"}}], "P1435": [{"id": "Q214944$f32e1a26-4f99-a263-2974-ef727e96d039", "value": "Q9259", "rank": "preferred", "qualifiers": {"P580": [{"time": "+2018-07-01T00:00:00Z", "precision": 11}]}}, {"id": "Q214944$f78ebcc9-460c-e12d-d7fc-0dc4ea3a80b4", "value": "Q1459900", "rank": "deprecated", "qualifiers": {"P580": [{"time": "+2011-04-15T00:00:00Z", "precision": 11}], "P582": [{"time": "+2018-06-30T00:00:00Z", "precision": 11}]}}], "P5816": [{"id": "Q214944$F223D3CB-5D4F-420A-AA8D-B7A61F6FCE2D", "value": "Q56557591"}]},
  // Pergamon Museum
  Q157298: {"P571": [{"id": "Q157298$65DE6523-3836-443C-BE8F-F3086D3CB287", "value": {"time": "+1910-01-01T00:00:00Z", "precision": 9}}], "P1435": [{"id": "Q157298$48E724EB-DA6E-493F-8EFF-23E3262A9024", "value": "Q811165"}], "P1619": [{"id": "Q157298$A6DA5594-656C-479F-8B3B-E050F84BE7D2", "value": {"time": "+1910-00-00T00:00:00Z", "precision": 9}}]},
  // Nelson's Pillar
  Q2350741: {"P571": [{"id": "Q2350741$588C6C07-E5DD-4A68-B793-D270B9FDD5C4", "value": {"time": "+1808-00-00T00:00:00Z", "precision": 9}}], "P576": [{"id": "Q2350741$e0964237-4486-5bd4-7a4f-6633f7856e35", "value": {"time": "+1966-03-08T00:00:00Z", "precision": 11}}], "P793": [{"id": "Q2350741$1333e4a7-4020-c552-75e0-9f467d1dd2b4", "value": "Q331483"}], "P1619": [{"id": "Q2350741$409e90d1-46ab-7d18-8527-20fa02a9516e", "value": {"time": "+1809-10-21T00:00:00Z", "precision": 11}}], "P3999": [{"id": "Q2350741$7F3F88C1-F0D2-482B-84BF-EA1612809197", "value": {"time": "+1966-03-08T00:00:00Z", "precision": 11}}]},
  // Arch of Reunification
  Q94731: {"P571": [{"id": "Q94731$b76f4bd3-4c52-094b-2c00-875000cd3606", "value": {"time": "+2001-00-00T00:00:00Z", "precision": 9}}], "P576": [{"id": "Q94731$3df03b58-4015-4cb2-211a-fe043c4ba908", "value": {"time": "+2024-01-00T00:00:00Z", "precision": 10}}], "P793": [{"id": "Q94731$db319ee6-4763-2e11-3f30-add81a1a0f22", "value": "Q17781833"}], "P1619": [{"id": "Q94731$f23a86eb-4c48-e88d-d0e3-d907a46a8171", "value": {"time": "+2001-08-00T00:00:00Z", "precision": 10}}], "P5816": [{"id": "Q94731$c612a1b9-42d6-e3f4-66e1-7b7369c17ae2", "value": "Q56556915"}]},
  // Cathedral of Christ the Saviour
  Q194474: {"P571": [{"id": "Q194474$0D32E330-80AF-431D-A6FB-257E18677920", "value": {"time": "+2000-08-19T00:00:00Z", "precision": 11}}], "P576": [{"id": "Q194474$cb21ee04-40c9-437a-d682-4cc31e439511", "value": {"time": "+1931-12-05T00:00:00Z", "precision": 11}}], "P793": [{"id": "Q194474$497b8e02-4250-fc15-fd13-b549db5375c6", "value": "Q1650581", "qualifiers": {"P585": [{"time": "+1931-12-05T00:00:00Z", "precision": 11}]}}], "P1435": [{"id": "Q194474$B153B509-0823-4526-940D-87F8EFBC4F50", "value": "Q105835774"}], "P1619": [{"id": "Q194474$903BF5EC-F2AC-49AD-9037-EFFF5E0E42D8", "value": {"time": "+1883-00-00T00:00:00Z", "precision": 9}}], "P5816": [{"id": "Q194474$3449F2D7-3743-4AC2-AFFB-1C5340F3A7DF", "value": "Q56556915"}, {"id": "Q194474$64675777-43b7-5597-b5d6-4031abefe1c7", "value": "Q1370468", "qualifiers": {"P580": [{"time": "+1995-00-00T00:00:00Z", "precision": 9}]}}]},
  // Notre-Dame de Paris
  Q2981: {"P571": [{"id": "Q2981$14AB2599-D418-4F62-8805-73DB2B5FB80A", "value": {"time": "+1163-00-00T00:00:00Z", "precision": 9, "calendarmodel": "http://www.wikidata.org/entity/Q1985786"}}], "P1435": [{"id": "Q2981$BBB99B60-359B-40E6-8856-FAB034CA8D3C", "value": "Q10387684", "qualifiers": {"P580": [{"time": "+1862-00-00T00:00:00Z", "precision": 9}]}}], "P1619": [{"id": "Q2981$fb067d68-4cab-e6b3-3362-82be53a1b4f0", "value": {"time": "+2024-12-07T00:00:00Z", "precision": 11}}]},
  // Registan
  Q1373583: {"P571": [{"id": "Q1373583$c479308e-4ab3-e7c5-4397-8fad4b6f2dda", "value": {"time": "+1417-00-00T00:00:00Z", "precision": 9, "calendarmodel": "http://www.wikidata.org/entity/Q1985786"}}], "P576": [{"id": "Q1373583$b0c92fe5-4730-7cde-019c-cb40d489b03a", "value": {"time": "+1420-00-00T00:00:00Z", "precision": 9, "calendarmodel": "http://www.wikidata.org/entity/Q1985786"}}], "P1435": [{"id": "Q1373583$AB1BEA44-0104-4D5E-88E8-80F0B10E5AB2", "value": "Q122215934"}]},
  // Bath Abbey
  Q334399: {"P571": [{"id": "Q334399$A6C38473-BB77-4107-9F2F-08CC86634D0B", "value": {"time": "+1572-00-00T00:00:00Z", "precision": 9, "calendarmodel": "http://www.wikidata.org/entity/Q1985786"}}], "P576": [{"id": "Q334399$0DF2237F-613A-4AB5-A855-2F94161C62E7", "value": {"time": "+1539-01-01T00:00:00Z", "precision": 9}}], "P1435": [{"id": "Q334399$513BDEEA-7A09-4EDE-A9C0-62833794FD99", "value": "Q15700818", "qualifiers": {"P580": [{"time": "+1950-06-12T00:00:00Z", "precision": 11}]}}]},
  // Kakhovka Dam
  Q119210467: {"P571": [{"id": "Q119210467$38569E6A-AE3D-4017-9598-DEAC94E8B15C", "value": {"time": "+1950-00-00T00:00:00Z", "precision": 9}}], "P576": [{"id": "Q119210467$C57C1910-6CCB-4A6A-A5E4-3E41A1F24056", "value": {"time": "+2023-06-06T00:00:00Z", "precision": 11}}], "P5816": [{"id": "Q119210467$3EDFA098-6334-45F9-AAAE-CBE30A703448", "value": "Q56556915"}]},
  // Dohány Street Synagogue
  Q754397: {"P571": [{"id": "Q754397$196619EF-823C-444E-8444-F22C5E1E4817", "value": {"time": "+1854-00-00T00:00:00Z", "precision": 9}}], "P580": [{"id": "Q754397$9b09786e-462c-48f7-9c7d-7d48e8ae452a", "value": {"time": "+1854-00-00T00:00:00Z", "precision": 9}}], "P582": [{"id": "Q754397$a9aa9c03-4265-d07f-33d2-0b04db5bffab", "value": {"time": "+1859-00-00T00:00:00Z", "precision": 9}}], "P1619": [{"id": "Q754397$72d55406-4d17-e17a-7793-d404dd69eecc", "value": {"time": "+1859-09-06T00:00:00Z", "precision": 11}}]},
  // Cardiff Castle: begun in the 1080s, from 1081 (#2724)
  Q1035742: {"P571": [{"id": "Q1035742$26fed20d-4172-c14b-3373-37fe28d7af17", "value": {"time": "+1080-00-00T00:00:00Z", "precision": 8, "calendarmodel": JULIAN}, "qualifiers": {"P1319": [{"time": "+1081-00-00T00:00:00Z", "precision": 9, "calendarmodel": JULIAN}]}}]},
  // Modena Cathedral: begun in the 11th century, from 9 June 1099 to 1106 (#2724)
  Q753721: {"P571": [{"id": "Q753721$BF1AC63B-9A20-4009-AD1C-F4B5508DD925", "value": {"time": "+1050-01-01T00:00:00Z", "precision": 7}, "qualifiers": {"P1319": [{"time": "+1099-06-09T00:00:00Z", "precision": 11, "calendarmodel": JULIAN}], "P1326": [{"time": "+1106-00-00T00:00:00Z", "precision": 9, "calendarmodel": JULIAN}]}}]},
  // Not items: a Julian leap day the Gregorian calendar lacks, and a day the Julian calendar lacks.
  Q9719001: {"P571": [{"id": "Q9719001$aa01", "value": {"time": "+1500-02-29T00:00:00Z", "precision": 11, "calendarmodel": JULIAN}}]},
  Q9719002: {"P571": [{"id": "Q9719002$aa02", "value": {"time": "+1500-02-30T00:00:00Z", "precision": 11, "calendarmodel": JULIAN}}, {"id": "Q9719002$aa03", "value": {"time": "+1501-00-00T00:00:00Z", "precision": 9}}]},
  // Not items: Mohenjo-daro's end time about 1700 BC, alone; the Arch of Neutrality's 1998, 2010 and end in 2010.
  Q9719004: {"P582": [{"id": "Q9719004$aa05", "value": {"time": "-1700-00-00T00:00:00Z", "precision": 7}, "qualifiers": {"P1480": ["Q5727902"]}}]},
  Q9719005: {"P571": [{"id": "Q9719005$aa06", "value": {"time": "+1998-00-00T00:00:00Z", "precision": 9}}, {"id": "Q9719005$aa07", "value": {"time": "+2010-00-00T00:00:00Z", "precision": 9}}], "P576": [{"id": "Q9719005$aa08", "value": {"time": "+2010-00-00T00:00:00Z", "precision": 9}}]},
  // Not an item: begun in 1854, ended in 1859 stated to the year, and opened on 6 September 1859.
  Q9719006: {"P571": [{"id": "Q9719006$aa09", "value": {"time": "+1854-00-00T00:00:00Z", "precision": 9}}], "P576": [{"id": "Q9719006$aa10", "value": {"time": "+1859-00-00T00:00:00Z", "precision": 9}}], "P1619": [{"id": "Q9719006$aa11", "value": {"time": "+1859-09-06T00:00:00Z", "precision": 11}}]},
  // Not items: a work set up in 2019 (to the year) and removed on 14 June 2019; an inception in 1800, an end in
  // the 1950s and an opening in 1955; an inception to the 1600s century and an end in 1550; an inception on a
  // 30 February of the Julian calendar beside the start and end of a building.
  Q9719007: {"P571": [{"id": "Q9719007$aa12", "value": {"time": "+2019-00-00T00:00:00Z", "precision": 9}}], "P576": [{"id": "Q9719007$aa13", "value": {"time": "+2019-06-14T00:00:00Z", "precision": 11}}]},
  Q9719008: {"P571": [{"id": "Q9719008$aa14", "value": {"time": "+1800-00-00T00:00:00Z", "precision": 9}}], "P576": [{"id": "Q9719008$aa15", "value": {"time": "+1950-00-00T00:00:00Z", "precision": 8}}], "P1619": [{"id": "Q9719008$aa16", "value": {"time": "+1955-00-00T00:00:00Z", "precision": 9}}]},
  Q9719009: {"P571": [{"id": "Q9719009$aa17", "value": {"time": "+1600-00-00T00:00:00Z", "precision": 7}}], "P576": [{"id": "Q9719009$aa18", "value": {"time": "+1550-00-00T00:00:00Z", "precision": 9}}]},
  Q9719010: {"P571": [{"id": "Q9719010$aa19", "value": {"time": "+1500-02-30T00:00:00Z", "precision": 11, "calendarmodel": JULIAN}}], "P580": [{"id": "Q9719010$aa20", "value": {"time": "+1854-00-00T00:00:00Z", "precision": 9}}], "P582": [{"id": "Q9719010$aa21", "value": {"time": "+1859-00-00T00:00:00Z", "precision": 9}}]},
  // Not an item: begun 1800, ended 1900, started 1950, ended 2010 and started 2010, all to the year.
  Q9719011: {"P571": [{"id": "Q9719011$aa22", "value": {"time": "+1800-00-00T00:00:00Z", "precision": 9}}, {"id": "Q9719011$aa23", "value": {"time": "+1950-00-00T00:00:00Z", "precision": 9}}, {"id": "Q9719011$aa24", "value": {"time": "+2010-00-00T00:00:00Z", "precision": 9}}], "P576": [{"id": "Q9719011$aa25", "value": {"time": "+1900-00-00T00:00:00Z", "precision": 9}}, {"id": "Q9719011$aa26", "value": {"time": "+2010-00-00T00:00:00Z", "precision": 9}}]},
  // Not an item: begun 1800, ended 2000, started 2000 and again 2005, all to the year.
  Q9719012: {"P571": [{"id": "Q9719012$aa27", "value": {"time": "+1800-00-00T00:00:00Z", "precision": 9}}, {"id": "Q9719012$aa28", "value": {"time": "+2000-00-00T00:00:00Z", "precision": 9}}, {"id": "Q9719012$aa29", "value": {"time": "+2005-00-00T00:00:00Z", "precision": 9}}], "P576": [{"id": "Q9719012$aa30", "value": {"time": "+2000-00-00T00:00:00Z", "precision": 9}}]},
  // Not items: begun 1900, ended 1950, started 1960, ended 1990 and started 2000; begun 1900, ended 1990 and
  // started 2000; begun 1900 and ended on 25 December 2026, a day still ahead of the day the tests read on;
  // begun 1900 and ended in 2027, the year after it.
  Q9719013: {"P571": [{"id": "Q9719013$aa31", "value": {"time": "+1900-00-00T00:00:00Z", "precision": 9}}, {"id": "Q9719013$aa32", "value": {"time": "+1960-00-00T00:00:00Z", "precision": 9}}, {"id": "Q9719013$aa33", "value": {"time": "+2000-00-00T00:00:00Z", "precision": 9}}], "P576": [{"id": "Q9719013$aa34", "value": {"time": "+1950-00-00T00:00:00Z", "precision": 9}}, {"id": "Q9719013$aa35", "value": {"time": "+1990-00-00T00:00:00Z", "precision": 9}}]},
  Q9719014: {"P571": [{"id": "Q9719014$aa36", "value": {"time": "+1900-00-00T00:00:00Z", "precision": 9}}, {"id": "Q9719014$aa37", "value": {"time": "+2000-00-00T00:00:00Z", "precision": 9}}], "P576": [{"id": "Q9719014$aa38", "value": {"time": "+1990-00-00T00:00:00Z", "precision": 9}}]},
  Q9719015: {"P571": [{"id": "Q9719015$aa39", "value": {"time": "+1900-00-00T00:00:00Z", "precision": 9}}], "P576": [{"id": "Q9719015$aa40", "value": {"time": "+2026-12-25T00:00:00Z", "precision": 11}}]},
  Q9719016: {"P571": [{"id": "Q9719016$aa41", "value": {"time": "+1900-00-00T00:00:00Z", "precision": 9}}], "P576": [{"id": "Q9719016$aa42", "value": {"time": "+2027-00-00T00:00:00Z", "precision": 9}}]},
  // Ponte Santa Trinita
  Q545578: {"P571": [{"id": "Q545578$4079b346-45a2-32b5-2fc6-c2cc3ea04cfb", "value": {"time": "+1252-00-00T00:00:00Z", "precision": 9, "calendarmodel": "http://www.wikidata.org/entity/Q1985786"}}], "P576": [{"id": "Q545578$8c07d366-453c-6414-1ee7-615bdc26fe79", "value": {"time": "+1944-00-00T00:00:00Z", "precision": 9}}, {"id": "Q545578$05b3fba1-4b15-01f7-167d-b9fa1064207e", "value": {"time": "+1557-00-00T00:00:00Z", "precision": 9, "calendarmodel": "http://www.wikidata.org/entity/Q1985786"}}], "P1619": [{"id": "Q545578$2E5A247A-1156-4C18-AACC-B919BA1DB4C9", "value": {"time": "+1569-00-00T00:00:00Z", "precision": 9}}, {"id": "Q545578$b0b4dfc1-4472-ca8f-00ad-4bdc01172305", "value": {"time": "+1958-03-16T00:00:00Z", "precision": 11}}]},
  // Stari Most, the Old Bridge in Mostar
  Q188528: {"P571": [{"id": "Q188528$ab2eae0b-4351-f207-8f0d-27cd0c7b6495", "value": {"time": "+1566-00-00T00:00:00Z", "precision": 9, "calendarmodel": "http://www.wikidata.org/entity/Q1985786"}}], "P793": [{"id": "Q188528$91085467-475f-7108-7015-7d324aaf6575", "value": "Q385378", "qualifiers": {"P580": [{"time": "+1557-00-00T00:00:00Z", "precision": 9, "calendarmodel": "http://www.wikidata.org/entity/Q1985786"}], "P582": [{"time": "+1566-00-00T00:00:00Z", "precision": 9, "calendarmodel": "http://www.wikidata.org/entity/Q1985786"}]}}, {"id": "Q188528$9c39edd7-4700-2bdd-b181-5c66539235c5", "value": "Q17781833", "qualifiers": {"P585": [{"time": "+1993-11-09T00:00:00Z", "precision": 11}]}}, {"id": "Q188528$eabd5cdc-4fa2-abcf-a537-254cbf2bcb8a", "value": "Q1370468", "qualifiers": {"P580": [{"time": "+2001-06-07T00:00:00Z", "precision": 11}], "P582": [{"time": "+2004-07-23T00:00:00Z", "precision": 11}]}}], "P1435": [{"id": "Q188528$DEB4A152-D517-43A7-8EE0-CBFD7CD2F976", "value": "Q12637954"}], "P1619": [{"id": "Q188528$DE8ACCDD-07AC-4FE4-AF36-652669766F4D", "value": {"time": "+1567-00-00T00:00:00Z", "precision": 9}}]},
  // Kintai Bridge
  Q1196460: {"P571": [{"id": "Q1196460$82618FC9-12BC-420E-98BB-9AB1AB9A7966", "value": {"time": "+1673-00-00T00:00:00Z", "precision": 9}}], "P793": [{"id": "Q1196460$1063075a-4616-9d62-5283-21d0a0d6d870", "value": "Q331483", "qualifiers": {"P585": [{"time": "+1950-09-14T00:00:00Z", "precision": 11}]}}, {"id": "Q1196460$c619a92e-4a98-17df-36e4-d07a9d96edfa", "value": "Q2478058", "qualifiers": {"P585": [{"time": "+1953-00-00T00:00:00Z", "precision": 9}]}}, {"id": "Q1196460$dc7b359e-415d-37e0-6365-42ff235d2b75", "value": "Q2478058", "qualifiers": {"P585": [{"time": "+1674-11-30T00:00:00Z", "precision": 11}]}}, {"id": "Q1196460$01306f48-45a6-9534-77d9-620bf3937c0a", "value": "Q2144402", "qualifiers": {"P585": [{"time": "+2004-00-00T00:00:00Z", "precision": 9}]}}], "P1619": [{"id": "Q1196460$6988aa36-4c69-c35d-5744-e6a5f1761070", "value": {"time": "+1679-00-00T00:00:00Z", "precision": 9}}]},
  // Ponte Pietra
  Q540546: {"P571": [{"id": "Q540546$bbb41e14-4ec4-082b-bc88-f676a51570c8", "value": {"time": "-0100-00-00T00:00:00Z", "precision": 9, "calendarmodel": "http://www.wikidata.org/entity/Q1985786"}, "qualifiers": {"P1480": ["Q5727902"]}}], "P793": [{"id": "Q540546$9fe832c5-49fd-74cc-f332-c1596b6d68e1", "value": "Q1650581", "qualifiers": {"P585": [{"time": "+1945-04-24T00:00:00Z", "precision": 11}]}}], "P1619": [{"id": "Q540546$922FDD11-82DE-462E-922A-C68C22D0F67D", "value": {"time": "+1959-00-00T00:00:00Z", "precision": 9}}]},
  // Church of Our Lady, Dresden
  Q157229: {"P571": [{"id": "Q157229$A23A7520-B5C3-4013-AC71-A6A813D5FBFF", "value": {"time": "+1726-00-00T00:00:00Z", "precision": 9}}], "P576": [{"id": "Q157229$A36E22E2-BC91-45C7-9DFE-BCC55B2CC6B4", "value": {"time": "+1945-02-15T00:00:00Z", "precision": 11}}], "P793": [{"id": "Q157229$e6685d19-4253-6dac-fae7-32699baf1a4f", "value": "Q1370468", "qualifiers": {"P585": [{"time": "+2005-10-30T00:00:00Z", "precision": 11}]}}], "P1435": [{"id": "Q157229$d4392b38-41d1-1397-0a56-e6c511ab7d48", "value": "Q811165"}]},
  // Vizcaya Bridge
  Q331996: {"P793": [{"id": "Q331996$695d8d10-4d0f-956a-ee42-7b64be2b48a6", "value": "Q17781833", "qualifiers": {"P585": [{"time": "+1937-06-17T00:00:00Z", "precision": 11}]}}, {"id": "Q331996$cc4a2242-4bb3-2b3f-ba91-4ccef9fc1199", "value": "Q16571590", "qualifiers": {"P585": [{"time": "+1941-06-19T00:00:00Z", "precision": 11}]}}], "P1619": [{"id": "Q331996$6AB7B9F3-98CA-4AA2-BE68-6490EA5BF3D3", "value": {"time": "+1893-00-00T00:00:00Z", "precision": 9}}]},
  // Cedar Covered Bridge
  Q5018318: {"P571": [{"id": "Q5018318$c1c6ed2f-407a-74f9-b868-7d9654d42dab", "value": {"time": "+1883-00-00T00:00:00Z", "precision": 9}}], "P793": [{"id": "Q5018318$c7109a45-400a-5a8d-127f-fa8fa4b93044", "value": "Q17781833", "qualifiers": {"P585": [{"time": "+2002-09-03T00:00:00Z", "precision": 11}]}}, {"id": "Q5018318$3597951f-4264-2e89-804e-21eac3a0d517", "value": "Q2478058", "qualifiers": {"P585": [{"time": "+2004-00-00T00:00:00Z", "precision": 9}]}}, {"id": "Q5018318$9d646573-440f-eb4a-8b22-783bba2e29c4", "value": "Q17781833", "qualifiers": {"P585": [{"time": "+2017-04-15T00:00:00Z", "precision": 11}]}}, {"id": "Q5018318$61d6525e-4c73-f1dc-9b46-630dca07525e", "value": "Q2478058", "qualifiers": {"P585": [{"time": "+2019-00-00T00:00:00Z", "precision": 9}]}}]},
  // Berlin Cathedral
  Q154563: {"P571": [{"id": "Q154563$951D0EF2-3A21-40AF-906E-ABE49218F544", "value": {"time": "+1894-00-00T00:00:00Z", "precision": 9}}], "P793": [{"id": "Q154563$a73364b3-4b2a-a5cd-ec67-26a95632b04d", "value": "Q678146", "qualifiers": {"P585": [{"time": "+1944-05-24T00:00:00Z", "precision": 11}]}}, {"id": "Q154563$c4063bf6-45cf-38a3-dd71-5a4e1fb2544f", "value": "Q1370468", "qualifiers": {"P580": [{"time": "+1975-00-00T00:00:00Z", "precision": 9}], "P582": [{"time": "+1993-00-00T00:00:00Z", "precision": 9}]}}], "P1619": [{"id": "Q154563$6A947212-93FA-4751-9106-C8E626900EDA", "value": {"time": "+1905-02-26T00:00:00Z", "precision": 11}}]},
  // Kinkaku-ji
  Q270983: {"P571": [{"id": "Q270983$6998f3a9-432c-477c-fad6-d92b706efba8", "value": {"time": "+1397-00-00T00:00:00Z", "precision": 9, "calendarmodel": "http://www.wikidata.org/entity/Q1985786"}}], "P793": [{"id": "Q270983$374153a3-4201-d0ce-196a-eb76e1c8477f", "value": "Q168983", "qualifiers": {"P585": [{"time": "+1950-00-00T00:00:00Z", "precision": 9}]}}, {"id": "Q270983$59a6011b-4e0b-2c77-1f96-b586c90ab71c", "value": "Q1370468", "qualifiers": {"P585": [{"time": "+1955-00-00T00:00:00Z", "precision": 9}]}}]},
  // Hirano Shrine
  Q738971: {"P571": [{"id": "Q738971$3a4e66d5-4633-db3d-9a28-82d2f27b61a4", "value": {"time": "+0782-00-00T00:00:00Z", "precision": 9, "calendarmodel": "http://www.wikidata.org/entity/Q1985786"}}], "P793": [{"id": "Q738971$fd225362-4b4c-cd1a-869b-4dedac187d71", "value": "Q17781833", "qualifiers": {"P518": ["Q3125745"], "P585": [{"time": "+2018-09-04T00:00:00Z", "precision": 11}]}}, {"id": "Q738971$73ed2d85-4404-ad55-72a9-8914f8544dca", "value": "Q1370468", "qualifiers": {"P518": ["Q3125745"], "P582": [{"time": "+2021-09-00T00:00:00Z", "precision": 10}]}}]},
  // Bebelplatz
  Q699504: {"P571": [{"id": "Q699504$EFBCC925-8B24-45CC-A23D-B8E2535C5A55", "value": {"time": "+1740-00-00T00:00:00Z", "precision": 9}}], "P793": [{"id": "Q699504$3ed37f57-4fac-f777-a53f-a0acde216c8d", "value": "Q17781833", "qualifiers": {"P585": [{"time": "+1928-00-00T00:00:00Z", "precision": 9}]}}, {"id": "Q699504$e757453b-419b-9bc1-9186-7467091591b3", "value": "Q2478058", "qualifiers": {"P585": [{"time": "+1928-00-00T00:00:00Z", "precision": 9}]}}, {"id": "Q699504$7bcfdf8c-482f-4ded-5846-a4d2374f2b95", "value": "Q17781833"}]},
  // Buddhas of Bamiyan
  Q484458: {"P793": [{"id": "Q484458$17fb2bd3-4f2e-630d-e745-c98e8daf7bc3", "value": "Q331483", "qualifiers": {"P585": [{"time": "+2001-00-00T00:00:00Z", "precision": 9}]}}], "P1435": [{"id": "Q484458$8B4B1305-0D29-4336-A87A-0ACCD852D6A6", "value": "Q43113623"}], "P5816": [{"id": "Q484458$6b3b28cf-4e3a-8beb-6115-5f5cb1644133", "value": "Q56556915"}]},
  // Pembroke Castle
  Q1422235: {"P571": [{"id": "Q1422235$15099439-44c4-5949-685a-8b3c587d5a04", "value": {"time": "+1093-00-00T00:00:00Z", "precision": 9, "calendarmodel": "http://www.wikidata.org/entity/Q1985786"}}], "P793": [{"id": "Q1422235$1e43e61c-4934-f0a1-0f87-ac4ecc5c308c", "value": "Q2238935", "qualifiers": {"P585": [{"time": "+1648-00-00T00:00:00Z", "precision": 9}]}}, {"id": "Q1422235$54e78d45-49c9-2d0c-2a84-76b6c4a96cd1", "value": "Q1370468", "qualifiers": {"P580": [{"time": "+1928-00-00T00:00:00Z", "precision": 9}]}}]},
  // Byōdō-in
  Q61094: {"P571": [{"id": "Q61094$00d98890-45fd-de40-ca0f-415990b5d953", "value": {"time": "+1052-00-00T00:00:00Z", "precision": 9, "calendarmodel": "http://www.wikidata.org/entity/Q1985786"}}], "P793": [{"id": "Q61094$a062435e-448d-fe06-d5c8-bd1da4603aa5", "value": "Q17781833", "qualifiers": {"P585": [{"time": "+1336-00-00T00:00:00Z", "precision": 9, "calendarmodel": "http://www.wikidata.org/entity/Q1985786"}]}}]},
  // Odeon of Herodes Atticus
  Q1328165: {"P571": [{"id": "Q1328165$b14399e4-44b9-a65a-fd10-d197a62192b9", "value": {"time": "+0161-00-00T00:00:00Z", "precision": 9, "calendarmodel": "http://www.wikidata.org/entity/Q1985786"}}], "P793": [{"id": "Q1328165$8e7fad9b-41e4-93b2-a79e-d98c8db8d1fd", "value": "Q17781833", "qualifiers": {"P585": [{"time": "+0267-00-00T00:00:00Z", "precision": 9, "calendarmodel": "http://www.wikidata.org/entity/Q1985786"}]}}, {"id": "Q1328165$88c70b2c-4df0-da12-ce1a-d495f0521af3", "value": "Q1370468", "qualifiers": {"P580": [{"time": "+1952-00-00T00:00:00Z", "precision": 9}], "P582": [{"time": "+1953-00-00T00:00:00Z", "precision": 9}]}}]},
  // Stuttgart Collegiate Church
  Q321819: {"P571": [{"id": "Q321819$29887567-D6CA-40AC-A836-DB52FC0D24BB", "value": {"time": "+1321-00-00T00:00:00Z", "precision": 9, "calendarmodel": "http://www.wikidata.org/entity/Q1985786"}}], "P793": [{"id": "Q321819$f2ce1d7d-4b50-472f-bc1e-ba5e182fe908", "value": "Q2478058", "qualifiers": {"P518": ["Q207707"], "P585": [{"time": "+1826-00-00T00:00:00Z", "precision": 9}]}}, {"id": "Q321819$a9934859-4ded-f749-1712-5514b3d6105a", "value": "Q17781833", "qualifiers": {"P585": [{"time": "+1944-00-00T00:00:00Z", "precision": 9}]}}, {"id": "Q321819$9cabb694-4415-9e2c-ebf2-fc76f089c5a7", "value": "Q2478058", "qualifiers": {"P585": [{"time": "+1950-00-00T00:00:00Z", "precision": 8}]}}, {"id": "Q321819$571f539f-4320-55d2-0a72-b0a0ffba9312", "value": "Q2478058", "qualifiers": {"P518": ["Q179232"], "P580": [{"time": "+1999-00-00T00:00:00Z", "precision": 9}], "P582": [{"time": "+2003-00-00T00:00:00Z", "precision": 9}]}}]},
  // Bronislaw Malinowski Bridge
  Q11785886: {"P571": [{"id": "Q11785886$1786cd8b-441a-3ec5-d2b5-d4e0dd011aa3", "value": {"time": "+1879-00-00T00:00:00Z", "precision": 9}}], "P793": [{"id": "Q11785886$dc151541-4215-e50f-4fce-cab4c5c3061b", "value": "Q331483", "qualifiers": {"P585": [{"time": "+1939-09-02T00:00:00Z", "precision": 11}]}}, {"id": "Q11785886$322590e1-436f-004a-3e04-c5bb623dc1f2", "value": "Q52385658", "qualifiers": {"P585": [{"time": "+1940-00-00T00:00:00Z", "precision": 9}]}}, {"id": "Q11785886$9f2f7f82-4956-6528-aaa3-fbbcd50b8e94", "value": "Q331483", "qualifiers": {"P585": [{"time": "+1945-00-00T00:00:00Z", "precision": 9}]}}, {"id": "Q11785886$6ef645d6-44cf-b0e5-3de9-c08514a61420", "value": "Q52385658", "qualifiers": {"P582": [{"time": "+1951-08-26T00:00:00Z", "precision": 11}], "P585": [{"time": "+1947-00-00T00:00:00Z", "precision": 9}]}}], "P1619": [{"id": "Q11785886$00885248-45fb-e4be-f1e0-e5001e6e1e9e", "value": {"time": "+1879-00-00T00:00:00Z", "precision": 9}}, {"id": "Q11785886$d71b8c95-4605-24e3-8e3a-74731bea5272", "value": {"time": "+1951-08-26T00:00:00Z", "precision": 11}}]},
  // Mosque of Amr ibn al-As
  Q683511: {"P793": [{"id": "Q683511$27de1751-4192-6c44-a24b-b0a3e251bfaa", "value": "Q1370468", "qualifiers": {"P585": [{"time": "+0827-00-00T00:00:00Z", "precision": 9, "calendarmodel": "http://www.wikidata.org/entity/Q1985786"}]}}]},
  // Church of St. Jaume, Alcúdia
  Q5117238: {"P571": [{"id": "Q5117238$aae0ada8-4022-2843-b7f6-f3eb7baf7e91", "value": {"time": "+1900-00-00T00:00:00Z", "precision": 7}}], "P793": [{"id": "Q5117238$af746386-4459-c22b-0553-ba7a74649b74", "value": "Q17781833", "qualifiers": {"P585": [{"time": "+1870-02-18T00:00:00Z", "precision": 11}]}}, {"id": "Q5117238$9323b185-48e1-34bc-1d51-cc8229768d13", "value": "Q2478058", "qualifiers": {"P580": [{"time": "+1882-00-00T00:00:00Z", "precision": 9}], "P582": [{"time": "+1893-07-25T00:00:00Z", "precision": 11}]}}]},
  // Not items: one destruction stated at two points in time, 1950 and 1 January 1950; an inception of 1800, a
  // destruction event in 1945 and an end of existence in 2027, the year after the day the tests read on.
  Q9719019: {"P793": [{"id": "Q9719019$aa51", "value": "Q17781833", "qualifiers": {"P585": [{"time": "+1950-00-00T00:00:00Z", "precision": 9}, {"time": "+1950-01-01T00:00:00Z", "precision": 11}]}}]},
  Q9719020: {"P571": [{"id": "Q9719020$aa52", "value": {"time": "+1800-00-00T00:00:00Z", "precision": 9}}], "P576": [{"id": "Q9719020$aa53", "value": {"time": "+2027-00-00T00:00:00Z", "precision": 9}}], "P793": [{"id": "Q9719020$aa54", "value": "Q17781833", "qualifiers": {"P585": [{"time": "+1945-00-00T00:00:00Z", "precision": 9}]}}]},
  // Not an item: begun 1800, ended 1900, opened 1952, ended in the decade of 1950 and opened 1970.
  Q9719021: {"P571": [{"id": "Q9719021$aa55", "value": {"time": "+1800-00-00T00:00:00Z", "precision": 9}}], "P576": [{"id": "Q9719021$aa56", "value": {"time": "+1900-00-00T00:00:00Z", "precision": 9}}, {"id": "Q9719021$aa57", "value": {"time": "+1950-00-00T00:00:00Z", "precision": 8}}], "P1619": [{"id": "Q9719021$aa58", "value": {"time": "+1952-00-00T00:00:00Z", "precision": 9}}, {"id": "Q9719021$aa59", "value": {"time": "+1970-00-00T00:00:00Z", "precision": 9}}]},
  // Not items: a rebuilding dated before the destruction it would answer, and one on 25 December 2026, a day
  // still ahead of the day the tests read on; a work ended in 1940 whose item states a later destruction and a rebuilding after that.
  Q9719017: {"P571": [{"id": "Q9719017$aa43", "value": {"time": "+1800-00-00T00:00:00Z", "precision": 9}}], "P793": [{"id": "Q9719017$aa44", "value": "Q1370468", "qualifiers": {"P585": [{"time": "+1940-00-00T00:00:00Z", "precision": 9}]}}, {"id": "Q9719017$aa45", "value": "Q17781833", "qualifiers": {"P585": [{"time": "+1945-00-00T00:00:00Z", "precision": 9}]}}, {"id": "Q9719017$aa46", "value": "Q1370468", "qualifiers": {"P585": [{"time": "+2026-12-25T00:00:00Z", "precision": 11}]}}]},
  Q9719018: {"P571": [{"id": "Q9719018$aa47", "value": {"time": "+1900-00-00T00:00:00Z", "precision": 9}}], "P576": [{"id": "Q9719018$aa48", "value": {"time": "+1940-00-00T00:00:00Z", "precision": 9}}], "P793": [{"id": "Q9719018$aa49", "value": "Q17781833", "qualifiers": {"P585": [{"time": "+1945-03-02T00:00:00Z", "precision": 11}]}}, {"id": "Q9719018$aa50", "value": "Q1370468", "qualifiers": {"P585": [{"time": "+1960-00-00T00:00:00Z", "precision": 9}]}}]},
  // Not items: begun 1800, destroyed with only an end time of 1944 and reconstructed by 1950; begun 1800,
  // ended 1900, reconstructed by 1950 and destroyed in 1993 (#2666).
  Q9719031: {"P571": [{"id": "Q9719031$aa60", "value": {"time": "+1800-00-00T00:00:00Z", "precision": 9}}], "P793": [{"id": "Q9719031$aa61", "value": "Q17781833", "qualifiers": {"P582": [{"time": "+1944-00-00T00:00:00Z", "precision": 9}]}}, {"id": "Q9719031$aa62", "value": "Q1370468", "qualifiers": {"P582": [{"time": "+1950-00-00T00:00:00Z", "precision": 9}]}}]},
  Q9719032: {"P571": [{"id": "Q9719032$aa63", "value": {"time": "+1800-00-00T00:00:00Z", "precision": 9}}], "P576": [{"id": "Q9719032$aa64", "value": {"time": "+1900-00-00T00:00:00Z", "precision": 9}}], "P793": [{"id": "Q9719032$aa65", "value": "Q1370468", "qualifiers": {"P582": [{"time": "+1950-00-00T00:00:00Z", "precision": 9}]}}, {"id": "Q9719032$aa66", "value": "Q17781833", "qualifiers": {"P585": [{"time": "+1993-00-00T00:00:00Z", "precision": 9}]}}]},
  // St. Francis Dam, and the St. Francis Dam disaster, a dam failure (#2683)
  Q381648: {"P31": [{"id": "Q381648$CEB2AA8B-0A58-4F9A-8F51-FE2F333166C7", "value": "Q3497167"}], "P793": [{"id": "Q381648$1796dc6b-452b-c376-de8e-e90f799754bf", "value": "Q37775802", "qualifiers": {"P585": [{"time": "+1928-03-12T00:00:00Z", "precision": 11}]}}], "P5817": [{"id": "Q381648$3d76ce59-4572-e2cf-73c4-ebeba6788e3b", "value": "Q56556915"}]},
  Q37775802: {"P31": [{"id": "Q37775802$d87eba7f-4e7c-8e34-8a90-996647ca1301", "value": "Q1033074"}]},
  // Donetsk International Airport: its end of existence is an unknown value, in 2014 (#2683)
  Q1431229: {"P31": [{"id": "q1431229$a0bea11e-4d0d-2885-85b4-bc4c96433134", "value": "Q644371"}, {"id": "Q1431229$0272e1d5-4d15-693f-94a5-814961bd0e4c", "rank": "preferred", "value": "Q19860854"}], "P571": [{"id": "Q1431229$17f4cbe3-478e-b2ef-e11e-45b38680399c", "value": {"time": "+1940-00-00T00:00:00Z", "precision": 9}}, {"id": "Q1431229$77168847-437d-e9b4-65d2-f2c3fe063dde", "value": {"time": "+1973-00-00T00:00:00Z", "precision": 9}}], "P576": [{"id": "Q1431229$6ff8e0c1-4f1b-cd64-9e2b-248930a7bb79", "value": {"somevalue": true}, "qualifiers": {"P585": [{"time": "+2014-00-00T00:00:00Z", "precision": 9}], "P828": ["Q198"]}}], "P793": [{"id": "Q1431229$6f257258-4c9e-3ff7-58f6-65ebb9206dce", "value": "Q18536369"}], "P1619": [{"id": "Q1431229$3F704C2E-437D-4CE1-B16B-54EDCD2E33A0", "value": {"time": "+1933-00-00T00:00:00Z", "precision": 9}}], "P5816": [{"id": "Q1431229$1DC92907-08DC-4971-AACF-B58AE7656B21", "value": "Q56556915"}], "P5817": [{"id": "Q1431229$244F725E-D0A8-4D1B-963A-373D3606180D", "value": "Q104664889"}]},
  // Chioggia Cathedral: burned on 26 December 1623, built again from 1633 (#2683)
  Q1111481: {"P31": [{"id": "Q1111481$D5C7597E-87A3-4924-81DF-0CD5EC9DBFFC", "value": "Q2977"}], "P571": [{"id": "Q1111481$F5A40717-6AAA-435A-98AD-A89C5285BD0B", "value": {"time": "+1633-00-00T00:00:00Z", "precision": 9}}], "P576": [{"id": "Q1111481$982EFE4A-71F5-4E45-9882-3491141EE7BE", "value": {"time": "+1623-12-26T00:00:00Z", "precision": 11}}]},
  // Not an item: the Tomb of the Unknown Soldier's 11 November 1920, stated to ten thousand years.
  Q9719003: {"P571": [{"id": "Q9719003$aa04", "value": {"time": "+1920-11-11T00:00:00Z", "precision": 5}}]},
  // Rodin Gallery
  Q7356779: {"P31": [{"id": "Q7356779$A9694F97-708C-4612-A1E8-918AF46D7ACA", "value": "Q207694"}], "P571": [{"id": "Q7356779$07185F87-E1F6-49D9-9CDF-4299962C25BF", "value": {"time": "+1999-00-00T00:00:00Z", "precision": 9}}], "P1619": [{"id": "Q7356779$60B88816-09FC-45C3-88D9-636C39B4FF12", "value": {"time": "+1999-05-14T00:00:00Z", "precision": 11}}], "P576": [{"id": "Q7356779$e97c4d42-4ba6-55b8-e064-d84a0b368d45", "value": {"time": "+2016-08-31T00:00:00Z", "precision": 11}}]},
  // Bamberg Cathedral
  Q5924: {"P31": [{"id": "q5924$C7F89ABC-E92F-4010-BF38-70BAF28C5AC3", "value": "Q56242215"}], "P571": [{"id": "Q5924$05F27A30-97BE-4B61-86E6-217C05420F37", "value": {"time": "+1004-00-00T00:00:00Z", "precision": 9, "calendarmodel": "http://www.wikidata.org/entity/Q1985786"}}], "P576": [{"id": "Q5924$DD70CCD3-600D-4CC7-B871-5018992D0D40", "value": {"time": "+1081-00-00T00:00:00Z", "precision": 9}}], "P1435": [{"id": "Q5924$B74D3BC0-F051-4142-8BD1-18874D16C60F", "value": "Q17297633"}]},
  // World Trade Center
  Q11235: {"P31": [{"id": "Q11235$26a20f86-4cb8-2aa9-97ee-936dca01841d", "value": "Q1497364"}, {"id": "Q11235$ca6d93d1-4d16-fd0e-2ebc-5126e6a6f200", "value": "Q19860854"}], "P571": [{"id": "Q11235$e44b06e4-40b9-1458-2beb-32eee7263087", "value": {"time": "+1966-08-25T00:00:00Z", "precision": 11}}], "P576": [{"id": "Q11235$d167935a-4740-15cc-2ed6-45eb05de48e0", "value": {"time": "+2001-09-11T00:00:00Z", "precision": 11}}], "P5816": [{"id": "Q11235$108FDE20-3662-49AC-9F31-A5895FCA06BF", "value": "Q56556915"}], "P793": [{"id": "Q11235$535f0ec1-401e-c946-0324-f7fdcc4d1e4c", "value": "Q1068633", "qualifiers": {"P585": [{"time": "+1966-08-25T00:00:00Z", "precision": 11}]}}, {"id": "Q11235$4131942a-4969-a275-8ce5-407deada6439", "value": "Q385378", "qualifiers": {"P580": [{"time": "+1968-08-01T00:00:00Z", "precision": 10}], "P582": [{"time": "+1987-05-01T00:00:00Z", "precision": 10}]}}, {"id": "Q11235$cb793761-4f1c-2240-caba-81d16e2ae86f", "value": "Q15051339", "qualifiers": {"P585": [{"time": "+1973-04-04T00:00:00Z", "precision": 11}]}}, {"id": "Q11235$3e15d173-4bb5-e296-57a2-e4775bd7b4ab", "value": "Q2223653", "qualifiers": {"P585": [{"time": "+1993-02-26T00:00:00Z", "precision": 11}]}}, {"id": "Q11235$cd081e00-404e-f96b-0470-59d35ee86736", "value": "Q2223653", "qualifiers": {"P585": [{"time": "+2001-09-11T00:00:00Z", "precision": 11}]}}, {"id": "Q11235$83edf30f-44e6-9309-7b51-d065ebf02bd0", "value": "Q331483", "qualifiers": {"P580": [{"time": "+2001-09-11T00:00:00Z", "precision": 11}], "P582": [{"time": "+2002-05-31T00:00:00Z", "precision": 11}]}}]},
  // Berlin Palace
  Q170119: {"P31": [{"id": "Q170119$CACE2AF5-27E1-450F-BA6C-C4286538C2B6", "value": "Q15848826"}, {"id": "Q170119$ebaf3b65-4268-d4e8-c056-118bd6a0fa99", "value": "Q751876"}, {"id": "Q170119$F2D8CD10-3187-40A8-86B6-4737210D3CE6", "value": "Q2519340"}, {"id": "Q170119$8bf79aa0-41c5-2581-f43e-6bd2b11d9287", "value": "Q19860854"}], "P571": [{"id": "Q170119$ED74BF08-D3CA-4691-9362-D9EBE2B7561B", "value": {"time": "+1451-00-00T00:00:00Z", "precision": 9, "calendarmodel": "http://www.wikidata.org/entity/Q1985786"}}], "P576": [{"id": "Q170119$7e9f6e2a-4153-e2b1-9985-12baf3eb3e05", "value": {"time": "+1950-00-00T00:00:00Z", "precision": 9}}], "P5816": [{"id": "Q170119$F774694C-9B8A-4883-B926-F6E4EB83E21D", "value": "Q56556915"}], "P793": [{"id": "Q170119$16847f02-4120-1906-fd6d-ab6edd75d653", "value": "Q27136782", "qualifiers": {"P585": [{"time": "+1443-00-00T00:00:00Z", "precision": 9}]}}, {"id": "Q170119$dbbaa17e-4950-0871-61c7-767f02bbbf44", "value": "Q18752057", "qualifiers": {"P585": [{"time": "+1443-07-31T00:00:00Z", "precision": 11}]}}, {"id": "Q170119$181f4a37-430c-38cb-94c4-040e4b4a2c1b", "value": "Q821839", "qualifiers": {"P580": [{"time": "+1440-00-00T00:00:00Z", "precision": 9}]}}, {"id": "Q170119$1e7365bf-464c-64c5-c4ac-81fedf29528d", "value": "Q385378", "qualifiers": {"P580": [{"time": "+1443-00-00T00:00:00Z", "precision": 9}], "P582": [{"time": "+1451-00-00T00:00:00Z", "precision": 9}]}}, {"id": "Q170119$b5611b52-4b11-3a06-1cba-b8efb332bc49", "value": "Q19841649", "qualifiers": {"P518": ["Q50333422"], "P585": [{"time": "+1465-00-00T00:00:00Z", "precision": 9}]}}, {"id": "Q170119$ebcdf430-4c55-8fee-0d6c-e75bba44eb13", "value": "Q2238935", "qualifiers": {"P585": [{"time": "+1537-00-00T00:00:00Z", "precision": 9}]}}, {"id": "Q170119$e66a0415-4d2e-a8b2-5686-2d4518401ab2", "value": "Q3875186", "qualifiers": {"P585": [{"time": "+1600-00-00T00:00:00Z", "precision": 7}]}}, {"id": "Q170119$c419c287-4fea-ed3f-dc73-66101e0f87a7", "value": "Q19841649", "qualifiers": {"P518": ["Q1125776", "Q1622859"], "P585": [{"time": "+1600-00-00T00:00:00Z", "precision": 7}]}}, {"id": "Q170119$51dedd77-4729-4d92-8163-c0144bbe6437", "value": "Q2144402"}, {"id": "Q170119$bd3d700d-4e99-1001-5912-5e2ae25231d5", "value": "Q106334491", "qualifiers": {"P585": [{"time": "+1800-00-00T00:00:00Z", "precision": 7}]}}, {"id": "Q170119$c6e0e940-42c5-a09b-1d43-6a27028e5ec6", "value": "Q3875186", "qualifiers": {"P585": [{"time": "+1800-00-00T00:00:00Z", "precision": 7}]}}, {"id": "Q170119$4ab9b91d-45e7-6275-e315-2784f1d74451", "value": "Q19841649", "qualifiers": {"P518": ["Q12518"], "P585": [{"time": "+1800-00-00T00:00:00Z", "precision": 7}]}}, {"id": "Q170119$ecd06459-476a-d2ad-05cd-1097bec0f628", "value": "Q19841649", "qualifiers": {"P518": ["Q12493"], "P580": [{"time": "+1845-00-00T00:00:00Z", "precision": 9}], "P582": [{"time": "+1853-00-00T00:00:00Z", "precision": 9}]}}, {"id": "Q170119$5ddf0c6f-4e5b-2304-095c-a20766274d53", "value": "Q19841649", "qualifiers": {"P518": ["Q641406"], "P580": [{"time": "+1844-00-00T00:00:00Z", "precision": 9}], "P582": [{"time": "+1846-00-00T00:00:00Z", "precision": 9}]}}]},
  // Francis Scott Key Bridge
  Q5482413: {"P31": [{"id": "Q5482413$50EAAFC1-1DBC-4736-8563-58DF3FDB7A92", "value": "Q158218"}, {"id": "Q5482413$09F6809F-7209-4C30-83E4-F685EA54F6BE", "value": "Q7814330"}], "P571": [{"id": "Q5482413$5AE53C9D-8924-4852-A133-D65AF50E9972", "value": {"time": "+1977-00-00T00:00:00Z", "precision": 9}}], "P576": [{"id": "Q5482413$d177370e-40be-cbcd-13b7-c814733dd938", "value": {"time": "+2024-03-26T00:00:00Z", "precision": 11}, "qualifiers": {"P1534": ["Q171558"]}}], "P793": [{"id": "Q5482413$ad751c6d-4e07-ed38-752a-3595faef4546", "value": "Q2235325", "qualifiers": {"P585": [{"time": "+2024-03-26T00:00:00Z", "precision": 11}], "P805": ["Q125145943"], "P1706": ["Q83641522"]}}, {"id": "Q5482413$bbe40b76-419a-d0e1-50d4-748279ada2b4", "value": "Q125145943", "qualifiers": {"P585": [{"time": "+2024-03-26T00:00:00Z", "precision": 11}]}}], "P1619": [{"id": "Q5482413$0dfb358e-47f3-3bcb-63a3-ba821c4651e4", "value": {"time": "+1977-03-23T00:00:00Z", "precision": 11}}], "P5817": [{"id": "Q5482413$acc8a705-4fef-7a22-75d4-d63e754e1d3b", "value": "Q55653430"}]},
  // Francis Scott Key Bridge collapse, a bridge failure (#2666)
  Q125145943: {"P31": [{"id": "Q125145943$5ac57ba5-4b7c-9815-c049-007d70ea2f24", "value": "Q2192508"}, {"id": "Q125145943$2a00d37b-44db-4852-2cf3-4f210010e332", "value": "Q11620651"}]},
  // Polcevera Viaduct
  Q3907993: {"P31": [{"id": "Q3907993$670B16A6-8EDF-4B10-8FBA-E83D29DD68E4", "value": "Q3397516"}, {"id": "Q3907993$BF861135-27E6-4A8F-BCD1-B8B37FE6DA62", "value": "Q158555"}, {"id": "Q3907993$43a0b370-4db6-0643-db38-5ed214079da0", "value": "Q43514341"}, {"id": "Q3907993$F3E33D0A-2AC1-4604-BB44-321B3A7C3A00", "value": "Q181348"}, {"id": "Q3907993$1a212567-466d-a7f8-8590-5a72f3863c0b", "value": "Q19860854"}], "P571": [{"id": "Q3907993$c72b0ab7-4103-85e2-8dd5-7a37e94755c3", "value": {"time": "+1963-00-00T00:00:00Z", "precision": 9}}], "P576": [{"id": "Q3907993$e8a652ff-4f7b-a3bc-02d5-0a7f5b33bed4", "value": {"time": "+2019-06-28T00:00:00Z", "precision": 11}}], "P793": [{"id": "Q3907993$45a4f55e-4420-6ce6-84a9-27c0b7b5975c", "value": "Q56085201", "qualifiers": {"P585": [{"time": "+2018-08-14T00:00:00Z", "precision": 11}]}}, {"id": "Q3907993$abfad9f5-4dff-eb9d-64ec-52da37b4cbc5", "value": "Q385378", "qualifiers": {"P176": ["Q2992325"], "P580": [{"time": "+1963-00-00T00:00:00Z", "precision": 9}], "P582": [{"time": "+1967-00-00T00:00:00Z", "precision": 9}]}}, {"id": "Q3907993$2bbebba3-4eef-e77b-78ba-cfa216ba8b31", "value": "Q331483", "qualifiers": {"P580": [{"time": "+2019-02-08T00:00:00Z", "precision": 11}], "P582": [{"time": "+2019-06-28T00:00:00Z", "precision": 11}]}}, {"id": "Q3907993$30287a25-40ff-8c1b-2af1-8bdbf25a0c0f", "value": "Q1650581", "qualifiers": {"P585": [{"time": "+2019-06-28T00:00:00Z", "precision": 11}]}}], "P1619": [{"id": "Q3907993$d78add65-4ce3-8b7c-4e99-4608cc7a2d96", "value": {"time": "+1967-09-04T00:00:00Z", "precision": 11}, "qualifiers": {"P967": ["Q1238"]}}]},
  // 2018 Genoa bridge collapse, a bridge failure
  Q56085201: {"P31": [{"id": "Q56085201$3e9825b8-4f06-c100-42a0-425001c93217", "value": "Q11620651"}]},
};

beforeEach(() => {
  claimsOf.clear();
  for (const [qid, claims] of Object.entries(STATEMENTS)) claimsOf.set(qid, claims);
});

const TODAY = { year: 2026, month: 11, day: 16 };

/** How a rule reads an end it settles: how the place ended, never asked. */
const gone = (ending: EndReading['ending']): EndReading => ({ ending, asked: false });

/**
 * Each item's periods as the run would write them on a new place, read with
 * no end rule (the dates alone) or with a kind's. An end the rule cannot settle is asked
 * (`buildingEnd`), never on the rules these read with.
 */
async function lifetimes(qids: string[], rule: EndRule | null = null) {
  const facts = await subsetStandingFacts(qids);
  return Object.fromEntries(qids.map((qid) => {
    const known = facts.get(qid);
    if (!known) return [qid, 'unread'];
    const view = lifetimeOf(known, rule ? rule({ ...known, destroyedClass: false, ruinClass: false, lostClass: false }) : null, TODAY);
    expect([qid, view.asked]).toEqual([qid, undefined]);
    return [qid, view.place];
  }));
}

const on = (y: number, rest: Record<string, unknown> = {}) =>
  expect.objectContaining({ year: y, month: null, day: null, span: null, circa: false, ...rest });
/** A period still open, and one that ended: at `end`, or at no date. */
const open = (from: unknown) => ({ from, ended: false, until: null, ending: null, what: null });
const until = (from: unknown, end: unknown, ending: string | null = null) => ({ from, ended: true, until: end, ending, what: null });

describe('a place\'s periods as its item states them (#2578, #1719)', () => {
  it('reads Göbekli Tepe as standing from about the 10th millennium BC, and in use until the 7th', async () => {
    expect((await lifetimes(['Q214944'])).Q214944).toEqual({
      stood: [open(on(-9999, { span: 'millennium', circa: true, property: 'P571', statement: 'Q214944$899b45c8-40f2-5adb-2e34-0709364b6161' }))],
      used: [until(null, on(-7000, { span: 'millennium', property: 'P576', statement: 'Q214944$50d835b9-4a90-f4cb-aade-f9eaac2895ac' }))],
    });
  });

  it('reads an inception stated coarser than a year from its earliest date, about that year (#2724)', async () => {
    const read = await lifetimes(['Q1035742', 'Q753721']);
    expect(read.Q1035742).toEqual({
      stood: [open(on(1081, { circa: true, property: 'P571', statement: 'Q1035742$26fed20d-4172-c14b-3373-37fe28d7af17' }))],
    });
    // A bound stated to the day is read to the year: the inception's own precision was coarser.
    expect(read.Q753721).toEqual({ stood: [open(on(1099, { circa: true, property: 'P571' }))] });
  });

  it('reads the Pergamon Museum as standing from 1910, and nothing of its closure, which Wikidata does not state', async () => {
    expect((await lifetimes(['Q157298'])).Q157298).toEqual({ stood: [open(on(1910, { property: 'P571' }))] });
  });

  it('reads the end of Nelson\'s Pillar and of the Arch of Reunification as the end of their standing, how they went with it', async () => {
    const read = await lifetimes(['Q2350741', 'Q94731'], workEnd);
    expect(read.Q2350741).toEqual({
      stood: [until(on(1808, { property: 'P571' }), on(1966, { month: 3, day: 8, property: 'P576' }), 'destroyed')],
    });
    expect(read.Q94731).toEqual({
      stood: [until(on(2001, { property: 'P571' }), on(2024, { month: 1, property: 'P576' }), 'destroyed')],
    });
  });

  it('reads the Cathedral of Christ the Saviour as standing from 1883 until 5 December 1931, and again from 2000', async () => {
    expect((await lifetimes(['Q194474'])).Q194474).toEqual({
      stood: [
        until(on(1883, { property: 'P1619' }), on(1931, { month: 12, day: 5, property: 'P576', statement: 'Q194474$cb21ee04-40c9-437a-d682-4cc31e439511' }), 'demolished'),
        open(on(2000, { month: 8, day: 19, property: 'P571' })),
      ],
    });
  });

  it('never reads Notre-Dame\'s reopening of 2024 as its beginning', async () => {
    expect((await lifetimes(['Q2981'])).Q2981).toEqual({ stood: [open(on(1163, { property: 'P571' }))] });
  });

  it('keeps the end of a role or a use apart from the place: the Registan stands', async () => {
    expect((await lifetimes(['Q1373583'])).Q1373583).toEqual({
      stood: [open(on(1417, { property: 'P571' }))],
      used: [until(null, on(1420, { property: 'P576' }))],
    });
  });

  it('drops an end before the beginning, which ends an earlier building: Bath Abbey\'s monastery, dissolved in 1539', async () => {
    expect((await lifetimes(['Q334399'])).Q334399).toEqual({ stood: [open(on(1572, { property: 'P571' }))] });
  });

  it('reads the Kakhovka Dam\'s end as an end of use read without a rule, and as its end under a structure\'s rule', async () => {
    expect((await lifetimes(['Q119210467'])).Q119210467).toEqual({
      stood: [open(on(1950, { property: 'P571' }))],
      used: [until(null, on(2023, { month: 6, day: 6, property: 'P576' }))],
    });
    // A structure's rule (Bridges & engineering marvels) reads its end statement as the dam's end: gone on 6 June 2023.
    expect((await lifetimes(['Q119210467'], structureEnd)).Q119210467).toEqual({
      stood: [until(on(1950, { property: 'P571' }), on(2023, { month: 6, day: 6, property: 'P576' }))],
    });
  });

  it('reads no start or end time on an item that states an inception: the Dohány Street Synagogue\'s are its building', async () => {
    expect((await lifetimes(['Q754397'])).Q754397).toEqual({ stood: [open(on(1854, { property: 'P571' }))] });
  });

  it('reads a start and an end time where the item states nothing else, and no standing period of a place with no beginning', async () => {
    expect((await lifetimes(['Q9719004'])).Q9719004).toEqual({
      used: [until(null, on(-1700, { span: 'century', circa: true, property: 'P582' }))],
    });
  });

  it('reads neither a gap nor an end of use where a start shares the last end\'s period, since the item does not say which came first', async () => {
    const read = await lifetimes(['Q9719005', 'Q9719006', 'Q9719008']);
    // Set up in 1998, taken down and set up again in 2010, and standing: the end and the second inception are one year.
    expect(read.Q9719005).toEqual({ stood: [open(on(1998, { property: 'P571' }))] });
    // An end known to the year and an opening that year known to the day.
    expect(read.Q9719006).toEqual({ stood: [open(on(1854, { property: 'P571' }))] });
    // An end in the 1950s and an opening in 1955.
    expect(read.Q9719008).toEqual({ stood: [open(on(1800, { property: 'P571' }))] });
  });

  it('still reads a gap whose order the item does state, beside a last end whose order it does not', async () => {
    const read = await lifetimes(['Q9719011', 'Q9719012']);
    expect(read.Q9719011).toEqual({
      stood: [until(on(1800, { property: 'P571' }), on(1900, { property: 'P576' })), open(on(1950, { property: 'P571' }))],
    });
    // The start of 2000 leaves its order with the end of 2000 unsaid; the start of 2005 does not.
    expect(read.Q9719012).toEqual({
      stood: [until(on(1800, { property: 'P571' }), on(2000, { property: 'P576' })), open(on(2005, { property: 'P571' }))],
    });
  });

  it('reads a gap before an end, and a start wholly after the last end as a rebuild: an end outlived is no end of the place', async () => {
    // Read with a rule that calls the place destroyed, the start of 2000 still follows the end of
    // 1990, as the Cathedral of Christ the Saviour's of 2000 follows its demolition of 1931: the
    // place stands again, and the rule's word holds no end.
    const facts = await subsetStandingFacts(['Q9719013', 'Q9719014']);
    const read = (qid: string) => lifetimeOf(facts.get(qid) as NonNullable<ReturnType<typeof facts.get>>, gone('destroyed'), TODAY).place;
    expect(read('Q9719013')).toEqual({
      stood: [until(on(1900), on(1950)), until(on(1960), on(1990, { property: 'P576' })), open(on(2000))],
    });
    expect(read('Q9719014')).toEqual({ stood: [until(on(1900), on(1990)), open(on(2000))] });
  });

  it('reads an end still ahead as no end yet, later this year or next: the place stands from its beginning', async () => {
    const facts = await subsetStandingFacts(['Q9719015', 'Q9719016']);
    for (const qid of ['Q9719015', 'Q9719016']) {
      const known = facts.get(qid) as NonNullable<ReturnType<typeof facts.get>>;
      // An announced demolition, on a place the gone rules do not read as gone: no end, and no end of use.
      expect([qid, lifetimeOf(known, null, TODAY).place]).toEqual([qid, { stood: [open(on(1900))] }]);
      // And on one whose state they read as gone already: its only end lies ahead, so it stands until then.
      expect([qid, lifetimeOf(known, gone('destroyed'), TODAY).place]).toEqual([qid, { stood: [open(on(1900))] }]);
    }
    // Read on the day itself, the end has come.
    const known = facts.get('Q9719015') as NonNullable<ReturnType<typeof facts.get>>;
    expect(lifetimeOf(known, gone('destroyed'), { year: 2026, month: 12, day: 25 }).place).toEqual({
      stood: [until(on(1900), on(2026, { month: 12, day: 25 }), 'destroyed')],
    });
    expect(lifetimeOf(known, null, { year: 2026, month: 12, day: 25 }).place).toEqual({
      stood: [open(on(1900))], used: [until(null, on(2026, { month: 12, day: 25 }))],
    });
  });

  it('still reads a place as gone by an end that has come, beside one dated ahead only where none is', async () => {
    // Nelson's Pillar's end of 1966 has come: gone, whatever day it is read on.
    const facts = await subsetStandingFacts(['Q2350741']);
    const known = facts.get('Q2350741') as NonNullable<ReturnType<typeof facts.get>>;
    expect(lifetimeOf(known, gone('destroyed'), TODAY).place.stood).toEqual([
      until(on(1808), on(1966, { month: 3, day: 8 }), 'destroyed'),
    ]);
    // A second end dated to 2027 beside it changes nothing: the end of 1966 has come.
    const later = { ...known.dated.find((d) => d.property === 'P576') as (typeof known.dated)[number] };
    later.time = { ...later.time, year: 2027, month: 0, day: 0, precision: 9 };
    expect(lifetimeOf({ ...known, dated: [...known.dated, later] }, gone('destroyed'), TODAY).place.stood).toEqual([
      until(on(1808), on(1966, { month: 3, day: 8 }), 'destroyed'),
    ]);
    // Gone with no dated end at all stays gone, when is not known.
    expect(lifetimeOf({ ...known, dated: known.dated.filter((d) => d.property === 'P571') }, gone('destroyed'), TODAY).place.stood)
      .toEqual([until(on(1808), null, 'destroyed')]);
  });

  it('keeps an end in the same period as the beginning: a work set up in 2019 and removed on 14 June 2019', async () => {
    expect((await lifetimes(['Q9719007'], workEnd)).Q9719007).toEqual({
      stood: [until(on(2019, { property: 'P571' }), on(2019, { month: 6, day: 14, property: 'P576' }), 'removed')],
    });
  });

  it('keeps an end within the century the beginning is known to', async () => {
    expect((await lifetimes(['Q9719009'])).Q9719009).toEqual({
      stood: [open(on(1600, { span: 'century', property: 'P571' }))],
      used: [until(null, on(1550, { property: 'P576' }))],
    });
  });

  it('reads no start or end time on an item that states an inception, even one whose date cannot be read', async () => {
    expect((await lifetimes(['Q9719010'])).Q9719010).toEqual({});
  });

  it('turns a Julian day into the Gregorian day it is, and skips a day the Julian calendar lacks', async () => {
    const read = await lifetimes(['Q9719001', 'Q9719002']);
    expect(read.Q9719001).toEqual({ stood: [open(on(1500, { month: 3, day: 10, property: 'P571' }))] });
    expect(read.Q9719002).toEqual({ stood: [open(on(1501, { property: 'P571' }))] });
  });

  it('reads a recent date stated to ten thousand years as its year', async () => {
    expect((await lifetimes(['Q9719003'])).Q9719003).toEqual({ stood: [open(on(1920, { property: 'P571' }))] });
  });
});

describe('a museum venue\'s periods, the building\'s and the museum\'s apart (#2649)', () => {
  /** Art museum, and destroyed building or structure: what the class trees say of these items. */
  const MUSEUM_CLASS = 'Q207694';
  const DESTROYED_ROOT = 'Q19860854';

  /** A venue's view as an Art Museums run reads it: the building by `venueEnd`, and the museum's closing where the item is the museum. */
  async function venue(qid: string) {
    const facts = await subsetStandingFacts([qid]);
    const known = facts.get(qid) as NonNullable<ReturnType<typeof facts.get>>;
    const house = known.classes.includes(MUSEUM_CLASS);
    const end = venueEnd({ ...known, destroyedClass: known.classes.includes(DESTROYED_ROOT), ruinClass: false, lostClass: false, house });
    return lifetimeOf(known, end, TODAY, house ? 'house' : 'venue');
  }

  it('closes the Rodin Gallery as a museum on 31 August 2016, and leaves its building standing', async () => {
    const view = await venue('Q7356779');
    expect(view.asked).toBeUndefined();
    expect(view.place.stood).toEqual([open(on(1999, { property: 'P571' }))]);
    expect(view.membership).toEqual([until(on(1999, { property: 'P571' }), on(2016, { month: 8, day: 31, property: 'P576' }), 'closed')]);
  });

  it('takes no closing of a museum from Bamberg Cathedral\'s 1081, the fire of the church before it', async () => {
    // Its item is a cathedral, not a museum, and its designation holds: the building stands from 1004.
    const view = await venue('Q5924');
    expect(view.asked).toBeUndefined();
    expect(view.place.stood).toEqual([open(on(1004, { property: 'P571' }))]);
    expect(view.membership).toEqual([]);
  });

  it('reads the World Trade Center and the Berlin Palace gone, destroyed buildings, with no museum closing', async () => {
    // The World Trade Center's item states its end of existence on 11 September 2001 and its demolition
    // from then to 31 May 2002, the clean-up that followed: a stated end is the place's end, and the
    // demolition, dated by its end, is not that day's, so the rule's word stands (#2666).
    const wtc = await venue('Q11235');
    expect(wtc.place.stood).toEqual([until(on(1966, { month: 8, day: 25, property: 'P571' }), on(2001, { month: 9, day: 11, property: 'P576', statement: 'Q11235$d167935a-4740-15cc-2ed6-45eb05de48e0' }), 'destroyed')]);
    expect(wtc.membership).toEqual([]);
    const palace = await venue('Q170119');
    expect(palace.place.stood).toEqual([until(on(1451, { property: 'P571' }), on(1950, { property: 'P576' }), 'destroyed')]);
    expect(palace.membership).toEqual([]);
  });
});

describe('every gap of a place\'s standing (#2578)', () => {
  const destroyed = (from: unknown, end: unknown) => until(from, end, 'destroyed');
  /** An end its item states as a demolition or an implosion (`EVENT_ENDINGS`, #2666). */
  const demolished = (from: unknown, end: unknown) => until(from, end, 'demolished');
  const event = { property: 'P793' };

  it('reads Ponte Santa Trinita\'s three standing periods from its two ends and its two openings', async () => {
    expect((await lifetimes(['Q545578'])).Q545578).toEqual({
      stood: [
        until(on(1252, { property: 'P571' }), on(1557, { property: 'P576', statement: 'Q545578$05b3fba1-4b15-01f7-167d-b9fa1064207e' })),
        until(on(1569, { property: 'P1619' }), on(1944, { property: 'P576', statement: 'Q545578$8c07d366-453c-6414-1ee7-615bdc26fe79' })),
        open(on(1958, { month: 3, day: 16, property: 'P1619' })),
      ],
    });
  });

  it('reads the Old Bridge in Mostar as destroyed on 9 November 1993 and standing again from the day its rebuilding ended', async () => {
    expect((await lifetimes(['Q188528'])).Q188528).toEqual({
      stood: [
        destroyed(on(1566, { property: 'P571' }), on(1993, { month: 11, day: 9, ...event, statement: 'Q188528$9c39edd7-4700-2bdd-b181-5c66539235c5' })),
        open(on(2004, { month: 7, day: 23, ...event, statement: 'Q188528$eabd5cdc-4fa2-abcf-a537-254cbf2bcb8a' })),
      ],
    });
  });

  it('reads the Kintai Bridge\'s gap of 1950 to 1953, and none from its rebuilding of 1674, which no destruction precedes', async () => {
    expect((await lifetimes(['Q1196460'])).Q1196460).toEqual({
      stood: [demolished(on(1673, { property: 'P571' }), on(1950, { month: 9, day: 14, ...event })), open(on(1953, event))],
    });
  });

  it('pairs an event with a statement either way round: Ponte Pietra\'s implosion and opening, the Frauenkirche\'s end and reconstruction', async () => {
    const read = await lifetimes(['Q540546', 'Q157229']);
    expect(read.Q540546).toEqual({
      stood: [demolished(on(-100, { circa: true, property: 'P571' }), on(1945, { month: 4, day: 24, ...event })), open(on(1959, { property: 'P1619' }))],
    });
    // Its end of 1945 was read as the end of a use while nothing said it was rebuilt.
    expect(read.Q157229).toEqual({
      stood: [until(on(1726, { property: 'P571' }), on(1945, { month: 2, day: 15, property: 'P576' })), open(on(2005, { month: 10, day: 30, ...event }))],
    });
  });

  it('reads a reopening after a destruction as standing again: the Vizcaya Bridge, 1937 to 1941', async () => {
    expect((await lifetimes(['Q331996'])).Q331996).toEqual({
      stood: [destroyed(on(1893, { property: 'P1619' }), on(1937, { month: 6, day: 17, ...event })), open(on(1941, { month: 6, day: 19, ...event }))],
    });
  });

  it('reads as many gaps as the events state: the Cedar Covered Bridge, burnt in 2002 and in 2017', async () => {
    expect((await lifetimes(['Q5018318'])).Q5018318).toEqual({
      stood: [
        destroyed(on(1883, { property: 'P571' }), on(2002, { month: 9, day: 3, ...event })),
        destroyed(on(2004, event), on(2017, { month: 4, day: 15, ...event })),
        open(on(2019, event)),
      ],
    });
  });

  it('dates a rebuilding by the day it ended where it states one: the Malinowski Bridge, rebuilt in 1947 and done on 26 August 1951', async () => {
    expect((await lifetimes(['Q11785886'])).Q11785886).toEqual({
      stood: [
        demolished(on(1879, { property: 'P571' }), on(1939, { month: 9, day: 2, ...event })),
        demolished(on(1940, event), on(1945, event)),
        // The opening of that day, a statement, is read before the event that ended then; 1947 is neither.
        open(on(1951, { month: 8, day: 26, property: 'P1619' })),
      ],
    });
  });

  it('reads no beginning from a rebuilding: the Mosque of Amr ibn al-As, rebuilt in 827, states no inception', async () => {
    expect((await lifetimes(['Q683511'])).Q683511).toEqual({});
  });

  it('keeps the Cathedral of Christ the Saviour\'s end as its end statement\'s beside the implosion event of that day', async () => {
    const { stood } = (await lifetimes(['Q194474'])).Q194474 as { stood: unknown[] };
    expect(stood).toEqual([
      until(on(1883, { property: 'P1619' }), on(1931, { month: 12, day: 5, property: 'P576', statement: 'Q194474$cb21ee04-40c9-437a-d682-4cc31e439511' }), 'demolished'),
      open(on(2000, { month: 8, day: 19, property: 'P571' })),
    ]);
  });

  it('reads an event item of two classes by the same one whatever order they come in, on both doors (#2666)', () => {
    // A destruction (Q17781833) before a bridge failure (Q11620651): an item typed as both ends destroyed.
    expect(eventWordOf('Q9719033', ['Q11620651', 'Q17781833'])).toBe('Q17781833');
    expect(eventWordOf('Q9719033', ['Q17781833', 'Q11620651'])).toBe('Q17781833');
    expect(eventWordOf('Q9719033', ['Q5'])).toBeNull();
  });

  it('dates a destruction that states only its end time by it, as before a failure or a demolition is (#2666)', async () => {
    expect((await lifetimes(['Q9719031'])).Q9719031).toEqual({
      stood: [destroyed(on(1800, { property: 'P571' }), on(1944, event)), open(on(1950, event))],
    });
  });

  it('reads a stated end a rebuilding outlived as a gap, and the later destruction as the end (#2666)', async () => {
    expect((await lifetimes(['Q9719032'], structureEnd)).Q9719032).toEqual({
      stood: [
        until(on(1800, { property: 'P571' }), on(1900, { property: 'P576', statement: 'Q9719032$aa64' })),
        destroyed(on(1950, event), on(1993, event)),
      ],
    });
  });

  it('opens no gap for work on a building that never fell: Berlin Cathedral\'s bombardment, Kinkaku-ji\'s fire, Pembroke Castle\'s slighting', async () => {
    const read = await lifetimes(['Q154563', 'Q270983', 'Q1422235']);
    expect(read.Q154563).toEqual({ stood: [open(on(1894, { property: 'P571' }))] });
    // The Golden Pavilion did burn down in 1950; its item says only that there was a fire.
    expect(read.Q270983).toEqual({ stood: [open(on(1397, { property: 'P571' }))] });
    // A reconstruction that states only when it started gives no day the castle stood again.
    expect(read.Q1422235).toEqual({ stood: [open(on(1093, { property: 'P571' }))] });
  });

  it('reads nothing of the place from an event that names a part: Hirano Shrine\'s worship hall, Stuttgart\'s collegiate church', async () => {
    const read = await lifetimes(['Q738971', 'Q321819']);
    expect(read.Q738971).toEqual({ stood: [open(on(782, { property: 'P571' }))] });
    // Its reconstruction of the 1950s may be either side of 1944, and the one that ended in 2003 was the roof's.
    expect(read.Q321819).toEqual({ stood: [open(on(1321, { property: 'P571' }))] });
  });

  it('reads no boundary from an event with no date, and no gap from two events of one year: Bebelplatz', async () => {
    expect((await lifetimes(['Q699504'])).Q699504).toEqual({ stood: [open(on(1740, { property: 'P571' }))] });
  });

  it('reads no end of the place and no end of a use from a destruction nothing follows: the Buddhas of Bamiyan, Byōdō-in', async () => {
    const read = await lifetimes(['Q484458', 'Q61094']);
    expect(read.Q484458).toEqual({});
    expect(read.Q61094).toEqual({ stood: [open(on(1052, { property: 'P571' }))] });
  });

  it('reports the gap an item states however long it is, for the gate to ask about: the Odeon of Herodes Atticus, 267 to 1953', async () => {
    expect((await lifetimes(['Q1328165'])).Q1328165).toEqual({
      stood: [destroyed(on(161, { property: 'P571' }), on(267, event)), open(on(1953, event))],
    });
  });

  it('begins a period at no date where the beginning is stated later than its end: the Church of St. Jaume, of the century of 1900, destroyed in 1870', async () => {
    const read = (await lifetimes(['Q5117238'])).Q5117238 as { stood: { from: unknown }[] };
    expect(read).toEqual({
      stood: [destroyed(null, on(1870, { month: 2, day: 18, ...event })), open(on(1893, { month: 7, day: 25, ...event }))],
    });
    // The same for a place read as gone, whose one period would run from the 1600s until 1550.
    const facts = await subsetStandingFacts(['Q9719009']);
    expect(lifetimeOf(facts.get('Q9719009') as NonNullable<ReturnType<typeof facts.get>>, gone('removed'), TODAY).place).toEqual({
      stood: [until(null, on(1550, { property: 'P576' }), 'removed')],
    });
  });

  it('reads no gap that would end a period before it began, and keeps the rest of the list', async () => {
    // The end of the 1950s may be before or after the opening of 1952: the place stands from 1952.
    expect((await lifetimes(['Q9719021'])).Q9719021).toEqual({
      stood: [until(on(1800), on(1900, { property: 'P576' })), open(on(1952, { property: 'P1619' }))],
    });
    // Read as gone, the opening of 1970 still follows the end of the 1950s: the end is outlived, as read without a rule.
    const facts = await subsetStandingFacts(['Q9719021']);
    expect(lifetimeOf(facts.get('Q9719021') as NonNullable<ReturnType<typeof facts.get>>, gone('destroyed'), TODAY).place).toEqual({
      stood: [until(on(1800), on(1900, { property: 'P576' })), open(on(1952, { property: 'P1619' }))],
    });
  });

  it('pairs nothing out of order and never throws: a rebuilding before the destruction, and one still ahead', async () => {
    expect((await lifetimes(['Q9719017'])).Q9719017).toEqual({ stood: [open(on(1800, { property: 'P571' }))] });
  });

  it('ends a gone place at the latest end its item states, a destruction among them, and stands it again from a rebuilding after it', async () => {
    const facts = await subsetStandingFacts(['Q9719018']);
    expect(lifetimeOf(facts.get('Q9719018') as NonNullable<ReturnType<typeof facts.get>>, gone('destroyed'), TODAY).place).toEqual({
      stood: [destroyed(on(1900), on(1945, { month: 3, day: 2, ...event })), open(on(1960, { property: 'P793' }))],
    });
  });

  it('keeps a place gone by a destruction that has come, whatever end its item dates ahead', async () => {
    const facts = await subsetStandingFacts(['Q9719020', 'Q9719016']);
    const read = (qid: string) => lifetimeOf(facts.get(qid) as NonNullable<ReturnType<typeof facts.get>>, gone('destroyed'), TODAY).place;
    expect(read('Q9719020')).toEqual({ stood: [destroyed(on(1800), on(1945, event))] });
    // With no end that has come, of either kind, the end still ahead keeps the place standing.
    expect(read('Q9719016')).toEqual({ stood: [open(on(1900))] });
  });

  it('keeps two dates of one event that differ only in how precisely they are stated, as the live reader does', async () => {
    const facts = await subsetStandingFacts(['Q9719019']);
    expect(facts.get('Q9719019')?.datedEvents.map((e) => [e.qualifier, e.time.precision])).toEqual([['P585', 9], ['P585', 11]]);
  });

  it('reads the dates of an event once each, and the one qualifier that tells its day', async () => {
    const facts = await subsetStandingFacts(['Q188528', 'Q738971', 'Q699504']);
    expect(facts.get('Q188528')?.datedEvents).toEqual([
      expect.objectContaining({ event: 'Q17781833', qualifier: 'P585', time: { year: 1993, month: 11, day: 9, precision: 11 } }),
      expect.objectContaining({ event: 'Q1370468', qualifier: 'P582', time: { year: 2004, month: 7, day: 23, precision: 11 } }),
      // Its start is read too, which a rebuilding is never dated by (`REBUILT_DATES`).
      expect.objectContaining({ event: 'Q1370468', qualifier: 'P580', time: { year: 2001, month: 6, day: 7, precision: 11 } }),
    ]);
    expect(facts.get('Q738971')?.datedEvents).toEqual([]);
    expect(facts.get('Q699504')?.datedEvents).toHaveLength(2);
  });
});

describe('a dated end keeps its year, and an end before the beginning ends nothing (#2683)', () => {
  it('dates the St. Francis Dam\'s end by its disaster, an event that is a dam failure: 12 March 1928', async () => {
    expect((await lifetimes(['Q381648'], structureEnd)).Q381648).toEqual({
      stood: [until(null, on(1928, { month: 3, day: 12, property: 'P793', statement: 'Q381648$1796dc6b-452b-c376-de8e-e90f799754bf' }), 'collapsed')],
    });
  });

  it('names how a place ended by the event dated on its stated end: the Francis Scott Key Bridge collapsed, the Polcevera Viaduct demolished (#2666)', async () => {
    const read = await lifetimes(['Q5482413', 'Q3907993'], structureEnd);
    // Its end of existence of 26 March 2024 is the day of its collapse, an event whose class is a bridge failure.
    expect(read.Q5482413.stood?.at(-1)).toMatchObject({ ended: true, until: { year: 2024, month: 3, day: 26, property: 'P576' }, ending: 'collapsed' });
    // It collapsed on 14 August 2018, and what was left was demolished from 8 February to 28 June 2019,
    // its end of existence: a demolition is dated by its end, and so is that end's word.
    expect(read.Q3907993.stood?.at(-1)).toMatchObject({ ended: true, until: { year: 2019, month: 6, day: 28, property: 'P576' }, ending: 'demolished' });
  });

  it('dates an end of existence whose value is unknown by its point in time: Donetsk International Airport, 2014', async () => {
    // Its class is destroyed building or structure, which the helper does not look up.
    const destroyed: EndRule = (facts) => siteEnd({ ...facts, destroyedClass: true });
    expect((await lifetimes(['Q1431229'], destroyed)).Q1431229).toEqual({
      stood: [until(on(1933, { property: 'P1619' }), on(2014, { property: 'P576', statement: 'Q1431229$6ff8e0c1-4f1b-cd64-9e2b-248930a7bb79' }), 'destroyed')],
    });
  });

  it('gives a kind\'s rule no end dated before the beginning: Chioggia Cathedral, burned in 1623 and built again from 1633, stands', async () => {
    const known = (await subsetStandingFacts(['Q1111481'])).get('Q1111481') as StandingFacts;
    const read = (facts: StandingFacts) => buildingEnd({ ...facts, destroyedClass: false, ruinClass: false, lostClass: false });
    // Read whole, the 1623 end of the church before it would be asked, with no year to ask about.
    expect(read(known)).toEqual({ ending: null, asked: true });
    const since = endsSinceItBegan(known, TODAY);
    expect(since).toMatchObject({ ended: false, endedAt: null, endedYear: null });
    expect(read(since)).toBeNull();
    expect(lifetimeOf(known, read(since), TODAY)).toEqual({ place: { stood: [open(on(1633, { property: 'P571' }))] } });
  });

  it('keeps an end of existence with no date, which nothing places before the beginning', async () => {
    const known = (await subsetStandingFacts(['Q1111481'])).get('Q1111481') as StandingFacts;
    const undated = { ...known, dated: known.dated.filter((statement) => statement.property !== 'P576') };
    expect(endsSinceItBegan(undated, TODAY)).toBe(undated);
  });
});

describe('the lifetimes a run reads on the live service (#1719)', () => {
  it('reads an item that states no date as an empty view, and leaves one the service does not answer unread', async () => {
    const e = (qid: string) => ({ type: 'uri', value: `http://www.wikidata.org/entity/${qid}` });
    // Q9719201 exists and states no date any more; Q9719202 is a redirect, which the service answers with no row.
    const sparql = vi.fn(async () => [{ e: e('Q9719201'), known: { type: 'literal', value: '3' } }]);
    const read = await readLifetimes(sparql, [{ key: 'kept', qid: 'Q9719201' }, { key: 'gone', qid: 'Q9719202' }]);
    expect(read.get('kept')).toEqual({ place: {} });
    expect(read.has('gone')).toBe(false);
  });

  it('closes a museum\'s membership only where its item is the museum, and reads every venue\'s building by the kind\'s rule (#2649)', async () => {
    const e = (qid: string) => ({ type: 'uri', value: `http://www.wikidata.org/entity/${qid}` });
    const lit = (value: string) => ({ type: 'literal', value });
    const node = (id: string) => ({ type: 'uri', value: `http://www.wikidata.org/entity/statement/${id}` });
    const dated = (qid: string, property: string, at: string, precision: string) =>
      ({ e: e(qid), datedProperty: lit(property), datedStatement: node(`${qid}-${property}`), dated: lit(at), datedPrecision: lit(precision) });
    // The museum tree holds art museum, the historic house museum's tree itself; the destroyed tree holds itself.
    const trees: Record<string, string[]> = {
      Q33506: ['Q33506', 'Q207694'], Q2087181: ['Q2087181'], Q19860854: ['Q19860854'], Q4140840: ['Q4140840'],
    };
    const sparql = vi.fn(async (query: string, options?: { kind?: string }) => {
      if (options?.kind === 'classes') {
        const root = /wd:(Q\d+)/.exec(query)?.[1] as string;
        return (trees[root] ?? []).map((qid) => ({ c: e(qid) }));
      }
      return [
        // The Rodin Gallery, an art museum, 1999 to 31 August 2016.
        { e: e('Q7356779'), known: lit('9') }, { e: e('Q7356779'), class: e('Q207694') },
        dated('Q7356779', 'P571', '1999-01-01T00:00:00Z', '9'), dated('Q7356779', 'P576', '2016-08-31T00:00:00Z', '11'),
        // A palace typed a destroyed building, 1451 to 1950, which a museum once named as a venue.
        { e: e('Q170119'), known: lit('9') }, { e: e('Q170119'), class: e('Q15848826') }, { e: e('Q170119'), class: e('Q19860854') },
        dated('Q170119', 'P571', '1451-01-01T00:00:00Z', '9'), dated('Q170119', 'P576', '1950-01-01T00:00:00Z', '9'),
        // A constructed historic house museum, a class the tree under museum does not reach, 1900 to 2010.
        { e: e('Q100000002'), known: lit('3') }, { e: e('Q100000002'), class: e('Q2087181') },
        dated('Q100000002', 'P571', '1900-01-01T00:00:00Z', '9'), dated('Q100000002', 'P576', '2010-01-01T00:00:00Z', '9'),
      ];
    });
    const read = await readLifetimes(sparql, [
      { key: 'gallery', qid: 'Q7356779' }, { key: 'palace', qid: 'Q170119' }, { key: 'houseMuseum', qid: 'Q100000002' },
    ], { end: venueEnd, membership: { houses: ['Q33506', 'Q2087181'] } });
    const gallery = read.get('gallery');
    expect(gallery?.place.stood).toEqual([open(on(1999, { property: 'P571' }))]);
    expect(gallery?.membership).toEqual([until(on(1999, { property: 'P571' }), on(2016, { month: 8, day: 31, property: 'P576' }), 'closed')]);
    const palace = read.get('palace');
    expect(palace?.place.stood).toEqual([until(on(1451, { property: 'P571' }), on(1950, { property: 'P576' }), 'destroyed')]);
    expect(palace?.membership).toEqual([]);
    // The house museum is the house it is of, by a root beside museum: its end is the museum's closing.
    expect(read.get('houseMuseum')?.membership)
      .toEqual([until(on(1900, { property: 'P571' }), on(2010, { property: 'P576' }), 'closed')]);
  });

  it('dates a ruin by its class statement\'s own start, as the subset reads it, and reads the map\'s tag where given (#3135)', async () => {
    const e = (qid: string) => ({ type: 'uri', value: `http://www.wikidata.org/entity/${qid}` });
    const lit = (value: string) => ({ type: 'literal', value });
    const node = (id: string) => ({ type: 'uri', value: `http://www.wikidata.org/entity/statement/${id}` });
    const sparql = vi.fn(async (query: string, options?: { kind?: string }) => {
      if (options?.kind === 'classes') return /wd:Q109607/.test(query) ? [{ c: e('Q109607') }] : [];
      // The ruined Cathedral Church of St Michael, Coventry: ruins since 14 November 1940, its class statement's start.
      return [
        { e: e('Q47250692'), known: lit('10') }, { e: e('Q47250692'), class: e('Q109607') },
        { e: e('Q47250692'), classStatement: node('Q47250692-8f1258da-48aa-bae7-a145-821b47be48e7'), timedClass: e('Q109607'),
          classQualifier: lit('P580'), classAt: lit('1940-11-14T00:00:00Z'), classAtPrecision: lit('11') },
        // St. Nicholas Church, Hamburg: no ruin class, only the map's tag.
        { e: e('Q425622'), known: lit('20') }, { e: e('Q425622'), class: e('Q16970') },
      ];
    });
    const items = [{ key: 'coventry', qid: 'Q47250692' }, { key: 'nicholas', qid: 'Q425622' }];
    const tagged = vi.fn(async () => new Set(['Q425622']));
    const read = await readLifetimes(sparql, items, { end: buildingEnd }, tagged);
    expect(read.get('coventry')?.place.ruined).toEqual([open(on(1940, {
      month: 11, day: 14, property: 'P31', statement: 'Q47250692$8f1258da-48aa-bae7-a145-821b47be48e7',
    }))]);
    expect(read.get('nicholas')?.place.ruined).toEqual([open(null)]);
    expect(tagged).toHaveBeenCalledWith(['Q47250692', 'Q425622']);
    // A kind with no end rule reads no remains, and asks the map nothing.
    tagged.mockClear();
    expect((await readLifetimes(sparql, items, {}, tagged)).get('nicholas')?.place).not.toHaveProperty('ruined');
    expect(tagged).not.toHaveBeenCalled();
  });

  it('reads a ruin as standing, a failure event by its class and an unknown end by its point in time (#2683)', async () => {
    const e = (qid: string) => ({ type: 'uri', value: `http://www.wikidata.org/entity/${qid}` });
    const lit = (value: string) => ({ type: 'literal', value });
    const node = (id: string) => ({ type: 'uri', value: `http://www.wikidata.org/entity/statement/${id}` });
    // A church ruin and monastery ruins are religious building ruins, under both ruins and destroyed building or structure.
    const trees: Record<string, string[]> = {
      Q19860854: ['Q19860854', 'Q96352513', 'Q17485079', 'Q1701174', 'Q96382832'], Q109607: ['Q109607', 'Q96352513', 'Q17485079', 'Q1701174'],
    };
    const sparql = vi.fn(async (query: string, options?: { kind?: string }) => {
      if (options?.kind === 'classes') return (trees[/wd:(Q\d+)/.exec(query)?.[1] as string] ?? []).map((qid) => ({ c: e(qid) }));
      const disaster = { e: e('Q381648'), datedEvent: e('Q37775802'), eventStatement: node('Q381648-1796dc6b-452b-c376-de8e-e90f799754bf'),
        eventQualifier: lit('P585'), eventAt: lit('1928-03-12T00:00:00Z'), eventAtPrecision: lit('11') };
      // Constructed: a demolished bridge whose collapse item is typed both a bridge failure and a destruction, in either row order.
      const typedTwice = (qid: string) => ({ e: e(qid), datedEvent: e('Q100000009'), eventStatement: node(`${qid}-1`),
        eventQualifier: lit('P585'), eventAt: lit('1990-05-01T00:00:00Z'), eventAtPrecision: lit('11') });
      return [
        { e: e('Q100000002'), known: lit('1') }, { e: e('Q100000002'), use: e('Q56556915') }, { e: e('Q100000002'), event: e('Q100000009') },
        { ...typedTwice('Q100000002'), eventClass: e('Q11620651') }, { ...typedTwice('Q100000002'), eventClass: e('Q17781833') },
        { e: e('Q100000003'), known: lit('1') }, { e: e('Q100000003'), use: e('Q56556915') }, { e: e('Q100000003'), event: e('Q100000009') },
        { ...typedTwice('Q100000003'), eventClass: e('Q17781833') }, { ...typedTwice('Q100000003'), eventClass: e('Q11620651') },
        // The Church of Hvalsey, a church ruin; Al-Mujahidi Mosque, a destroyed mosque.
        { e: e('Q1703519'), known: lit('20') }, { e: e('Q1703519'), class: e('Q17485079') },
        { e: e('Q12204228'), known: lit('5') }, { e: e('Q12204228'), class: e('Q96382832') },
        // St Augustine's Abbey, read without its designation: a church building, monastery ruins and the bare
        // destroyed building or structure, which says no more than the ruin class does.
        { e: e('Q334303'), known: lit('40') }, { e: e('Q334303'), class: e('Q16970') },
        { e: e('Q334303'), class: e('Q1701174') }, { e: e('Q334303'), class: e('Q19860854') },
        // A constructed item: a church ruin also typed a destroyed mosque, a class under the root that is no ruin's.
        { e: e('Q100000001'), known: lit('1') }, { e: e('Q100000001'), class: e('Q17485079') }, { e: e('Q100000001'), class: e('Q96382832') },
        // Chioggia Cathedral: burned on 26 December 1623, built again from 1633.
        { e: e('Q1111481'), known: lit('20') }, { e: e('Q1111481'), end: lit('1623-12-26T00:00:00Z'), endPrecision: lit('11') },
        { e: e('Q1111481'), datedProperty: lit('P571'), datedStatement: node('Q1111481-F5A40717'), dated: lit('1633-01-01T00:00:00Z'), datedPrecision: lit('9') },
        { e: e('Q1111481'), datedProperty: lit('P576'), datedStatement: node('Q1111481-982EFE4A'), dated: lit('1623-12-26T00:00:00Z'), datedPrecision: lit('11') },
        // The St. Francis Dam: demolished, its disaster a dam failure and an occurrence, one row per class.
        { e: e('Q381648'), known: lit('9') }, { e: e('Q381648'), use: e('Q56556915') }, { e: e('Q381648'), event: e('Q37775802') },
        { ...disaster, eventClass: e('Q1190554') }, { ...disaster, eventClass: e('Q1033074') },
        // Donetsk International Airport: a destroyed building ended in 2014, an unknown value.
        { e: e('Q1431229'), known: lit('30') }, { e: e('Q1431229'), class: e('Q19860854') },
        { e: e('Q1431229'), datedProperty: lit('P1619'), datedStatement: node('Q1431229-3F704C2E'), dated: lit('1933-01-01T00:00:00Z'), datedPrecision: lit('9') },
        { e: e('Q1431229'), datedProperty: lit('P576'), datedStatement: node('Q1431229-6ff8e0c1'), dated: lit('2014-01-01T00:00:00Z'), datedPrecision: lit('9') },
      ];
    });
    const items = ['Q1703519', 'Q12204228', 'Q334303', 'Q100000001', 'Q1111481', 'Q381648', 'Q1431229', 'Q100000002', 'Q100000003'].map((qid) => ({ key: qid, qid }));
    const worship = await readLifetimes(sparql, items.slice(0, 5), { end: buildingEnd });
    // A ruin class says the place stands in ruins, since a day its item does not state (#3135).
    expect(worship.get('Q1703519')).toEqual({ place: { ruined: [open(null)] } });
    expect(worship.get('Q12204228')).toEqual({ place: { stood: [until(null, null, 'destroyed')] } });
    expect(worship.get('Q334303')).toEqual({ place: { ruined: [open(null)] } });
    // A ruin beside a class that says it was destroyed: its end is asked, and the place stands meanwhile (#3135).
    expect(worship.get('Q100000001')).toEqual({ place: {}, asked: [until(null, null, 'destroyed')] });
    expect(worship.get('Q1111481')).toEqual({ place: { stood: [open(on(1633, { property: 'P571' }))] } });
    const bridges = await readLifetimes(sparql, items.slice(5), { end: structureEnd });
    expect(bridges.get('Q381648')?.place.stood).toEqual([until(null, on(1928, { month: 3, day: 12, property: 'P793' }), 'collapsed')]);
    expect(bridges.get('Q1431229')?.place.stood).toEqual([until(on(1933, { property: 'P1619' }), on(2014, { property: 'P576' }), 'destroyed')]);
    // An event item of two classes reads the same word whichever row comes first (#2666).
    expect(bridges.get('Q100000002')?.place.stood?.at(-1)).toMatchObject({ ending: 'destroyed' });
    expect(bridges.get('Q100000003')?.place.stood?.at(-1)).toMatchObject({ ending: 'destroyed' });
    const query = (sparql.mock.calls.find(([, options]) => options?.kind === 'entities') as [string])[0].replace(/\s+/g, ' ');
    expect(query).toContain('OPTIONAL { ?datedEvent wdt:P31 ?eventClass }');
    expect(query).toContain('FILTER(isIRI(?unknownEnd))');
    // The query service refuses the whole question over this function (#3099).
    expect(query).not.toContain('isSomeValue');
  });

  it('reads the Old Bridge in Mostar from the service\'s rows as the subset reads it from the item (#2578)', async () => {
    const e = (qid: string) => ({ type: 'uri', value: `http://www.wikidata.org/entity/${qid}` });
    const lit = (value: string) => ({ type: 'literal', value });
    const node = (id: string) => ({ type: 'uri', value: `http://www.wikidata.org/entity/statement/${id}` });
    const destruction = node('Q188528-9c39edd7-4700-2bdd-b181-5c66539235c5');
    const rebuilding = node('Q188528-eabd5cdc-4fa2-abcf-a537-254cbf2bcb8a');
    const sparql = vi.fn(async (_query: string, _options?: { kind?: string }) => [
      { e: e('Q188528'), known: lit('120') },
      { e: e('Q188528'), datedProperty: lit('P571'), datedStatement: node('Q188528-ab2eae0b-4351-f207-8f0d-27cd0c7b6495'), dated: lit('1566-01-01T00:00:00Z'), datedPrecision: lit('9') },
      { e: e('Q188528'), datedProperty: lit('P1619'), datedStatement: node('Q188528-DE8ACCDD-07AC-4FE4-AF36-652669766F4D'), dated: lit('1567-01-01T00:00:00Z'), datedPrecision: lit('9') },
      { e: e('Q188528'), event: e('Q17781833') },
      { e: e('Q188528'), datedEvent: e('Q17781833'), eventStatement: destruction, eventQualifier: lit('P585'), eventAt: lit('1993-11-09T00:00:00Z'), eventAtPrecision: lit('11') },
      // The answer carries every dated event: the bridge's construction is none that is read, and neither is
      // an event that names a part. It names the rebuilding's end twice; its start is not asked for.
      { e: e('Q188528'), datedEvent: e('Q385378'), eventStatement: node('Q188528-91085467-475f-7108-7015-7d324aaf6575'), eventQualifier: lit('P582'), eventAt: lit('1566-01-01T00:00:00Z'), eventAtPrecision: lit('9') },
      { e: e('Q188528'), datedEvent: e('Q17781833'), eventStatement: node('Q188528-AAAA-not-a-statement-of-the-item'), eventQualifier: lit('P585'), eventAt: lit('1700-01-01T00:00:00Z'), eventAtPrecision: lit('9'), eventPart: e('Q3125745') },
      { e: e('Q188528'), datedEvent: e('Q1370468'), eventStatement: rebuilding, eventQualifier: lit('P582'), eventAt: lit('2004-07-23T00:00:00Z'), eventAtPrecision: lit('11') },
      { e: e('Q188528'), datedEvent: e('Q1370468'), eventStatement: rebuilding, eventQualifier: lit('P582'), eventAt: lit('2004-07-23T00:00:00Z'), eventAtPrecision: lit('11') },
    ]);
    const live = (await readLifetimes(sparql, [{ key: 'bridge', qid: 'Q188528' }])).get('bridge');
    const subset = await subsetStandingFacts(['Q188528']);
    expect(live).toEqual(lifetimeOf(subset.get('Q188528') as NonNullable<ReturnType<typeof subset.get>>, null));
    expect(live?.place.stood).toHaveLength(2);
    // One query of the item, as before: the events are two more branches of it, each from the item to its own
    // event statements by fixed predicates. The others ask for the designations' class trees (#2850).
    const ofItems = sparql.mock.calls.filter(([, options]) => options?.kind === 'entities');
    expect(ofItems).toHaveLength(1);
    const query = ofItems[0][0].replace(/\s+/g, ' ');
    for (const qualifier of ['P585', 'P582']) {
      expect(query).toContain(`UNION { VALUES ?e { wd:Q188528 } ?e p:P793 ?eventStatement . ?eventStatement a wikibase:BestRank ; ps:P793 ?datedEvent ; pqv:${qualifier} [`);
    }
    expect(query).toContain('OPTIONAL { ?eventStatement pq:P518 ?eventPart }');
    expect(query).not.toContain('VALUES ?datedEvent');
  });
});

describe('a place\'s named uses beside its lifetime (#3133)', () => {
  // Places of worship's reading: a mosque is a mosque, and a museum is no class of worship.
  const READ: UsesRead = {
    leftAlone: new Set<string>(), remains: new Set<string>(), kind: { types: new Map([['Q32815', 'mosque']]), worship: new Set(['Q32815']) },
  };
  const factsOf = (claims: Record<string, unknown[]>) => standingFactsOf(claims as Record<string, CompactStatement[]>);
  const year = (y: number) => ({ time: `+${y}-00-00T00:00:00Z`, precision: 9 });
  const dated = (id: string, cls: string, from: number, to: number | null) =>
    ({ id, value: cls, qualifiers: { P580: [year(from)], ...(to !== null ? { P582: [year(to)] } : {}) } });
  const viewOf = (
    claims: Record<string, unknown[]>, uses: UsesReading | null = { read: READ, inRuins: false },
  ) =>
    lifetimeOf(factsOf(claims), null, TODAY, null, false, false, null, uses);
  const withUses = (...args: Parameters<typeof viewOf>) => viewOf(...args).place;
  /** Each use as what it says, its class, the year it began and the year it ended, `open` where it holds. */
  const brief = (used: readonly { what: string | null; useClass?: string | null; from: { year: number } | null; ended: boolean; until: { year: number } | null }[] | undefined) =>
    (used ?? []).map((one) => [one.what, one.useClass ?? null, one.from?.year ?? null, one.ended ? (one.until?.year ?? 'unknown') : 'open']);

  // Hagia Sophia, begun in 537, cut to its inception and its dated classes.
  const HAGIA_SOPHIA = {
    P571: [{ id: 'Q12506$f0', value: { time: '+0537-00-00T00:00:00Z', precision: 9, calendarmodel: JULIAN } }],
    P31: [dated('Q12506$a', 'Q32815', 1453, 1931), dated('Q12506$b', 'Q33506', 1935, 2020), dated('Q12506$c', 'Q32815', 2020, null)],
  };

  it('reports Hagia Sophia\'s uses on its record, each with its class, and its years not in worship as a condition it sets (#3254)', () => {
    const view = viewOf(HAGIA_SOPHIA, { read: READ, inRuins: false, type: 'mosque' });
    expect(view.place.stood).toEqual([open(on(537, { property: 'P571', statement: 'Q12506$f0' }))]);
    expect(brief(view.place.used)).toEqual([['mosque', 'Q32815', 1453, 1931], ['mosque', 'Q32815', 2020, 'open']]);
    // A dated class states the museum: the span is set, a period with no words, cited by the class's statement.
    expect(view.place.secular).toEqual([{
      from: on(1935, { property: 'P31', statement: 'Q12506$b' }), ended: true, until: on(2020, { property: 'P31', statement: 'Q12506$b' }),
      ending: null, what: null,
    }]);
    expect(view.secularAsked).toBeUndefined();
  });

  it('asks a span a use statement alone states, and sets meanwhile only what a dated class does (#3254)', () => {
    // I Gesuiti in Venice: a working church its item states a hospital since 1154, by a use statement.
    const gesuiti = viewOf({ P366: [dated('Q46592$h', 'Q16917', 1154, null)] });
    expect(gesuiti.place.secular).toEqual([]);
    expect(brief(gesuiti.secularAsked)).toEqual([[null, null, 1154, 'open']]);
    // A museum stated by a class and by a use statement alike is the class's, and set.
    const both = viewOf({ P31: [dated('Q1$a', 'Q33506', 1958, null)], P366: [dated('Q1$b', 'Q33506', 1958, null)] });
    expect(brief(both.place.secular)).toEqual([[null, null, 1958, 'open']]);
    expect(both.secularAsked).toBeUndefined();
  });

  it('asks an undated sign as one period, open and with no start, with its class\'s label, where no span is read (#3254)', () => {
    const secular = { undated: { sign: 'former' as const, cls: 'Q96371632' }, labels: new Map([['Q96371632', 'secularized church'], ['Q16917', 'hospital']]) };
    // Sainte-Chapelle, begun in 1248, a *secularized church* that dates nothing: asked, and nothing set.
    const sainte = viewOf({ P571: [{ id: 'Q193193$1', value: year(1248) }] }, { read: READ, inRuins: false, secular });
    expect(sainte.place.secular).toEqual([]);
    expect(sainte.secularAsked).toEqual([{ ...open(null), classLabel: 'secularized church' }]);
    // A span read is the reading: the sign is not asked beside it, and an asked span carries its use's label.
    const gesuiti = viewOf({ P366: [dated('Q46592$h', 'Q16917', 1154, null)] }, { read: READ, inRuins: false, secular });
    expect(gesuiti.secularAsked?.map((span) => [span.from?.year, span.classLabel])).toEqual([[1154, 'hospital']]);
    // A ruin, whichever layer says so: its sign is not asked.
    expect(viewOf({ P571: [{ id: 'Q193193$1', value: year(1248) }] }, { read: READ, inRuins: true, secular }).secularAsked).toBeUndefined();
    // A span set from a dated class carries its label too, for a curator later asked about it.
    const museum = { undated: null, labels: new Map([['Q33506', 'museum']]) };
    expect(viewOf(HAGIA_SOPHIA, { read: READ, inRuins: false, type: 'mosque', secular: museum }).place.secular?.map((span) => span.classLabel))
      .toEqual(['museum']);
    // No sign, nothing asked.
    expect(viewOf({ P571: [{ id: 'Q1$1', value: year(1248) }] }, { read: READ, inRuins: false, secular: { ...secular, undated: null } }).secularAsked)
      .toBeUndefined();
  });

  it('reads no span where the kind reads no worship, and none read is a reading on Places of worship', () => {
    const bridges: UsesRead = { ...READ, kind: { types: new Map(), worship: null } };
    expect(withUses(HAGIA_SOPHIA, { read: bridges, inRuins: false }).secular).toBeUndefined();
    expect(withUses({ P31: [dated('Q1$a', 'Q32815', 1950, null)] }).secular).toEqual([]);
  });

  it('reports no use where every one is the type the run files the place under', () => {
    const mosques = { ...HAGIA_SOPHIA, P31: [dated('Q12506$a', 'Q32815', 1453, 1931), dated('Q12506$c', 'Q32815', 2020, null)] };
    expect(withUses(mosques, { read: READ, inRuins: false, type: 'mosque' }).used).toBeUndefined();
    expect(brief(withUses(mosques, { read: READ, inRuins: false, type: 'church' }).used)).toHaveLength(2);
  });

  it('reads no named use where the run does not say how', () => {
    expect(withUses(HAGIA_SOPHIA, null).used).toBeUndefined();
  });

  it('puts the end of a use no source names first, beside the named ones', () => {
    // Not an item: begun in 1417, its end of 1420 an end of a use, as the Registan's is; a museum since 1950.
    const place = withUses({
      P571: [{ id: 'Q1$1', value: year(1417) }], P576: [{ id: 'Q1$2', value: year(1420) }], P31: [dated('Q1$3', 'Q33506', 1950, null)],
    });
    expect(brief(place.used)).toEqual([[null, null, null, 1420]]);
    expect(brief(place.secular)).toEqual([[null, null, 1950, 'open']]);
  });

  it('keeps a span since a century beside a use from 1950, each in its own list', () => {
    // A museum since the century of 2000 (first possible year 1901) and a mosque from 1950 until 1980.
    const place = withUses({
      P571: [{ id: 'Q1$1', value: year(1417) }],
      P31: [
        { id: 'Q1$3', value: 'Q33506', qualifiers: { P580: [{ time: '+2000-00-00T00:00:00Z', precision: 7 }] } },
        dated('Q1$4', 'Q32815', 1950, 1980),
      ],
    });
    expect(brief(place.used)).toEqual([['mosque', 'Q32815', 1950, 1980]]);
    expect(place.secular?.map((span) => span.from?.span)).toEqual(['century']);
  });

  it('leaves out a use stated to end before it begins, and keeps the place\'s other uses and the rest of it as read', () => {
    // A museum stated from 2000 until 1990, an entry error, beside a mosque since 1950.
    const place = withUses({
      P571: [{ id: 'Q1$1', value: year(1417) }], P576: [{ id: 'Q1$2', value: year(1420) }],
      P31: [dated('Q1$3', 'Q32815', 1950, null), dated('Q1$4', 'Q33506', 2000, 1990)],
    });
    expect(brief(place.used)).toEqual([[null, null, null, 1420], ['mosque', 'Q32815', 1950, 'open']]);
    expect(place.stood).toEqual([open(on(1417))]);
  });
});
