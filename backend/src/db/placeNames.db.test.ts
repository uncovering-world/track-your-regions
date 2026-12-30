import { afterAll, describe, expect, it } from 'vitest';
import { pool } from './index.js';

/**
 * Whether an OpenStreetMap object carries a place's own name (ADR-0352,
 * `db/init/07-place-names.sql`), against PostgreSQL. It reads no table: the
 * names are the ones the catalogue and the map hold of real places.
 */

afterAll(() => pool.end());

const oneName = async (place: string[], object: string[] | null): Promise<boolean> => (await pool.query<{ same: boolean }>(
  'SELECT names_one_place($1::text[], $2::text[]) AS same', [place, object],
)).rows[0].same;

const namesOf = async (...tags: Array<Record<string, string>>): Promise<string[] | null> => (await pool.query<{ names: string[] | null }>(
  'SELECT osm_object_names(VARIADIC $1::jsonb[]) AS names', [tags.map(one => JSON.stringify(one))],
)).rows[0].names;

describe('whether an object carries the name of a place', () => {
  it('takes the same name, however it is written', async () => {
    expect(await oneName(['Ruins of Loropéni'], ['Ruines de Loropeni'])).toBe(true);
    expect(await oneName(['Himeji-jo', '姫路城'], ['姫路城'])).toBe(true);
    // Three letters are too short a word to share, and still a whole name.
    expect(await oneName(['Uan'], ['UAN'])).toBe(true);
  });

  it('takes one telling word in common', async () => {
    expect(await oneName(['Gerf Hussein'], ['Temple of Gerf Hussein'])).toBe(true);
    expect(await oneName(['Al-Hirah'], ['اثار مملكة الحيرة', 'Ruins of Al-Hirah Kingdom'])).toBe(true);
  });

  it('takes no word that says only what a place is', async () => {
    expect(await oneName(['Temple of Montu'], ['Temple of Zeus'])).toBe(false);
    expect(await oneName(['Rathcroghan'], ['Tulsk Fort'])).toBe(false);
  });

  it('takes no such word in any language of the World Heritage list or of the map', async () => {
    // The names the catalogue holds of both parks, and the ones OpenStreetMap gives their outlines.
    const lushan = [
      'Lushan National Park', 'Parc national de Lushan', 'Parque Nacional de Lushan', 'Национальный парк Лушань', 'منتزه لوشان الوطني', '庐山国家公园',
    ];
    const simien = [
      'Simien National Park', 'Parc national du Simien', 'Parque Nacional de Simien', 'Национальный парк Сымен', 'منتزه سيمين الوطني', '塞米恩国家公园',
    ];
    expect(await oneName(lushan, [...simien, 'Parco nazionale del Semien', 'Simien Mountains National Park'])).toBe(false);
    expect(await oneName(simien, [...lushan, 'Lushan-Nationalpark', 'Lushan Quaternary Glaciation National Geopark', '廬山国立公園'])).toBe(false);
    // Each still knows its own object by one language alone.
    for (const [name, object] of [[lushan[3], 'Лушань'], [simien[4], 'سيمين'], [lushan[1], 'Lushan-Nationalpark']]) {
      expect(await oneName([name], [object])).toBe(true);
    }
  });

  it("reads an object's name to its first comma, since the rest says where it is, and a place's whole", async () => {
    expect(await oneName(['Mons Porphyrites'], ['Umm Balad, Mons Porphyrites'])).toBe(false);
    expect(await oneName(['Rock-Hewn Churches, Lalibela'], ['Lalibela'])).toBe(true);
  });

  it('says no of an object without a name', async () => {
    expect(await oneName(['KV17'], null)).toBe(false);
    expect(await oneName(['—'], ['…'])).toBe(false);
  });
});

describe('what OpenStreetMap calls an object', () => {
  it('reads its names in every language and each of a list, and no name of the past or subkey that is no language', async () => {
    expect(await namesOf({
      name: 'آيلة', 'name:en': 'Ayla; Aila', 'name:zh-Hant': '艾拉', alt_name: 'Old Aqaba', historic: 'archaeological_site',
      old_name: 'Berenice', 'name:etymology': 'Elath', 'name:etymology:wikidata': 'Q1', wikidata: 'Q2',
    })).toEqual(expect.arrayContaining(['آيلة', 'Aila', 'Ayla', 'Old Aqaba', '艾拉']));
    expect(await namesOf({ name: 'Ayla', old_name: 'Berenice', 'name:etymology': 'Elath' })).toEqual(['Ayla']);
  });

  it('reads several objects as one list, and none as null', async () => {
    expect(await namesOf({ name: 'Falkenlust' }, { name: 'Augustusburg' }, { building: 'yes' })).toEqual(['Augustusburg', 'Falkenlust']);
    expect(await namesOf({ building: 'yes' })).toBeNull();
    expect((await pool.query('SELECT osm_object_names(NULL::jsonb) AS names')).rows[0].names).toBeNull();
  });
});
