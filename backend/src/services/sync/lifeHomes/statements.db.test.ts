/**
 * Where the listed people's own statements say they lived (ADR-0293 decision
 * 2), read from the subset, and asked live only of whom it was built without.
 * The statements are Van Gogh's of the dump of 2026-12-14, cut short; the
 * Auberge Ravoux is where he died, and Arles is a town.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { pool } from '../../../db/index.js';
import { buildingsOfLives } from './statements.js';

const [GOGH, GAGARIN, KLUSHINO, INN, INN_CLASS, ARLES, TOWN] = ['Q5582', 'Q7327', 'Q99768001', 'Q99768002', 'Q99768003', 'Q48292', 'Q99768004'];
const BUILDING = 'Q41176';

const run = { sparql: vi.fn(), phase: vi.fn(), step: vi.fn(async () => undefined) };

const clear = () => pool.query('TRUNCATE wikidata_entities, wikidata_claims, wikidata_class_closure');
const keep = (id: string, claims: object) => pool.query('INSERT INTO wikidata_entities (id, sitelink_count, entity) VALUES ($1, 1, $2)',
  [id, JSON.stringify({ id, labels: {}, descriptions: {}, claims, sitelinks: {} })]);

beforeEach(async () => {
  vi.resetAllMocks();
  await clear();
  for (const [item, type] of [[INN, INN_CLASS], [KLUSHINO, INN_CLASS], [ARLES, TOWN]]) {
    await pool.query(
      `INSERT INTO wikidata_claims (subject, property, statement_id, rank, value_item, value)
       VALUES ($1, 'P31', $1 || '$a', 0, $2, NULL), ($1, 'P625', $1 || '$b', 0, NULL, $3)`,
      [item, type, JSON.stringify({ latitude: 49.07, longitude: 2.17, globe: 'http://www.wikidata.org/entity/Q2' })],
    );
  }
  await pool.query('INSERT INTO wikidata_class_closure (class, ancestor) VALUES ($1, $2), ($3, $3)', [INN_CLASS, BUILDING, TOWN]);
  await keep(GOGH, {
    P20: [{ id: 'Q5582$inn', rank: 'preferred', value: INN }, { id: 'Q5582$old', rank: 'deprecated', value: KLUSHINO }],
    P551: [{ id: 'Q5582$arles', value: ARLES }, { id: 'Q5582$unknown', value: { somevalue: true } }],
    P69: [{ id: 'Q5582$school', value: INN }],
  });
});
afterAll(async () => {
  await clear();
  await pool.end();
});

describe('buildingsOfLives', () => {
  it('reads a kept person from the subset, and asks the live service nothing', async () => {
    expect(await buildingsOfLives(run, [GOGH])).toEqual(new Map([[INN, [{ person: GOGH, act: 'died', statement: 'Q5582$inn' }]]]));
    expect(run.sparql).not.toHaveBeenCalled();
  });

  it('asks live only of a person the subset was built without', async () => {
    run.sparql.mockResolvedValue([{
      person: { value: `http://www.wikidata.org/entity/${GAGARIN}` }, property: { value: 'P19' },
      statement: { value: 'http://www.wikidata.org/entity/statement/Q7327-house' }, place: { value: `http://www.wikidata.org/entity/${KLUSHINO}` },
    }]);
    const buildings = await buildingsOfLives(run, [GOGH, GAGARIN]);
    expect(run.sparql).toHaveBeenCalledTimes(1);
    expect(run.sparql.mock.calls[0][0]).toContain(`{ wd:${GAGARIN} }`);
    expect([...buildings.keys()].sort()).toEqual([KLUSHINO, INN]);
    expect(buildings.get(KLUSHINO)).toEqual([{ person: GAGARIN, act: 'born', statement: 'Q7327$house' }]);
  });

  it('takes a building one can stand in front of, and no resort, port or station', async () => {
    const [RESORT, STATION, HOTEL, SETTLEMENT] = ['Q875157', 'Q12819564', 'Q27686', 'Q486972'];
    // Wikidata's own classes, whose closure counts a seaside resort, a port and a railway station among buildings.
    const classes: Array<[type: string, ancestors: string[]]> = [
      ['Q1021711', [BUILDING, RESORT, SETTLEMENT]], ['Q44782', [BUILDING, STATION]], ['Q55488', [BUILDING, STATION]], ['Q484170', [SETTLEMENT]],
      ['Q27686', [BUILDING, HOTEL]], ['Q2880255', [BUILDING, RESORT, HOTEL]], ['Q16560', [BUILDING]], ['Q751876', [BUILDING]], ['Q64578911', [BUILDING]],
      ['Q91315817', [BUILDING, SETTLEMENT]],
    ];
    const [EASTBOURNE, SAINT_TROPEZ, TORRE_DEL_LAGO] = ['Q208262', 'Q1813', 'Q3971151'];
    const [RITZ, RESORT_HOTEL, WINTER_PALACE, LEDNICE_CASTLE, CHARITE, VALPARAISO, PALACE_AT_THE_SEA] =
      ['Q656054', 'Q99768011', 'Q182147', 'Q370990', 'Q1643043', 'Q1776217', 'Q99768012'];
    const places: Array<[item: string, types: string[]]> = [
      [EASTBOURNE, ['Q1021711']], [SAINT_TROPEZ, ['Q44782', 'Q484170']], [TORRE_DEL_LAGO, ['Q55488']],
      [RITZ, ['Q27686']], [RESORT_HOTEL, ['Q2880255']], [WINTER_PALACE, ['Q16560']], [LEDNICE_CASTLE, ['Q751876']], [CHARITE, ['Q64578911']],
      [VALPARAISO, ['Q91315817', 'Q484170']], [PALACE_AT_THE_SEA, ['Q1021711', 'Q16560']],
    ];
    for (const [type, ancestors] of classes) {
      await pool.query('INSERT INTO wikidata_class_closure (class, ancestor) SELECT $1, unnest($2::text[])', [type, ancestors]);
    }
    const point = JSON.stringify({ latitude: 50.77, longitude: 0.28, globe: 'http://www.wikidata.org/entity/Q2' });
    for (const [item, types] of places) {
      await pool.query(
        `INSERT INTO wikidata_claims (subject, property, statement_id, rank, value_item, value)
         SELECT $1, 'P31', $1 || '$' || type, 0, type, NULL FROM unnest($2::text[]) AS type
         UNION ALL SELECT $1, 'P625', $1 || '$p', 0, NULL, $3::jsonb`, [item, types, point],
      );
    }
    await keep(GAGARIN, { P551: places.map(([item]) => ({ id: `${GAGARIN}$${item}`, value: item })) });
    expect([...(await buildingsOfLives(run, [GAGARIN])).keys()].sort())
      .toEqual([RITZ, RESORT_HOTEL, WINTER_PALACE, LEDNICE_CASTLE, CHARITE, VALPARAISO, PALACE_AT_THE_SEA].sort());
  });

  it('counts a kept person with no such statement as read', async () => {
    await keep(GAGARIN, {});
    expect((await buildingsOfLives(run, [GAGARIN])).size).toBe(0);
    expect(run.sparql).not.toHaveBeenCalled();
  });
});
