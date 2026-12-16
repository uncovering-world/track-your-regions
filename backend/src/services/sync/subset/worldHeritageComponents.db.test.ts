import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../../../db/index.js';
import { siteComponentLines } from '../unescoWikidataComponents.js';
import { subsetSiteComponents } from './worldHeritageComponents.js';

/**
 * The items naming a World Heritage site the List gives no component list,
 * read off the local subset (#3078), against PostgreSQL. A site of the
 * fixture's own numbers (`99868`, `991567`, which no real reference starts
 * with), standing for the Routes of Santiago in France and the First World
 * War's memorial sites, on items of the fixture's own ids:
 * - Périgueux Cathedral carries its component id `99868-001` and another
 *   site's `99162`, and its heritage designation names the site by `P361`
 *   with the French official name;
 * - a deprecated component id names nothing;
 * - Vézelay Abbey's designation names the site, with no reference or code;
 * - the Via Tolosana names the site by `P361` alone;
 * - Tyne Cot Cemetery and the Tyne Cot Memorial are part of the second site,
 *   each with a World Heritage designation coded `FL08`, the memorial's ended;
 * - the Langemark cemetery, labelled in German only, codes its `FL06` under
 *   *part of a World Heritage Site* (`Q43113623`).
 */

const ROUTES = 'Q99000001';
const WAR = 'Q99000002';
const PERIGUEUX = 'Q99000011';
const DEPRECATED = 'Q99000012';
const VEZELAY = 'Q99000013';
const TOLOSANA = 'Q99000014';
const CEMETERY = 'Q99000021';
const MEMORIAL = 'Q99000022';
const LANGEMARK = 'Q99000023';
const ITEMS = [ROUTES, WAR, PERIGUEUX, DEPRECATED, VEZELAY, TOLOSANA, CEMETERY, MEMORIAL, LANGEMARK];

// The spec's own rows: every claim it writes has a statement id under this prefix.
const OWN = 'whc-components-3078-';
const wipe = async () => {
  await pool.query('DELETE FROM wikidata_claims WHERE starts_with(statement_id, $1)', [OWN]);
  await pool.query('DELETE FROM wikidata_labels WHERE id = ANY($1::text[])', [ITEMS]);
};

const claim = (
  subject: string, property: string, statementId: string,
  value: { item?: string; json?: unknown; qualifiers?: Record<string, unknown>; rank?: number },
) => pool.query(
  'INSERT INTO wikidata_claims (subject, property, statement_id, rank, value_item, value, qualifiers) VALUES ($1, $2, $3, $4, $5, $6, $7)',
  [subject, property, `${OWN}${statementId}`, value.rank ?? 0, value.item ?? null,
    JSON.stringify(value.json ?? value.item ?? null), value.qualifiers ? JSON.stringify(value.qualifiers) : null],
);
const point = (subject: string, statementId: string, lat: number, lon: number) =>
  claim(subject, 'P625', statementId, { json: { latitude: lat, longitude: lon, globe: 'http://www.wikidata.org/entity/Q2' } });
const label = (id: string, text: string, language = 'en') =>
  pool.query('INSERT INTO wikidata_labels (id, language, label) VALUES ($1, $2, $3)', [id, language, text]);

beforeAll(async () => {
  await wipe();
  await claim(PERIGUEUX, 'P757', 'P1', { json: '99868-001' });
  await claim(PERIGUEUX, 'P757', 'P2', { json: '99162' });
  await claim(PERIGUEUX, 'P1435', 'P3', {
    item: 'Q43113623', qualifiers: { P361: [ROUTES], P1448: [{ text: 'Cathédrale Saint-Front', language: 'fr' }] },
  });
  await point(PERIGUEUX, 'P4', 45.1836, 0.7228);
  await label(PERIGUEUX, 'Périgueux Cathedral');
  await claim(DEPRECATED, 'P757', 'D1', { json: '99868-099', rank: -1 });
  await point(DEPRECATED, 'D2', 44, 1);
  await claim(VEZELAY, 'P1435', 'V1', { item: 'Q43113623', qualifiers: { P361: [ROUTES] } });
  await point(VEZELAY, 'V2', 47.4661, 3.7483);
  await label(VEZELAY, 'Vézelay Abbey');
  await claim(TOLOSANA, 'P361', 'T1', { item: ROUTES });
  await label(TOLOSANA, 'Via Tolosana');
  for (const [item, id, ended] of [[CEMETERY, 'C', false], [MEMORIAL, 'M', true]] as const) {
    await claim(item, 'P361', `${id}1`, { item: WAR });
    await claim(item, 'P1435', `${id}2`, { item: 'Q9259', qualifiers: { P217: ['FL08'] } });
    if (ended) {
      await claim(item, 'P1435', `${id}3`, {
        item: 'Q9259', qualifiers: { P217: ['FL99'], P582: [{ time: '+2020-01-01T00:00:00Z' }] },
      });
    }
  }
  await point(CEMETERY, 'C4', 50.8873, 2.9997);
  await point(MEMORIAL, 'M4', 50.8870, 3.0000);
  await label(CEMETERY, 'Tyne Cot Cemetery');
  await label(MEMORIAL, 'Tyne Cot Memorial');
  await claim(LANGEMARK, 'P361', 'L1', { item: WAR });
  await claim(LANGEMARK, 'P1435', 'L2', { item: 'Q43113623', qualifiers: { P217: ['FL06'] } });
  await point(LANGEMARK, 'L3', 50.9214, 2.9178);
  await label(LANGEMARK, 'Deutscher Soldatenfriedhof Langemark', 'de');
});

afterAll(async () => {
  await wipe();
  await pool.end();
});

describe("the items naming a site the List gives no component list, from the subset (#3078)", () => {
  it("reads a site's component ids and its designations naming it, with their names and points", async () => {
    const reads = await subsetSiteComponents('99868', [ROUTES]);
    const byItem = new Map(reads.map(read => [read.item, read]));
    expect(byItem.get(PERIGUEUX)).toMatchObject({
      whcIds: expect.arrayContaining(['99868-001']), designated: true, label: 'Périgueux Cathedral',
      officialNames: ['Cathédrale Saint-Front'], coordinates: ['Point(0.7228 45.1836)'],
    });
    expect(byItem.get(VEZELAY)).toMatchObject({ whcIds: [], codes: [], designated: true });
    expect(byItem.get(TOLOSANA)).toMatchObject({ designated: false, partOf: true });
    expect(byItem.has(DEPRECATED)).toBe(false);

    const { lines, unlined } = siteComponentLines('99868', reads);
    expect(lines).toEqual([
      expect.objectContaining({ ref: '99868-001', name: 'Périgueux Cathedral', item: PERIGUEUX }),
      expect.objectContaining({ ref: `99868-${VEZELAY}`, name: 'Vézelay Abbey', item: VEZELAY }),
    ]);
    expect(unlined.map(one => [one.item, one.why])).toEqual([[TOLOSANA, 'part-of-only']]);
  });

  it("reads the inventory codes of a site's parts, an ended designation's not, and the part-of designation's too", async () => {
    const reads = await subsetSiteComponents('991567', [WAR]);
    const byItem = new Map(reads.map(read => [read.item, read]));
    expect(byItem.get(CEMETERY)).toMatchObject({ codes: ['FL08'], designated: true, partOf: true });
    expect(byItem.get(MEMORIAL)).toMatchObject({ codes: ['FL08'] });
    // No English label: the chain's German one is read apart, for a name after the official one.
    expect(byItem.get(LANGEMARK)).toMatchObject({
      codes: ['FL06'], designated: true, label: null, otherLabel: 'Deutscher Soldatenfriedhof Langemark',
    });
    expect(byItem.get(CEMETERY)).toMatchObject({ label: 'Tyne Cot Cemetery', otherLabel: 'Tyne Cot Cemetery' });

    const { lines } = siteComponentLines('991567', reads);
    expect(lines.map(line => [line.ref, line.items, line.item])).toEqual([
      ['991567-FL06', [LANGEMARK], LANGEMARK],
      ['991567-FL08', [CEMETERY, MEMORIAL], null],
    ]);
  });
});
