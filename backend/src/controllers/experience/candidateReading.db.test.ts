import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * One reading of a candidate item on both cards that ask about it (#2188,
 * ADR-0087 decision 4), against PostgreSQL, with Jev itself stood in for.
 * The fixture is the pair the issue found read twice: Kalkalpen – Urlach, a
 * component the list places only to the whole minute, and Q64606197, the item
 * the finder proposes for it 700 m off, so the item is a candidate on the
 * component-items card and a hint on the *Where is it?* card. Whichever card
 * opens first asks Jev; the other reads that reading and asks nothing; where
 * both cards hold one, both show the component-items card's. AI Settings
 * compares each curator's answer with the reading the card showed.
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
import { lockExperience } from '../../db/experienceWriter.js';
import { askJevChoices } from '../../services/jev/jevClient.js';
import { getJevUsage } from '../admin/jevUsageController.js';
import { answerComponentItemsUnderLock } from './componentItemController.js';
import { readOpenCandidates, suggestComponentItems } from './componentItemSuggestionController.js';
import { askedSql, COMPONENT_ITEM_QUESTION_VERSION, recordComponentItemSuggestions } from './componentItemSuggestions.js';
import { suggestPointHints } from './pointHintSuggestionController.js';
import { answerSureReadings } from './sureReadings.js';

const mockedAsk = askJevChoices as unknown as ReturnType<typeof vi.fn>;

const SITE = 9869;
const CURATOR = '00000000-0000-4000-8000-000000009869';
const ITEM = 'Q64606197';
// Listed to the whole minute; the item stands some 700 m north-east.
const LISTED = { lat: 47.75, lon: 14.466667 };
const ITEM_AT = { lat: 47.7556, lon: 14.472 };

let curatorId = 0;
let recordId = 0;
let partId = 0;

async function clear(): Promise<void> {
  await pool.query(
    'DELETE FROM experiences WHERE id = $1 OR id IN (SELECT experience_id FROM source_records WHERE whole_id = $1)', [SITE],
  );
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = $1', [SITE]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [CURATOR]);
}

const caller = () => ({ id: curatorId, role: 'curator' } as Express.User);
const askItems = () => suggestComponentItems({ params: { id: SITE }, caller: caller() });
const askHints = () => suggestPointHints({ params: { id: SITE }, caller: caller() });

const jevSays = (answers: Record<string, { choice: string; confidence: number }>) => ({
  answers: Object.fromEntries(Object.entries(answers).map(([id, a]) => [id, { ...a, probabilities: {} }])),
  model: 'jev-1.13.0', inputTokens: 400,
});
/** The component-items card's name for the pair's question; the *Where is it?* card's is `h0`. */
const itemQuestion = () => `r${recordId}_${ITEM}`;

const rowsIn = async (table: 'experience_component_item_suggestions' | 'experience_point_hint_suggestions') =>
  Number((await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table} WHERE record_id = $1`, [recordId])).rows[0].n);

const usageOf = async (question: 'componentItems' | 'pointHints') =>
  (await getJevUsage()).byQuestion.find(q => q.question === question)!;

beforeEach(async () => {
  await clear();
  mockedAsk.mockReset();
  curatorId = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'curator') RETURNING id`, [CURATOR],
  )).rows[0].id;
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, 'Beech forests fixture', ST_SetSRID(ST_MakePoint(14.4, 47.7), 4326))`,
    [SITE],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, '9869', 'auto', NOW() FROM experience_sources s WHERE s.id = 1`,
    [SITE],
  );
  // The component as the run leaves it: a part standing at its line, the
  // line's coordinate rough (ADR-0198, ADR-0200).
  partId = (await pool.query<{ id: number }>(
    `INSERT INTO experiences (name, location) VALUES ('Kalkalpen – Urlach', ST_SetSRID(ST_MakePoint($1, $2), 4326)) RETURNING id`,
    [LISTED.lon, LISTED.lat],
  )).rows[0].id;
  recordId = (await pool.query<{ id: number }>(
    `INSERT INTO source_records
       (experience_id, whole_id, source_id, external_id, curation_state, published_at,
        reported_name, reported_location, reported_location_rough, listing_ordinal, last_seen_at)
     VALUES ($1, $2, 10, '9869-001', 'auto', NOW(), 'Kalkalpen – Urlach', ST_SetSRID(ST_MakePoint($3, $4), 4326),
             'whole-minute', 1, NOW()) RETURNING id`,
    [partId, SITE, LISTED.lon, LISTED.lat],
  )).rows[0].id;
  await pool.query(
    `INSERT INTO experience_component_item_proposals
            (record_id, wikidata_item, item_label, distance_m, name_similarity, exact, basis, item_location)
     VALUES ($1, $2, 'Urlach', 700, 0.4, false, 'part_of', ST_SetSRID(ST_MakePoint($3, $4), 4326))`,
    [recordId, ITEM, ITEM_AT.lon, ITEM_AT.lat],
  );
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('one reading of a candidate item on both cards (#2188)', () => {
  it("leaves a candidate whose only reading is the Where card's to a curator, however sure (ADR-0264)", async () => {
    // The hint question asks where the component stands and has no part or
    // whole to answer with: the line was measured on the component-items one.
    mockedAsk.mockResolvedValue(jevSays({ h0: { choice: 'same', confidence: 0.97 } }));
    await askHints();

    const readContents = async (items: readonly string[]) => new Map(items.map(item => [
      item, { imageUrl: null, credit: null, description: null, articleUrl: null, websiteUrl: null },
    ]));
    expect(await answerSureReadings(SITE, { readContents })).toEqual({ accepted: 0, refused: 0, sites: 0, leftForNextPass: 0 });

    // The component-items card would show the hint's reading and ask nothing,
    // so its own reading is stored as a search pass would store it.
    await pool.query(
      `INSERT INTO experience_component_item_suggestions
              (record_id, wikidata_item, asked, judgement, confidence, probabilities, model)
       SELECT p.record_id, p.wikidata_item, ${askedSql('p')}, 'same', 0.95, '{}'::jsonb, 'jev-1.14.0'
         FROM experience_component_item_proposals p WHERE p.record_id = $1`,
      [recordId],
    );
    expect(await answerSureReadings(SITE, { readContents })).toEqual({ accepted: 1, refused: 0, sites: 1, leftForNextPass: 0 });
  });

  it("shows the component-items card's reading on the Where card, and asks Jev nothing more", async () => {
    mockedAsk.mockResolvedValue(jevSays({ [itemQuestion()]: { choice: 'same', confidence: 0.82 } }));
    await askItems();
    expect(mockedAsk).toHaveBeenCalledTimes(1);

    const where = await askHints();

    expect(mockedAsk).toHaveBeenCalledTimes(1);
    expect(where).toEqual({
      configured: true,
      suggestions: [{ recordId, source: 'candidate', ref: ITEM, judgement: 'same', confidence: 0.82 }],
    });
    expect(await rowsIn('experience_point_hint_suggestions')).toBe(0);
  });

  it("shows the Where card's reading on the component-items card where it has none, and asks Jev nothing more", async () => {
    mockedAsk.mockResolvedValue(jevSays({ h0: { choice: 'same', confidence: 0.38 } }));
    await askHints();
    expect(mockedAsk).toHaveBeenCalledTimes(1);

    const items = await askItems();

    expect(mockedAsk).toHaveBeenCalledTimes(1);
    expect(items).toEqual({
      configured: true,
      suggestions: [{ recordId, item: ITEM, judgement: 'same', confidence: 0.38 }],
    });
    expect(await rowsIn('experience_component_item_suggestions')).toBe(0);

    // The curator confirms the candidate beside that reading: AI Settings
    // compares the answer with it.
    const before = await usageOf('componentItems');
    await answerComponentItemsUnderLock(SITE, curatorId, null, [{ recordId, item: ITEM, answer: 'accepted' }], new Map());
    const after = await usageOf('componentItems');
    expect({ calls: after.calls - before.calls, compared: after.compared - before.compared, agreed: after.agreed - before.agreed })
      .toEqual({ calls: 0, compared: 1, agreed: 1 });
  });

  it("shows the component-items card's reading on both where each card holds one of its own", async () => {
    // Asked on each card before the two read one pair alike, as Kalkalpen –
    // Urlach was: 38 % on the Where card, 82 % on the component-items card.
    mockedAsk.mockResolvedValue(jevSays({ h0: { choice: 'same', confidence: 0.38 } }));
    await askHints();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const locked = await lockExperience(client, SITE);
      const asked = (await client.query<{ asked: unknown }>(
        `SELECT ${askedSql('p')} AS asked FROM experience_component_item_proposals p WHERE p.record_id = $1 AND p.wikidata_item = $2`,
        [recordId, ITEM],
      )).rows[0].asked;
      await recordComponentItemSuggestions(client, locked!.lock, 'jev-1.13.0', [
        { recordId, item: ITEM, judgement: 'same', confidence: 0.82, probabilities: {}, inputTokens: 300, asked },
      ]);
      await client.query('COMMIT');
    } finally {
      client.release();
    }

    expect((await askHints()).suggestions).toEqual([{ recordId, source: 'candidate', ref: ITEM, judgement: 'same', confidence: 0.82 }]);
    expect((await askItems()).suggestions).toEqual([{ recordId, item: ITEM, judgement: 'same', confidence: 0.82 }]);
    expect(mockedAsk).toHaveBeenCalledTimes(1);

    // The curator moves the component to the hint: the Where card showed the
    // component-items reading there, so its own older one is compared with nothing.
    const before = await usageOf('pointHints');
    await pool.query(
      `UPDATE experiences SET location = ST_SetSRID(ST_MakePoint($2, $3), 4326), curated_fields = '{location}' WHERE id = $1`,
      [partId, ITEM_AT.lon, ITEM_AT.lat],
    );
    expect((await usageOf('pointHints')).compared).toBe(before.compared);
  });

  it('still compares an answer with the reading the card showed beside it after the component is renamed', async () => {
    const before = await usageOf('componentItems');
    mockedAsk.mockResolvedValue(jevSays({ [itemQuestion()]: { choice: 'same', confidence: 0.82 } }));
    await askItems();
    await answerComponentItemsUnderLock(SITE, curatorId, null, [{ recordId, item: ITEM, answer: 'accepted' }], new Map());

    // The list renames the component after the answer: the question it was
    // given beside is no longer the one the candidate would be asked now.
    await pool.query("UPDATE experiences SET name = name || ' - castle' WHERE id = $1", [partId]);

    const after = await usageOf('componentItems');
    expect({ calls: after.calls - before.calls, compared: after.compared - before.compared, agreed: after.agreed - before.agreed })
      .toEqual({ calls: 1, compared: 1, agreed: 1 });
  });

  it("does not show the Where card's reading for the component-items question once the component is renamed", async () => {
    mockedAsk.mockResolvedValue(jevSays({ h0: { choice: 'same', confidence: 0.38 } }));
    await askHints();
    await pool.query("UPDATE experiences SET name = name || ' - castle' WHERE id = $1", [partId]);
    mockedAsk.mockResolvedValue(jevSays({ [itemQuestion()]: { choice: 'other', confidence: 0.7 } }));

    const items = await askItems();

    expect(mockedAsk).toHaveBeenCalledTimes(2);
    expect(items.suggestions).toEqual([{ recordId, item: ITEM, judgement: 'other', confidence: 0.7 }]);
  });
});

describe('the five answers of the component-items question (#1944)', () => {
  it('lets the Where card ask its own question where the component-items reading is a wider place', async () => {
    mockedAsk.mockResolvedValue(jevSays({ [itemQuestion()]: { choice: 'contains', confidence: 0.7 } }));
    const items = await askItems();
    expect(items.suggestions).toEqual([{ recordId, item: ITEM, judgement: 'contains', confidence: 0.7 }]);

    mockedAsk.mockResolvedValue(jevSays({ h0: { choice: 'other', confidence: 0.6 } }));
    const where = await askHints();

    expect(mockedAsk).toHaveBeenCalledTimes(2);
    expect(where.suggestions).toEqual([{ recordId, source: 'candidate', ref: ITEM, judgement: 'other', confidence: 0.6 }]);
  });

  it("compares a placement with the Where card's own reading shown beside a wider-place reading", async () => {
    mockedAsk.mockResolvedValue(jevSays({ [itemQuestion()]: { choice: 'contains', confidence: 0.7 } }));
    await askItems();
    mockedAsk.mockResolvedValue(jevSays({ h0: { choice: 'same', confidence: 0.6 } }));
    await askHints();
    const before = await usageOf('pointHints');

    // The curator moves the component to the candidate, as the Where card's own reading said.
    await pool.query(
      `UPDATE experiences SET location = ST_SetSRID(ST_MakePoint($2, $3), 4326), curated_fields = '{location}' WHERE id = $1`,
      [partId, ITEM_AT.lon, ITEM_AT.lat],
    );

    const after = await usageOf('pointHints');
    expect({ compared: after.compared - before.compared, agreed: after.agreed - before.agreed }).toEqual({ compared: 1, agreed: 1 });
  });

  it("leaves out a placement once the component-items card read the pair as the same place, whatever it read later", async () => {
    mockedAsk.mockResolvedValue(jevSays({ [itemQuestion()]: { choice: 'same', confidence: 0.8 } }));
    await askItems();
    // A later reading of the pair as a wider place: which reading stood beside the placement is not recorded.
    await pool.query("UPDATE experience_component_item_suggestions SET asked_at = asked_at - interval '1 day' WHERE record_id = $1", [recordId]);
    await pool.query(
      `INSERT INTO experience_component_item_suggestions (record_id, wikidata_item, judgement, confidence, probabilities, model, asked)
       SELECT record_id, wikidata_item, 'contains', 0.7, probabilities, model, asked FROM experience_component_item_suggestions WHERE record_id = $1`,
      [recordId],
    );
    mockedAsk.mockResolvedValue(jevSays({ h0: { choice: 'same', confidence: 0.6 } }));
    await askHints();
    const before = await usageOf('pointHints');

    await pool.query(
      `UPDATE experiences SET location = ST_SetSRID(ST_MakePoint($2, $3), 4326), curated_fields = '{location}' WHERE id = $1`,
      [partId, ITEM_AT.lon, ITEM_AT.lat],
    );

    expect((await usageOf('pointHints')).compared).toBe(before.compared);
  });

  it('counts a refusal of a part inside the component as agreed, and leaves out a reading the facts do not decide', async () => {
    const before = await usageOf('componentItems');
    mockedAsk.mockResolvedValue(jevSays({ [itemQuestion()]: { choice: 'part_of', confidence: 0.6 } }));
    await askItems();
    await answerComponentItemsUnderLock(SITE, curatorId, null, [{ recordId, item: ITEM, answer: 'refused' }], new Map());
    const afterPart = await usageOf('componentItems');
    expect({ compared: afterPart.compared - before.compared, agreed: afterPart.agreed - before.agreed })
      .toEqual({ compared: 1, agreed: 1 });

    await pool.query('UPDATE experience_component_item_suggestions SET judgement = \'unsure\' WHERE record_id = $1', [recordId]);
    const afterUnsure = await usageOf('componentItems');
    expect({ compared: afterUnsure.compared - before.compared, agreed: afterUnsure.agreed - before.agreed })
      .toEqual({ compared: 0, agreed: 0 });
  });
});

describe('a component-items reading under an older question beside the Where card\'s (#3213)', () => {
  const running = { isCancelled: () => false };

  /** The pair read as a part on the component-items card, then where it stands on the Where card, and the first question worded anew since. */
  async function readBeforeTheQuestionChanged(): Promise<void> {
    mockedAsk.mockResolvedValue(jevSays({ [itemQuestion()]: { choice: 'part_of', confidence: 0.6 } }));
    await askItems();
    mockedAsk.mockResolvedValue(jevSays({ h0: { choice: 'same', confidence: 0.55 } }));
    await askHints();
    await pool.query(
      `UPDATE experience_component_item_suggestions SET asked = jsonb_set(asked, '{question}', to_jsonb($2::int)) WHERE record_id = $1`,
      [recordId, COMPONENT_ITEM_QUESTION_VERSION - 1],
    );
    mockedAsk.mockReset();
  }

  it('asks the pass again, and the card then shows the new reading and asks nothing', async () => {
    await readBeforeTheQuestionChanged();
    mockedAsk.mockResolvedValue(jevSays({ [itemQuestion()]: { choice: 'same', confidence: 0.91 } }));

    expect(await readOpenCandidates(SITE, running)).toEqual({ read: 1, sites: 1, left: 0, kept: 0 });
    expect(Object.keys(mockedAsk.mock.calls[0][1])).toEqual([itemQuestion()]);

    expect((await askItems()).suggestions).toEqual([{ recordId, item: ITEM, judgement: 'same', confidence: 0.91 }]);
    expect(mockedAsk).toHaveBeenCalledTimes(1);
  });

  it("asks the card again, and shows the Where card's reading only while the new ask records nothing", async () => {
    await readBeforeTheQuestionChanged();
    mockedAsk.mockRejectedValueOnce(new Error('Jev is down'));
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    expect((await askItems()).suggestions).toEqual([{ recordId, item: ITEM, judgement: 'same', confidence: 0.55 }]);
    consoleError.mockRestore();

    mockedAsk.mockResolvedValue(jevSays({ [itemQuestion()]: { choice: 'other', confidence: 0.7 } }));
    expect((await askItems()).suggestions).toEqual([{ recordId, item: ITEM, judgement: 'other', confidence: 0.7 }]);
    expect(mockedAsk).toHaveBeenCalledTimes(2);
  });

  it("does not ask about a candidate only the Where card has read: its reading stands for it", async () => {
    mockedAsk.mockResolvedValue(jevSays({ h0: { choice: 'same', confidence: 0.38 } }));
    await askHints();

    expect(await readOpenCandidates(SITE, running)).toEqual({ read: 0, sites: 0, left: 0, kept: 1 });
    expect(mockedAsk).toHaveBeenCalledTimes(1);
  });
});
