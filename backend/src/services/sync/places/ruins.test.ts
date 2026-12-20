/**
 * #3135, ADR-0267 decision 4: a place's ruins as a run reads them, on the
 * named cases of the decision, from the statements the development subset
 * holds (dump of 2026-10-26, read on 2026-12-20) and the ruins tag the
 * OpenStreetMap layer holds on the object that carries each item. Cut to what
 * the rules read: the classes (P31) with their own start, the dated
 * statements, the states of use and conservation, the designations and the
 * significant events. Times keep their calendar model only where it is Julian.
 */
import { describe, expect, it, vi } from 'vitest';
import type { CompactStatement } from '../../dumps/wikidata/compactEntity.js';

const STATEMENTS: Record<string, Record<string, unknown>> = {
  // St. Nicholas Church, Hamburg
  Q425622: {"P31": [{"id": "Q425622$C644B83B-D63C-4E75-9D37-865DF9803477", "value": "Q16970"}, {"id": "Q425622$7a2defac-458e-cec8-2c1d-5d4d6bf528e1", "value": "Q1885014"}], "P571": [{"id": "Q425622$c04d0645-4874-8be2-b4c7-3a7dbdfecb01", "value": {"time": "+1195-00-00T00:00:00Z", "precision": 9, "calendarmodel": "http://www.wikidata.org/entity/Q1985786"}}], "P576": [{"id": "Q425622$61F21395-D11D-4DD7-8A3A-255FDBBCBA6E", "value": {"time": "+1943-00-00T00:00:00Z", "precision": 9}}]},
  // Fountains Abbey
  Q540237: {"P31": [{"id": "Q540237$7D0BD612-1A86-4EF8-A263-47337A925E71", "value": "Q160742"}, {"id": "Q540237$5D249FF7-470E-4E26-80F0-76A34C38B800", "value": "Q19860854"}, {"id": "Q540237$5A2A1D98-1350-466B-9BC7-D7FC94D0FDEC", "value": "Q1701174"}, {"id": "Q540237$009E1411-A79C-4EA0-ACA9-FA2C6C7D717C", "value": "Q44613"}, {"id": "Q540237$8f7552a8-40e8-f269-6a71-66e2dc90865f", "value": "Q1497364"}], "P571": [{"id": "Q540237$A3A43811-936B-42F9-99C7-FFDD406115EA", "value": {"time": "+1101-01-17T00:00:00Z", "precision": 7}}, {"id": "Q540237$9e04d51f-4aa1-2510-db14-dfbdab4b812a", "value": {"time": "+1132-00-00T00:00:00Z", "precision": 9, "calendarmodel": "http://www.wikidata.org/entity/Q1985786"}}], "P576": [{"id": "Q540237$D1C643DC-1E19-4F10-865D-EDCE36D675DF", "value": {"time": "+1539-00-00T00:00:00Z", "precision": 9, "calendarmodel": "http://www.wikidata.org/entity/Q1985786"}}], "P1435": [{"id": "Q540237$D93072ED-B4FF-4267-8F81-DE4AC9204800", "value": "Q15700818", "qualifiers": {"P580": [{"time": "+1986-06-11T00:00:00Z", "precision": 11}]}}, {"id": "Q540237$AA94F1B9-F1E5-4667-939A-5502A2F2DD87", "value": "Q219538", "qualifiers": {"P580": [{"time": "+1915-02-08T00:00:00Z", "precision": 11}]}}, {"id": "Q540237$c539de6e-497e-f658-f484-9250ae4244b9", "value": "Q9259", "qualifiers": {"P580": [{"time": "+1986-00-00T00:00:00Z", "precision": 9}]}}], "P5816": [{"id": "Q540237$49EE360A-51E4-4334-9F01-E647900A980E", "value": "Q56556915"}], "P5817": [{"id": "Q540237$3F417038-3D6F-42CF-9C1E-01B9E0A7FD4E", "value": "Q104664889"}]},
  // The Parthenon
  Q10288: {"P31": [{"id": "q10288$92BAE5B6-DC7F-4741-ACA9-8197F3AB2A01", "value": "Q267596"}, {"id": "Q10288$45DB2CDC-9D80-464F-B01D-18613898F716", "value": "Q93342462"}, {"id": "Q10288$f1de010b-451c-f280-4f77-69dcb83dd47a", "value": "Q96352513"}], "P571": [{"id": "Q10288$22edb7e1-4dfd-f311-f3f9-11b8b2620ee9", "value": {"time": "-0500-00-00T00:00:00Z", "precision": 7, "calendarmodel": "http://www.wikidata.org/entity/Q1985786"}}], "P793": [{"id": "Q10288$ad32fe4e-459e-c371-2c95-725eb44ecb31", "value": "Q179057", "qualifiers": {"P585": [{"time": "+1687-00-00T00:00:00Z", "precision": 9}]}}], "P1435": [{"id": "Q10288$DA8B652C-3889-4EE6-A630-9598BCB5BD12", "value": "Q29048715"}, {"id": "Q10288$1AD4C7CE-E5E4-4470-9FD1-D11A87A944C4", "value": "Q43113623", "qualifiers": {"P580": [{"time": "+1987-01-01T00:00:00Z", "precision": 9}]}}], "P5817": [{"id": "Q10288$DBFE6819-7BE4-48AF-9827-C2D96780BEDC", "value": "Q55570821"}]},
  // The Genbaku Dome
  Q231140: {"P31": [{"id": "Q231140$9EC8EE86-D811-4CB1-A1A1-F1D7CAD1DCB4", "value": "Q95652804"}, {"id": "Q231140$a521d941-4951-3599-91d1-5e5ec07cd71c", "value": "Q5003624"}], "P571": [{"id": "Q231140$95944ac2-4bff-4fdf-978f-be52aa40702f", "value": {"time": "+1915-04-05T00:00:00Z", "precision": 11}}], "P793": [{"id": "Q231140$88b43435-496f-0e9c-8101-f6c401055582", "value": "Q703203"}], "P1435": [{"id": "Q231140$ABA8417F-439C-40D8-AB31-95F8899B7377", "value": "Q9259", "qualifiers": {"P580": [{"time": "+1996-01-01T00:00:00Z", "precision": 9}]}}, {"id": "Q231140$8274fa5a-4978-0252-d13a-4f4f7ff739cc", "value": "Q30834580"}], "P1619": [{"id": "Q231140$3b0363b2-40e5-bd97-b34b-2a92243ba0e6", "value": {"time": "+1915-08-05T00:00:00Z", "precision": 11}}]},
  // The ruined Cathedral Church of St Michael, Coventry
  Q47250692: {"P31": [{"id": "Q47250692$8557ef75-416e-8a92-0af5-fb4ae85a7ec3", "value": "Q2977", "qualifiers": {"P580": [{"time": "+1918-00-00T00:00:00Z", "precision": 9}], "P582": [{"time": "+1940-00-00T00:00:00Z", "precision": 9}]}}, {"id": "Q47250692$8f1258da-48aa-bae7-a145-821b47be48e7", "value": "Q109607", "qualifiers": {"P580": [{"time": "+1940-11-14T00:00:00Z", "precision": 11}]}}, {"id": "Q47250692$5c35b63f-4b5d-26b2-8751-02ca517f15bf", "value": "Q317557", "qualifiers": {"P582": [{"time": "+1918-00-00T00:00:00Z", "precision": 9}]}}], "P571": [{"id": "Q47250692$12ec902a-443a-dbe4-35f1-b071e2f0b7b8", "value": {"time": "+1300-00-00T00:00:00Z", "precision": 8, "calendarmodel": "http://www.wikidata.org/entity/Q1985786"}}], "P576": [{"id": "Q47250692$6a039c28-4e34-bf37-f2de-0f96c6b280d5", "value": {"time": "+1940-11-14T00:00:00Z", "precision": 11}}], "P1435": [{"id": "Q47250692$71f1731e-4a24-c3e8-24b4-1e24ef34f2c4", "value": "Q15700818", "qualifiers": {"P580": [{"time": "+1955-02-05T00:00:00Z", "precision": 11}]}}]},
  // The Church of Our Lady, Dresden
  Q157229: {"P31": [{"id": "Q157229$033aec22-4491-8c2b-07fc-dd5e60358aef", "value": "Q16970"}], "P571": [{"id": "Q157229$A23A7520-B5C3-4013-AC71-A6A813D5FBFF", "value": {"time": "+1726-00-00T00:00:00Z", "precision": 9}}], "P576": [{"id": "Q157229$A36E22E2-BC91-45C7-9DFE-BCC55B2CC6B4", "value": {"time": "+1945-02-15T00:00:00Z", "precision": 11}, "qualifiers": {}}], "P793": [{"id": "Q157229$e47e1cc4-42af-22b9-8639-a3f070586713", "value": "Q18752057", "qualifiers": {"P585": [{"time": "+1726-08-26T00:00:00Z", "precision": 11}]}}, {"id": "Q157229$e8954ad9-404a-70ef-d499-c507fb691556", "value": "Q1762010", "qualifiers": {"P585": [{"time": "+1734-02-28T00:00:00Z", "precision": 11}]}}, {"id": "Q157229$e6685d19-4253-6dac-fae7-32699baf1a4f", "value": "Q1370468", "qualifiers": {"P585": [{"time": "+2005-10-30T00:00:00Z", "precision": 11}]}}], "P1435": [{"id": "Q157229$d4392b38-41d1-1397-0a56-e6c511ab7d48", "value": "Q811165", "qualifiers": {}}, {"id": "Q157229$f688daad-4e64-ad48-d63d-51222d8179c9", "value": "Q19413851"}], "P5816": [{"id": "Q157229$adbea4a5-4834-0c43-1d4e-e9c574d8ec19", "value": "Q75505084", "qualifiers": {"P585": [{"time": "+2005-10-30T00:00:00Z", "precision": 11}]}}]},
  // The Colossus of Rhodes
  Q41553: {"P31": [{"id": "Q41553$9432E1F8-6A52-4728-B4F0-F68470DB8DAD", "value": "Q26883973"}, {"id": "Q41553$8f8aad9f-4306-8e3d-8688-7b0a918a60ec", "value": "Q1779653"}, {"id": "Q41553$a5be5016-40e8-6dcd-fc46-66adf7a907ce", "value": "Q66108498"}, {"id": "Q41553$9777885c-48ce-7089-146d-d0fb974b8e36", "value": "Q19860854"}], "P571": [{"id": "Q41553$5d9b65d5-43f8-43e5-d49b-d09b60b05021", "value": {"time": "-0284-00-00T00:00:00Z", "precision": 9, "calendarmodel": "http://www.wikidata.org/entity/Q1985786"}}], "P5816": [{"id": "Q41553$b4cd6c07-4c92-2595-12c5-ad396708284f", "value": "Q56556915"}]},
  // Basilica Aemilia
  Q522924: {"P31": [{"id": "Q522924$2D07BC49-A9DC-4C12-AB16-16B5E61BC771", "value": "Q19860854"}, {"id": "Q522924$ED856E4E-DFC6-4D2B-8F5B-902CD8674F74", "value": "Q2887138"}, {"id": "Q522924$DA7A1EC7-920E-4047-A231-C53467488E3E", "value": "Q839954"}], "P571": [{"id": "Q522924$ce33ec9e-4db9-97f4-35bf-6f0d781b2d55", "value": {"time": "-0179-00-00T00:00:00Z", "precision": 9, "calendarmodel": "http://www.wikidata.org/entity/Q1985786"}}], "P576": [{"id": "Q522924$c43a1bf0-4681-c35c-27e0-71f7eed1385c", "value": {"time": "+0410-00-00T00:00:00Z", "precision": 9, "calendarmodel": "http://www.wikidata.org/entity/Q1985786"}}], "P5816": [{"id": "Q522924$55631340-E638-4C5A-AA84-E7A85AC5B11B", "value": "Q56556915"}], "P5817": [{"id": "Q522924$C01908F0-6B19-493A-BD59-AFBA965D51B8", "value": "Q104664889"}]},
  // The Odeon of Herodes Atticus
  Q1328165: {"P31": [{"id": "Q1328165$F9115DC9-4697-4B76-8631-E8E297C79B7E", "value": "Q1143046"}, {"id": "Q1328165$1467B277-8649-4CA2-A7EB-7A0C0B865983", "value": "Q839954"}], "P571": [{"id": "Q1328165$b14399e4-44b9-a65a-fd10-d197a62192b9", "value": {"time": "+0161-00-00T00:00:00Z", "precision": 9, "calendarmodel": "http://www.wikidata.org/entity/Q1985786"}}], "P793": [{"id": "Q1328165$8e7fad9b-41e4-93b2-a79e-d98c8db8d1fd", "value": "Q17781833", "qualifiers": {"P585": [{"time": "+0267-00-00T00:00:00Z", "precision": 9, "calendarmodel": "http://www.wikidata.org/entity/Q1985786"}]}}, {"id": "Q1328165$29c26042-40db-8b4d-ed6e-3b284c0f38a4", "value": "Q959782", "qualifiers": {"P585": [{"time": "+1900-00-00T00:00:00Z", "precision": 7}]}}, {"id": "Q1328165$88c70b2c-4df0-da12-ce1a-d495f0521af3", "value": "Q1370468", "qualifiers": {"P580": [{"time": "+1952-00-00T00:00:00Z", "precision": 9}], "P582": [{"time": "+1953-00-00T00:00:00Z", "precision": 9}]}}, {"id": "Q1328165$350915ea-4c24-98d4-f9ac-a20330f6af7e", "value": "Q811972", "qualifiers": {"P580": [{"time": "+0160-00-00T00:00:00Z", "precision": 9, "calendarmodel": "http://www.wikidata.org/entity/Q1985786"}], "P582": [{"time": "+0174-00-00T00:00:00Z", "precision": 9, "calendarmodel": "http://www.wikidata.org/entity/Q1985786"}]}}], "P1435": [{"id": "Q1328165$C8496B92-669D-4390-AAF2-E4B5BC359DF8", "value": "Q29048715"}], "P1619": [{"id": "Q1328165$4D9AFD0E-27B3-4532-AB97-C6811A76D8FB", "value": {"time": "+0161-01-01T00:00:00Z", "precision": 9}}]},
  // Constructed: opened officially in the year it ended, which leaves its use unsaid.
  Q100000201: {"P571": [{"id": "Q100000201$1", "value": {"time": "+1800-00-00T00:00:00Z", "precision": 9}}], "P1619": [{"id": "Q100000201$2", "value": {"time": "+1943-00-00T00:00:00Z", "precision": 9}}], "P576": [{"id": "Q100000201$3", "value": {"time": "+1943-00-00T00:00:00Z", "precision": 9}}]},
};

const claimsOf = new Map(Object.entries(STATEMENTS));

vi.mock('../subset/entities.js', () => ({
  entitiesOf: vi.fn(async (ids: string[]) => new Map(ids.filter((id) => claimsOf.has(id)).map((id) => [id, {
    sitelinks: 0, entity: { id, labels: {}, descriptions: {}, claims: claimsOf.get(id) as Record<string, CompactStatement[]> },
  }]))),
}));

import { subsetStandingFacts, type StandingFacts } from '../subset/standing.js';
import { buildingEnd, siteEnd, workEnd, type EndFacts, type EndRule } from './gone.js';
import { endAndRemains, lifetimeOf } from './lifetime.js';
import { withRuins } from './ruins.js';

const TODAY = { year: 2026, month: 12, day: 20 };

/** The classes under *ruins* these items carry, and the destroyed ones that are no ruin's, as the class tree read on 2026-12-17 has them. */
const RUIN_CLASSES = new Set(['Q109607', 'Q96352513', 'Q1701174', 'Q17485079']);
const DESTROYED_CLASSES = new Set(['Q19860854', 'Q96352513', 'Q1701174', 'Q17485079']);
const DESTROYED_ROOT = 'Q19860854';

/** The items whose object the layer tags a ruin (`historic=ruins`, `building=ruins`, `ruins=*` other than no). */
const TAGGED = new Set(['Q100000201', 'Q10288', 'Q1328165', 'Q231140', 'Q41553', 'Q425622', 'Q522924', 'Q540237']);

/** What the kind's rule is given, as `readLifetimes` assembles it: `tagged` null where no layer was read. */
function endFactsOf(known: StandingFacts, qid: string, tagged: ReadonlySet<string> | null): EndFacts {
  const ruinClass = known.classes.some((cls) => RUIN_CLASSES.has(cls));
  return {
    ...known,
    destroyedClass: known.classes.some((cls) => DESTROYED_CLASSES.has(cls) && !(ruinClass && cls === DESTROYED_ROOT)),
    ruinClass,
    lostClass: false,
    archaeologicalSite: known.classes.includes('Q839954'),
    ruinTagged: tagged ? tagged.has(qid) : null,
  };
}

/** The view one kind's run reports of an item, with its ruins. */
async function read(qid: string, rule: EndRule, tagged: ReadonlySet<string> | null = TAGGED, over: Partial<EndFacts> = {}) {
  const known = (await subsetStandingFacts([qid])).get(qid) as StandingFacts;
  const { end, remains } = endAndRemains(known, { ...endFactsOf(known, qid, tagged), ...over }, rule, RUIN_CLASSES, TODAY);
  return withRuins(lifetimeOf(known, end, TODAY), remains, TODAY);
}

const on = (y: number, rest: Record<string, unknown> = {}) =>
  expect.objectContaining({ year: y, month: null, day: null, span: null, circa: false, ...rest });
const inRuins = (from: unknown) => [{ from, ended: false, until: null, ending: null, what: null }];

describe('a place\'s ruins as its run reads them (#3135, ADR-0267 decision 4)', () => {
  it('reads an end stated beside a ruins tag as no end: St. Nicholas Church stands, in ruins since 1943', async () => {
    const view = await read('Q425622', buildingEnd);
    expect(view.asked).toBeUndefined();
    expect(view.place.stood).toEqual([expect.objectContaining({ ended: false })]);
    expect(view.place.ruined).toEqual(inRuins(on(1943, { property: 'P576' })));
  });

  it('asks the same end where no layer tells the ruin, as before', async () => {
    const view = await read('Q425622', buildingEnd, null);
    expect(view.asked).toEqual([expect.objectContaining({ ended: true, until: on(1943, { property: 'P576' }) })]);
    expect(view.place.ruined).toBeUndefined();
  });

  it('starts a ruin at the end its kind keeps as a use\'s: Fountains Abbey, in ruins since 1539', async () => {
    for (const rule of [buildingEnd, siteEnd]) {
      const view = await read('Q540237', rule);
      expect(view.place.ruined).toEqual(inRuins(on(1539, { property: 'P576' })));
      expect(view.asked).toBeUndefined();
    }
  });

  it('starts a ruin at the end the item states even where an opening in its year leaves the use unsaid (constructed)', async () => {
    expect((await read('Q100000201', buildingEnd)).place.ruined).toEqual(inRuins(on(1943, { property: 'P576' })));
  });

  it('dates a ruin by its class statement\'s own start first: Coventry\'s old cathedral, ruins since 14 November 1940', async () => {
    const view = await read('Q47250692', buildingEnd);
    expect(view.place.ruined).toEqual(inRuins(on(1940, {
      month: 11, day: 14, property: 'P31', statement: 'Q47250692$8f1258da-48aa-bae7-a145-821b47be48e7',
    })));
  });

  it('reads a ruin no statement dates as in ruins, never from its age: the Parthenon', async () => {
    for (const rule of [buildingEnd, siteEnd]) expect((await read('Q10288', rule)).place.ruined).toEqual(inRuins(null));
  });

  it('reads a ruin the map alone tells, and none with no layer read: the Genbaku Dome', async () => {
    expect((await read('Q231140', workEnd)).place.ruined).toEqual(inRuins(null));
    expect((await read('Q231140', workEnd, new Set())).place.ruined).toEqual([]);
    expect((await read('Q231140', workEnd, null)).place).not.toHaveProperty('ruined');
  });

  it('asks an end the item says was a destruction beside a ruins tag, and reports no ruin: the Colossus of Rhodes', async () => {
    for (const rule of [workEnd, siteEnd]) {
      const view = await read('Q41553', rule);
      expect(view.asked).toEqual([expect.objectContaining({ ended: true, ending: 'destroyed' })]);
      expect(view.place).not.toHaveProperty('ruined');
      // Without the tag the item's own word ends it, as before.
      expect((await read('Q41553', rule, new Set())).place.stood).toEqual([expect.objectContaining({ ended: true, ending: 'destroyed' })]);
    }
  });

  it('reads an archaeological site that was a destroyed building as standing in ruins since its end: Basilica Aemilia, 410', async () => {
    const view = await read('Q522924', siteEnd);
    expect(view.place.ruined).toEqual(inRuins(on(410, { property: 'P576' })));
  });

  it('reports no ruin the place\'s standing cannot hold: one from an end before the place stood', () => {
    const year = (y: number) => ({ year: y, month: null, day: null, span: null, circa: false, property: 'P576', statement: null });
    const view = { place: { stood: [{ from: year(1195), ended: false, until: null, ending: null, what: null }] } };
    expect(withRuins(view, { remains: true, endAsked: false, classStart: null, endStated: year(1100) }, TODAY)).toBe(view);
  });

  it('reads no ruin of a place built again, whatever a tag says: the Church of Our Lady in Dresden, restored by 2005', async () => {
    expect((await read('Q157229', buildingEnd, new Set(['Q157229']))).place.ruined).toEqual([]);
  });

  it('reads no ruin where the item starts the place again after its end: the Odeon of Herodes Atticus, tagged a ruin, rebuilt by 1953', async () => {
    expect((await read('Q1328165', siteEnd)).place.ruined).toEqual([]);
  });

  it('reads no ruin where a state alone says the place was restored (constructed on St. Nicholas\'s item)', async () => {
    expect((await read('Q425622', buildingEnd, TAGGED, { conservation: ['Q75505084'] })).place.ruined).toEqual([]);
  });
});
