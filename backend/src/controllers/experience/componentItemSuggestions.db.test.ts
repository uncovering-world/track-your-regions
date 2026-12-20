import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Jev's judgement of a site's candidate component items (#1272), against
 * PostgreSQL, with Jev itself stood in for: the Dacian frontier's Bologa with
 * two candidates and Buciumi with one, Jev calling the forts the components
 * and the tower another place. Asked once per candidate as it stands, in one
 * call for the card, kept while the candidate stands, asked again once the
 * finder proposes it with other measures; and what curators then answered is
 * compared with it.
 */

vi.mock('../../services/jev/jevClient.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/jev/jevClient.js')>()),
  jevConfigured: () => true,
  askJevChoices: vi.fn(),
}));
// The curator is in scope for the site: the real resolver would read grants
// this fixture does not make.
vi.mock('./componentItemController.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./componentItemController.js')>()),
  componentItemsScope: vi.fn(async () => ({ permitted: true, logRegionId: null, found: true })),
}));

import { pool } from '../../db/index.js';
import { askJevChoices } from '../../services/jev/jevClient.js';
import { AISpendingLimitReached } from '../../services/ai/spendingLimit.js';
import { getJevUsage } from '../admin/jevUsageController.js';
import { answerComponentItemsUnderLock } from './componentItemController.js';
import { readOpenCandidates, suggestComponentItems } from './componentItemSuggestionController.js';
import { askedSql, COMPONENT_ITEM_QUESTION_VERSION } from './componentItemSuggestions.js';

const mockedAsk = askJevChoices as unknown as ReturnType<typeof vi.fn>;

const SITE = 9860;
/** A second site, so a pass over every site has more than one to stop before. */
const SECOND_SITE = 9861;
const CURATOR = '00000000-0000-4000-8000-000000009860';
const BOLOGA_FORT = 'Q98601';
const BOLOGA_TOWER = 'Q98602';
const BUCIUMI_FORT = 'Q98603';

let curatorId = 0;
let records: Record<string, number> = {};
let proposals: Record<string, number> = {};

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id IN (SELECT experience_id FROM source_records WHERE whole_id = $1)', [SECOND_SITE]);
  await pool.query('DELETE FROM experiences WHERE id = $1', [SECOND_SITE]);
  await pool.query('DELETE FROM experiences WHERE id IN (SELECT part_id FROM experience_parts WHERE whole_id = $1)', [SITE]);
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = $1', [SITE]);
  await pool.query('DELETE FROM experiences WHERE id = $1', [SITE]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [CURATOR]);
}

/**
 * A component of the site as its run leaves one: a part standing at its line,
 * with its record in the site under the line's reference (ADR-0198, ADR-0200).
 * Answers the record, which a confirmed item is written on.
 */
async function component(ref: string, name: string, lat: number, lon: number, ordinal: number, site = SITE): Promise<number> {
  const part = await pool.query<{ id: number }>(
    `INSERT INTO experiences (name, location) VALUES ($1, ST_SetSRID(ST_MakePoint($2, $3), 4326)) RETURNING id`,
    [name, lon, lat],
  );
  const record = await pool.query<{ id: number }>(
    `INSERT INTO source_records
       (experience_id, whole_id, source_id, external_id, curation_state, published_at,
        reported_name, reported_location, listing_ordinal, last_seen_at)
     VALUES ($1, $2, 10, $3, 'auto', NOW(), $4, ST_SetSRID(ST_MakePoint($5, $6), 4326), $7, NOW()) RETURNING id`,
    [part.rows[0].id, site, ref, name, lon, lat, ordinal],
  );
  return record.rows[0].id;
}

async function proposal(recordId: number, item: string, label: string, metres: number, similarity: number, exact: boolean): Promise<number> {
  const row = await pool.query<{ id: number }>(
    `INSERT INTO experience_component_item_proposals
            (record_id, wikidata_item, item_label, distance_m, name_similarity, exact, basis)
     VALUES ($1, $2, $3, $4, $5, $6, 'near') RETURNING id`,
    [recordId, item, label, metres, similarity, exact],
  );
  return row.rows[0].id;
}

/** The name a candidate's question goes by in the ask: its component's record and its item. */
const q = (name: string, item: string) => `r${records[name]}_${item}`;
const FORT = () => q('bologa', BOLOGA_FORT);
const TOWER = () => q('bologa', BOLOGA_TOWER);
const BUCIUMI = () => q('buciumi', BUCIUMI_FORT);

const ask = () => suggestComponentItems({ params: { id: SITE }, caller: { id: curatorId, role: 'curator' } as Express.User });

const stored = async () => (await pool.query<{ wikidata_item: string; judgement: string | null; input_tokens: number }>(
  `SELECT s.wikidata_item, s.judgement, s.input_tokens FROM experience_component_item_suggestions s
     JOIN source_records rec ON rec.id = s.record_id
    WHERE rec.whole_id = $1 ORDER BY s.id`, [SITE],
)).rows;

const jevSays = (answers: Record<string, { choice: string; confidence: number } | { refused: true }>) => ({
  answers: Object.fromEntries(Object.entries(answers).map(([id, a]) => [id, 'refused' in a ? a : { ...a, probabilities: {} }])),
  model: 'jev-1.13.0', inputTokens: 1000,
});

beforeEach(async () => {
  await clear();
  mockedAsk.mockReset();
  curatorId = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'curator') RETURNING id`, [CURATOR],
  )).rows[0].id;
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, 'Component judgement fixture', ST_SetSRID(ST_MakePoint(22.87, 46.88), 4326))`,
    [SITE],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, '9860', 'auto', NOW() FROM experience_sources s WHERE s.id = 1`,
    [SITE],
  );
  // Each component a part of the site, as the run leaves a serial site: a
  // confirmed item is its part's record's (ADR-0156, ADR-0200).
  records = {
    bologa: await component('9860-001', 'Bologa', 46.8853, 22.8752, 1),
    buciumi: await component('9860-002', 'Buciumi', 47.0383, 23.0581, 2),
  };
  proposals = {
    fort: await proposal(records.bologa, BOLOGA_FORT, 'Castrul Bologa', 20, 1, true),
    tower: await proposal(records.bologa, BOLOGA_TOWER, 'Turnul Bologa', 410, 0.52, false),
    buciumi: await proposal(records.buciumi, BUCIUMI_FORT, 'Castrul Buciumi', 35, 0.61, false),
  };
  mockedAsk.mockResolvedValue(jevSays({
    [FORT()]: { choice: 'same', confidence: 0.93 },
    [TOWER()]: { choice: 'other', confidence: 0.81 },
    [BUCIUMI()]: { choice: 'same', confidence: 0.88 },
  }));
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("Jev's judgement of a site's candidate component items (#1272)", () => {
  it('asks about every open candidate in one call, shares the cost out, and asks nothing the second time', async () => {
    const first = await ask();

    expect(mockedAsk).toHaveBeenCalledTimes(1);
    const [state, questions] = mockedAsk.mock.calls[0];
    // Placed in no region here, so no country is read (ADR-0232 decision 5).
    expect(state).toEqual({ site: 'Component judgement fixture', countries: [], kind: 'World Heritage Site' });
    expect(Object.keys(questions)).toEqual([FORT(), TOWER(), BUCIUMI()]);
    expect(questions[TOWER()].instructions).toContain('"Turnul Bologa" (Q98602)');
    expect(questions[TOWER()].instructions).toContain('stands 410 m from the point');
    expect(questions[TOWER()].criteria).toEqual(expect.objectContaining({ same: expect.any(String), other: expect.any(String) }));
    expect(first).toEqual({
      configured: true,
      suggestions: [
        { recordId: records.bologa, item: BOLOGA_FORT, judgement: 'same', confidence: 0.93 },
        { recordId: records.bologa, item: BOLOGA_TOWER, judgement: 'other', confidence: 0.81 },
        { recordId: records.buciumi, item: BUCIUMI_FORT, judgement: 'same', confidence: 0.88 },
      ],
    });
    // 1000 tokens over three questions: 334 for the first asked, 333 each for
    // the others. Read by item: one INSERT ... SELECT gives its rows no id order.
    expect(Object.fromEntries((await stored()).map(row => [row.wikidata_item, row.input_tokens])))
      .toEqual({ [BOLOGA_FORT]: 334, [BOLOGA_TOWER]: 333, [BUCIUMI_FORT]: 333 });

    const second = await ask();
    expect(mockedAsk).toHaveBeenCalledTimes(1);
    expect(second.suggestions).toEqual(first.suggestions);
  });

  it("asks in the pass about the open candidates no reading answers, and the card then asks nothing (#1408)", async () => {
    const running = { isCancelled: () => false };
    expect(await readOpenCandidates(SITE, { isCancelled: () => true })).toEqual({ read: 0, sites: 0, left: 3, kept: 0 });
    expect(mockedAsk).not.toHaveBeenCalled();

    expect(await readOpenCandidates(SITE, running)).toEqual({ read: 3, sites: 1, left: 0, kept: 0 });
    expect(mockedAsk).toHaveBeenCalledTimes(1);
    expect(Object.keys(mockedAsk.mock.calls[0][1])).toEqual([FORT(), TOWER(), BUCIUMI()]);

    // Read already: neither a second pass nor the card asks again, and the pass says the answers were kept (#3138).
    expect(await readOpenCandidates(SITE, running)).toEqual({ read: 0, sites: 0, left: 0, kept: 3 });
    expect((await ask()).suggestions).toHaveLength(3);
    expect(mockedAsk).toHaveBeenCalledTimes(1);
  });

  it('asks the pass again about every candidate whose reading answered the previous wording of the question (#3179)', async () => {
    // Each candidate read under the question as it stands, save its version: the readings a pass
    // kept before the question was worded anew.
    await pool.query(
      `INSERT INTO experience_component_item_suggestions
              (record_id, wikidata_item, asked, judgement, confidence, probabilities, model, input_tokens)
       SELECT p.record_id, p.wikidata_item, jsonb_set(${askedSql('p')}, '{question}', to_jsonb($2::int)),
              'other', 0.95, '{}', 'jev-1.16.0', 300
         FROM experience_component_item_proposals p WHERE p.id = ANY($1::int[])`,
      [[proposals.fort, proposals.tower, proposals.buciumi], COMPONENT_ITEM_QUESTION_VERSION - 1],
    );

    const read = await readOpenCandidates(SITE, { isCancelled: () => false });

    expect(read).toEqual({ read: 3, sites: 1, left: 0, kept: 0 });
    expect(Object.keys(mockedAsk.mock.calls[0][1])).toEqual([FORT(), TOWER(), BUCIUMI()]);
    const versions = await pool.query<{ question: number; judgement: string }>(
      `SELECT (s.asked->>'question')::int AS question, s.judgement FROM experience_component_item_suggestions s
         JOIN source_records rec ON rec.id = s.record_id WHERE rec.whole_id = $1 ORDER BY s.id`, [SITE],
    );
    // The old readings stay as the calls they were; the new ones answer the question as it stands.
    expect(versions.rows.map(row => row.question)).toEqual([
      ...Array(3).fill(COMPONENT_ITEM_QUESTION_VERSION - 1), ...Array(3).fill(COMPONENT_ITEM_QUESTION_VERSION),
    ]);
    expect((await ask()).suggestions).toContainEqual({ recordId: records.bologa, item: BOLOGA_FORT, judgement: 'same', confidence: 0.93 });
    expect(mockedAsk).toHaveBeenCalledTimes(1);
  });

  it("asks a run's step only about the component records it names (#3138)", async () => {
    const read = await readOpenCandidates(undefined, { isCancelled: () => false }, [records.buciumi]);

    expect(Object.keys(mockedAsk.mock.calls[0][1])).toEqual([BUCIUMI()]);
    expect(read).toEqual({ read: 1, sites: 1, left: 0, kept: 0 });
  });

  it('asks a search of one site only about its own records of a component that holds a kind of its own', async () => {
    // Bologa holds a kind of its own and is also a component of a second site, with a candidate there.
    const bologa = (await pool.query<{ id: number }>('SELECT experience_id AS id FROM source_records WHERE id = $1', [records.bologa])).rows[0].id;
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, 'Q98609', 'auto', NOW() FROM experience_sources s WHERE s.id = 4`,
      [bologa],
    );
    await pool.query(`INSERT INTO experiences (id, name) VALUES ($1, 'Second component fixture')`, [SECOND_SITE]);
    const elsewhere = (await pool.query<{ id: number }>(
      `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, curation_state, published_at, reported_name, last_seen_at)
       VALUES ($1, $2, 10, '9861-001', 'auto', NOW(), 'Bologa', NOW()) RETURNING id`,
      [bologa, SECOND_SITE],
    )).rows[0].id;
    await proposal(elsewhere, 'Q98604', 'Castrul Bologa II', 30, 0.9, false);
    mockedAsk.mockImplementation(async (_state: unknown, questions: Record<string, unknown>) => jevSays(
      Object.fromEntries(Object.keys(questions).map(name => [name, { choice: 'same', confidence: 0.9 }])),
    ));

    const read = await readOpenCandidates(SITE, { isCancelled: () => false });

    const asked = (await pool.query<{ record_id: number }>('SELECT DISTINCT record_id FROM experience_component_item_suggestions WHERE record_id = ANY($1::int[])', [[records.bologa, records.buciumi, elsewhere]])).rows.map(row => row.record_id);
    expect(asked.sort()).toEqual([records.bologa, records.buciumi].sort());
    expect(read).toEqual({ read: 3, sites: 2, left: 0, kept: 0 });
  });

  it('counts nothing read when the call fails, and stops at the AI spending limit (#1408)', async () => {
    const running = { isCancelled: () => false };
    mockedAsk.mockRejectedValueOnce(new Error('Jev did not answer'));
    expect(await readOpenCandidates(SITE, running)).toEqual({ read: 0, sites: 0, left: 3, kept: 0 });
    expect(await stored()).toEqual([]);
  });

  it('stops a pass over every site at the AI spending limit\'s first refusal (#1408)', async () => {
    await pool.query(
      `INSERT INTO experiences (id, name, location) VALUES ($1, 'Second fixture site', ST_SetSRID(ST_MakePoint(23, 47), 4326))`,
      [SECOND_SITE],
    );
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, '9861', 'auto', NOW() FROM experience_sources s WHERE s.id = 1`,
      [SECOND_SITE],
    );
    await proposal(await component('9861-001', 'Gherla', 47.03, 23.91, 1, SECOND_SITE), 'Q98611', 'Castrul Gherla', 40, 0.7, false);
    mockedAsk.mockReset();
    mockedAsk.mockRejectedValue(new AISpendingLimitReached('month'));

    const readings = await readOpenCandidates(undefined, { isCancelled: () => false });

    // Two sites at least are unread; the first refusal ends the pass.
    expect(mockedAsk).toHaveBeenCalledTimes(1);
    expect(readings).toMatchObject({ read: 0, sites: 0 });
    expect(readings.left).toBeGreaterThanOrEqual(4);
  });

  it('records an answer it refused with no judgement, shows none, and does not ask about that candidate again', async () => {
    mockedAsk.mockResolvedValue(jevSays({
      [FORT()]: { choice: 'same', confidence: 0.93 },
      [TOWER()]: { refused: true },
      [BUCIUMI()]: { choice: 'same', confidence: 0.88 },
    }));

    const first = await ask();
    expect(first.suggestions.map(s => s.item)).toEqual([BOLOGA_FORT, BUCIUMI_FORT]);
    expect((await stored()).find(row => row.wikidata_item === BOLOGA_TOWER)).toMatchObject({ judgement: null });

    await ask();
    expect(mockedAsk).toHaveBeenCalledTimes(1);
  });

  it('asks again about a candidate the finder proposed with other measures, and not about the rest', async () => {
    await ask();
    // The next pass found the tower 30 m closer.
    await pool.query('UPDATE experience_component_item_proposals SET distance_m = 380 WHERE id = $1', [proposals.tower]);
    mockedAsk.mockResolvedValue(jevSays({ [TOWER()]: { choice: 'other', confidence: 0.85 } }));

    const again = await ask();

    expect(mockedAsk).toHaveBeenCalledTimes(2);
    expect(Object.keys(mockedAsk.mock.calls[1][1])).toEqual([TOWER()]);
    expect(again.suggestions).toContainEqual({ recordId: records.bologa, item: BOLOGA_TOWER, judgement: 'other', confidence: 0.85 });
    expect(again.suggestions).toContainEqual({ recordId: records.bologa, item: BOLOGA_FORT, judgement: 'same', confidence: 0.93 });
  });

  it('asks again about a candidate once another item is found to carry its reference, and tells Jev which', async () => {
    await ask();
    // The next pass found a second item carrying the fort's reference (#1944).
    await pool.query(
      `UPDATE experience_component_item_proposals
          SET reference_carriers = '[{"item": "Q987001", "label": "Castrul Bologa"}]',
              evidence = '{"description": null, "names": [], "kinds": [], "partOf": [], "designations": [], "locatedIn": [],
                           "references": ["9860-001"], "carriesReference": true, "carriersFor": "9860-001"}'
        WHERE id = $1`,
      [proposals.fort],
    );
    mockedAsk.mockResolvedValue(jevSays({ [FORT()]: { choice: 'unsure', confidence: 0.6 } }));

    await ask();

    expect(mockedAsk).toHaveBeenCalledTimes(2);
    const asked = mockedAsk.mock.calls[1][1] as Record<string, { instructions: string }>;
    expect(Object.keys(asked)).toEqual([FORT()]);
    expect(asked[FORT()].instructions).toContain('Wikidata also gives this component\'s reference 9860-001 to "Castrul Bologa" (Q987001)');
  });

  it("asks again about a component renamed or moved, keeps the old answers as the calls they were, and asks nothing of the other component", async () => {
    await ask();
    // The list renamed Bologa's component and moved its point: both of its
    // candidates are questions about another component now.
    await pool.query(
      `UPDATE experiences SET name = 'Bologa - Castrul roman', location = ST_SetSRID(ST_MakePoint(22.8760, 46.8858), 4326)
        WHERE id = (SELECT experience_id FROM source_records WHERE id = $1)`,
      [records.bologa],
    );
    mockedAsk.mockResolvedValue(jevSays({
      [FORT()]: { choice: 'same', confidence: 0.95 },
      [TOWER()]: { choice: 'other', confidence: 0.9 },
    }));

    const again = await ask();

    expect(mockedAsk).toHaveBeenCalledTimes(2);
    expect(Object.keys(mockedAsk.mock.calls[1][1])).toEqual([FORT(), TOWER()]);
    expect(mockedAsk.mock.calls[1][1][FORT()].instructions).toContain('"Bologa - Castrul roman"');
    expect(again.suggestions).toContainEqual({ recordId: records.bologa, item: BOLOGA_FORT, judgement: 'same', confidence: 0.95 });
    // Every call stays recorded, the first one's answers included, so the usage count still holds what was paid.
    expect((await stored()).map(row => row.wikidata_item).sort())
      .toEqual([BOLOGA_FORT, BOLOGA_FORT, BOLOGA_TOWER, BOLOGA_TOWER, BUCIUMI_FORT].sort());
  });

  it('keeps an answer under the question it was built from when the component is renamed while Jev answers', async () => {
    mockedAsk.mockImplementation(async () => {
      // The list renames Bologa's component while the call is out.
      await pool.query(
        "UPDATE experiences SET name = 'Bologa - Castrul roman' WHERE id = (SELECT experience_id FROM source_records WHERE id = $1)",
        [records.bologa],
      );
      return jevSays({
        [FORT()]: { choice: 'same', confidence: 0.93 },
        [TOWER()]: { choice: 'other', confidence: 0.81 },
        [BUCIUMI()]: { choice: 'same', confidence: 0.88 },
      });
    });
    await ask();
    mockedAsk.mockResolvedValue(jevSays({
      [FORT()]: { choice: 'same', confidence: 0.97 },
      [TOWER()]: { choice: 'other', confidence: 0.9 },
    }));

    const again = await ask();

    // The answers to the old name stand for the old question only: Bologa's are asked again, Buciumi's are not.
    expect(Object.keys(mockedAsk.mock.calls[1][1])).toEqual([FORT(), TOWER()]);
    expect(again.suggestions).toContainEqual({ recordId: records.bologa, item: BOLOGA_FORT, judgement: 'same', confidence: 0.97 });
  });

  it('does not take an answer to an older wording of the question for the current one', async () => {
    // An answer recorded before the question was given its version: the
    // candidate's own measures only, which no current question matches.
    await pool.query(
      `INSERT INTO experience_component_item_suggestions
              (record_id, wikidata_item, asked, judgement, confidence, probabilities, model, input_tokens)
       SELECT p.record_id, p.wikidata_item,
              jsonb_build_object('label', p.item_label, 'distanceM', p.distance_m, 'similarity', p.name_similarity, 'basis', p.basis),
              'other', 0.7, '{}', 'jev-1.12.0', 300
         FROM experience_component_item_proposals p WHERE p.id = $1`,
      [proposals.fort],
    );

    const first = await ask();

    expect(Object.keys(mockedAsk.mock.calls[0][1])).toEqual([FORT(), TOWER(), BUCIUMI()]);
    expect(first.suggestions).toContainEqual({ recordId: records.bologa, item: BOLOGA_FORT, judgement: 'same', confidence: 0.93 });
  });

  it('leaves the candidates without a judgement when the call fails, and asks again next time', async () => {
    mockedAsk.mockRejectedValueOnce(new Error('Jev answered 503'));
    expect((await ask()).suggestions).toEqual([]);
    expect(await stored()).toEqual([]);

    const again = await ask();
    expect(mockedAsk).toHaveBeenCalledTimes(2);
    expect(again.suggestions).toHaveLength(3);
  });

  it("counts what it cost and whether the curators' answers took what it suggested", async () => {
    await ask();
    await answerComponentItemsUnderLock(SITE, curatorId, null, [
      { recordId: records.bologa, item: BOLOGA_FORT, answer: 'accepted' },
      { recordId: records.buciumi, item: BUCIUMI_FORT, answer: 'refused' },
    ], new Map());

    const usage = await getJevUsage();
    const items = usage.byQuestion.find(q => q.question === 'componentItems')!;
    // The fort confirmed as Jev said; Buciumi turned down against Jev's word;
    // the tower, cleared as moot by the fort's confirmation, was never answered.
    expect(items).toMatchObject({ calls: 3, inputTokens: 1000, compared: 2, agreed: 1 });
    expect(usage.calls).toBeGreaterThanOrEqual(3);
    expect(usage.usd).toBeCloseTo(usage.inputTokens * 0.042 / 1_000_000, 6);
  });
});
