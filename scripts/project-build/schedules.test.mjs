/**
 * The schedules a build holds and gives back when it ends (#3097, ADR-0195),
 * against the admin API stood in.
 */
import { describe, expect, it } from 'vitest';
import { fakeApi } from './fakeApi.mjs';
import { giveBackSchedules, heldSchedules, holdSchedule } from './schedules.mjs';
import { newRecord, statusLines } from './stages.mjs';

/** A `dumps` handler listing `keys` with their schedules off. */
function offFor(...keys) {
  return () => ({ dumps: keys.map((key) => ({ key, keeps: { schedule: { everyDays: null } } })) });
}

describe('the schedules a build holds (#3097)', () => {
  it('keeps the interval the last hold turned off, which an admin may have set while the build ran', () => {
    const record = newRecord('tyr-build');
    holdSchedule(record, 'wikidata-entities', 14, 'Wikidata copy');
    holdSchedule(record, 'wikidata-entities', 30, 'Wikidata copy');
    holdSchedule(record, 'enwiki-page', 7, "English Wikipedia's structure");
    expect(heldSchedules(record)).toEqual(['Wikidata copy (every 30 days)', "English Wikipedia's structure (every 7 days)"]);
    expect(statusLines(record).at(-1)).toBe(
      "  Schedules held, given back when the build ends: Wikidata copy (every 30 days), English Wikipedia's structure (every 7 days)",
    );
  });

  it('gives back each held interval and lets it go from the record', async () => {
    const record = newRecord('tyr-build');
    holdSchedule(record, 'wikidata-entities', 30, 'Wikidata copy');
    holdSchedule(record, 'osm-planet', 7, 'OpenStreetMap layer');
    const set = {};
    let saves = 0;
    const api = fakeApi({ dumps: offFor('wikidata-entities', 'osm-planet'), setSchedule: ({ params, body }) => { set[params.dump] = body.everyDays; return {}; } });

    expect(await giveBackSchedules(api, record, () => { saves += 1; })).toEqual({
      given: ['Wikidata copy (every 30 days)', 'OpenStreetMap layer (every 7 days)'], failed: [], unsaved: null,
    });
    expect(set).toEqual({ 'wikidata-entities': 30, 'osm-planet': 7 });
    expect(record.heldSchedules).toBeUndefined();
    expect(saves).toBeGreaterThan(0);
    expect(statusLines(record).some((line) => line.includes('Schedules held'))).toBe(false);
  });

  it('keeps a schedule the API refused held for the next run, and gives back the rest', async () => {
    const record = newRecord('tyr-build');
    holdSchedule(record, 'wikidata-entities', 30, 'Wikidata copy');
    holdSchedule(record, 'osm-planet', 7, 'OpenStreetMap layer');
    const api = fakeApi({
      dumps: offFor('wikidata-entities', 'osm-planet'),
      setSchedule: ({ params }) => {
        if (params.dump === 'wikidata-entities') throw new Error('503 Service Unavailable');
        return {};
      },
    });

    const { given, failed } = await giveBackSchedules(api, record, () => {});
    expect(given).toEqual(['OpenStreetMap layer (every 7 days)']);
    expect(failed).toEqual(['Wikidata copy (every 30 days): 503 Service Unavailable']);
    expect(record.heldSchedules).toEqual({ 'wikidata-entities': { everyDays: 30, title: 'Wikidata copy' } });
  });

  it('leaves a schedule an admin set again while the build ran as the admin set it', async () => {
    const record = newRecord('tyr-build');
    holdSchedule(record, 'wikidata-entities', 30, 'Wikidata copy');
    holdSchedule(record, 'osm-planet', 7, 'OpenStreetMap layer');
    const api = fakeApi({
      dumps: () => ({ dumps: [...offFor('osm-planet')().dumps, { key: 'wikidata-entities', keeps: { schedule: { everyDays: 10 } } }] }),
      setSchedule: () => ({}),
    });

    expect(await giveBackSchedules(api, record, () => {})).toEqual({ given: ['OpenStreetMap layer (every 7 days)'], failed: [], unsaved: null });
    expect(api.calls.filter(([name]) => name === 'setSchedule').map(([, params, body]) => [params.dump, body.everyDays])).toEqual([['osm-planet', 7]]);
    expect(record.heldSchedules).toBeUndefined();
  });

  it('answers a schedule it set back as given back, and the record it could not write apart', async () => {
    const record = newRecord('tyr-build');
    holdSchedule(record, 'wikidata-entities', 30, 'Wikidata copy');
    const api = fakeApi({ dumps: offFor('wikidata-entities'), setSchedule: () => ({}) });

    expect(await giveBackSchedules(api, record, () => { throw new Error('ENOSPC'); })).toEqual({
      given: ['Wikidata copy (every 30 days)'], failed: [], unsaved: 'ENOSPC',
    });
  });

  it('gives back nothing where the build held nothing', async () => {
    const record = newRecord('tyr-build');
    const api = fakeApi({});
    expect(await giveBackSchedules(api, record, () => {})).toEqual({ given: [], failed: [], unsaved: null });
    expect(api.calls).toEqual([]);
  });
});
