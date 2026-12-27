import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { why } from '@tyr/shared/admission';
import { pool } from '../../db/index.js';
import type { UnnamedRow } from './syncContract.js';
import { whyPlacesOut } from './unnamedPlaces.js';
import { whyHomesOut } from './lifeHomes/service.js';
import type { HomePlace } from './lifeHomes/choice.js';

/**
 * Why a place the run did not name is out, read off the local copy of Wikidata
 * (#3887), executed against PostgreSQL. The items are the fixture's own.
 */

const BRIDGE = 'Q990388701';
const NO_COORDINATE = 'Q990388702';
const GONE = 'Q990388703';
const ITEMS = [BRIDGE, NO_COORDINATE, GONE];
const AQUEDUCT = 'Q474';

const clear = async () => {
  await pool.query('DELETE FROM workbench.wikidata_claims WHERE subject = ANY($1::text[])', [ITEMS]);
  await pool.query('DELETE FROM workbench.wikidata_entities WHERE id = ANY($1::text[])', [ITEMS]);
};
const claim = (subject: string, property: string, item: string | null, value: unknown) => pool.query(
  'INSERT INTO workbench.wikidata_claims (subject, property, statement_id, rank, value_item, value) VALUES ($1, $2, $3, 0, $4, $5)',
  [subject, property, `${subject}-${property}`, item, JSON.stringify(value)],
);

beforeEach(async () => {
  await clear();
  for (const item of [BRIDGE, NO_COORDINATE]) {
    await pool.query("INSERT INTO workbench.wikidata_entities (id, sitelink_count, entity) VALUES ($1, 6, '{}')", [item]);
    await claim(item, 'P31', AQUEDUCT, { id: AQUEDUCT });
  }
  await claim(BRIDGE, 'P625', null, { latitude: 23.1, longitude: -82.4 });
});

afterAll(async () => {
  await clear();
  await pool.end();
});

const row = (externalId: string, refusedFor: UnnamedRow['refusedFor'] = null): UnnamedRow => ({ externalId, type: null, refusedFor });
const kind = new Set([AQUEDUCT]);
const under = why('below-world-bars', { editions: 6 });

describe('why a place a Wikidata kind holds is out', () => {
  it('is what its item lost: the item itself, where it stands, or what it is', async () => {
    const reasons = await whyPlacesOut(ITEMS.map((item) => row(item, under)), true, kind);
    expect(reasons).toEqual(new Map([
      [BRIDGE, under], [NO_COORDINATE, why('no-coordinate', { gone: true })], [GONE, why('gone-from-source', { source: 'wikidata', what: 'item' })],
    ]));
    expect((await whyPlacesOut([row(BRIDGE, under)], true, new Set(['Q12280']))).get(BRIDGE)).toEqual(why('gone-from-source', { source: 'wikidata', what: 'class' }));
  });

  it('is that Wikidata says no more where it stands, where its statement holds an unknown value', async () => {
    await claim(NO_COORDINATE, 'P625', null, { somevalue: true });
    expect((await whyPlacesOut([row(NO_COORDINATE)], true, kind)).get(NO_COORDINATE)).toEqual(why('no-coordinate', { gone: true }));
  });

  it('says nothing of an item to a record that is none: a cast stood by a statement, or one a curator wrote', async () => {
    const [cast, written] = [`${BRIDGE}$7aa67150-4bde-58b7-c2eb-17ae6f3926e0`, 'curator-9-1790000000000'];
    expect(await whyPlacesOut([row(cast, under), row(written)], true, kind)).toEqual(new Map([[cast, under]]));
    expect(await whyHomesOut([row(written)], { places: [], studied: new Map(), gaveWay: new Map() })).toEqual(new Map());
  });

  it('keeps a reason of the rule, never one that said nothing or was a change since undone', async () => {
    const stale = [why('not-in-run'), why('gone-from-source', { source: 'wikidata', what: 'class' }), why('no-coordinate', { gone: true }), why('admitted-by-a-mark')];
    for (const said of stale) expect(await whyPlacesOut([row(BRIDGE, said)], true, kind)).toEqual(new Map());
    // The class it was refused for says more than that it is not the kind's.
    const lighthouse = why('not-this-kind', { label: 'lighthouse' });
    expect((await whyPlacesOut([row(BRIDGE, lighthouse)], true, new Set(['Q12280']))).get(BRIDGE)).toEqual(lighthouse);
  });

  it('says nothing by the copy where the run read the live service, or of a class where other things name the kind', async () => {
    expect(await whyPlacesOut([row(GONE)], false, kind)).toEqual(new Map());
    expect(await whyPlacesOut([row(BRIDGE)], true, null)).toEqual(new Map());
  });
});

describe('why a house of a famous person is out', () => {
  it('is its lost item, its tomb, its school years, the whole it is a part of, or that nothing says a life was lived there', async () => {
    const place = (item: string, tomb: boolean) => ({ item, tomb }) as HomePlace;
    const [tomb, school, other] = [place(BRIDGE, true), place(BRIDGE, false), place(BRIDGE, false)];
    const reason = async (item: string, places: HomePlace[], studied: [string, string[]][] = [], gaveWay: [string, string][] = []) =>
      (await whyHomesOut([row(item)], { places, studied: new Map(studied), gaveWay: new Map(gaveWay) })).get(item);
    expect((await reason(GONE, []))?.code).toBe('gone-from-source');
    expect(await reason(BRIDGE, [tomb])).toEqual(why('not-this-kind', { label: 'tomb' }));
    expect(await reason(BRIDGE, [school], [[BRIDGE, ['Stefan Zweig']]])).toEqual(why('only-studied', { people: ['Stefan Zweig'] }));
    expect(await reason(BRIDGE, [other], [], [[BRIDGE, 'Q2943']])).toEqual(why('beside-their-place', { into: 'Q2943', intoLabel: null, offered: true }));
    expect(await reason(BRIDGE, [other])).toEqual(why('no-part-of-life', { readFrom: 'article' }));
  });
});
