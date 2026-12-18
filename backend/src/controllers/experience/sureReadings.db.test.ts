import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../services/jev/jevClient.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/jev/jevClient.js')>()),
  jevConfigured: vi.fn(() => true),
}));
import { pool } from '../../db/index.js';
import { jevConfigured } from '../../services/jev/jevClient.js';
import { askedSql } from './componentItemSuggestions.js';
import { answerComponentItemsUnderLock } from './componentItemController.js';
import { acceptSureReadings, MEASURED_MODELS, SURE_READING } from './sureReadings.js';

/**
 * The catalogue accepts a component candidate Jev is sure of (#1408,
 * ADR-0264), against PostgreSQL. The fixture is a serial site of Persian
 * caravanserais: each line a part with its record in the site, as the run
 * leaves them, and each candidate not exact, so the exact rule (ADR-0141)
 * leaves it alone. Readings are stored as the pass stores them, for the
 * candidate as it stands.
 */

const SITE = 9864;
const RASHTI = 'Q98641';
const CASTLE = 'Q98642';
const OTHER = 'Q98643';

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id IN (SELECT part_id FROM experience_parts WHERE whole_id = $1)', [SITE]);
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = $1', [SITE]);
  await pool.query('DELETE FROM experiences WHERE id = $1', [SITE]);
}

/** A caravanserai on the site's list under `ref`: a part and its record in the site. Answers the record. */
async function line(ref: string, name: string, lon: number): Promise<number> {
  const part = await pool.query<{ id: number }>(
    `INSERT INTO experiences (name, location) VALUES ($1, ST_SetSRID(ST_MakePoint($2, 32.4), 4326)) RETURNING id`,
    [name, lon],
  );
  return (await pool.query<{ id: number }>(
    `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, curation_state, published_at,
                                 reported_name, reported_location)
     VALUES ($1, $2, 10, $3, 'auto', NOW(), $4, ST_SetSRID(ST_MakePoint($5, 32.4), 4326)) RETURNING id`,
    [part.rows[0].id, SITE, ref, name, lon],
  )).rows[0].id;
}

/** A near candidate for the record `recordId`, not exact. */
async function proposal(recordId: number, item: string, label: string): Promise<number> {
  return (await pool.query<{ id: number }>(
    `INSERT INTO experience_component_item_proposals
            (record_id, wikidata_item, item_label, distance_m, name_similarity, exact, basis)
     VALUES ($1, $2, $3, 16, 0.6, false, 'near') RETURNING id`,
    [recordId, item, label],
  )).rows[0].id;
}

/** Jev's reading of the candidate `id`, stored for the candidate as it stands. */
async function reading(id: number, judgement: string, confidence: number, model = 'jev-1.16.0'): Promise<void> {
  await pool.query(
    `INSERT INTO experience_component_item_suggestions
            (record_id, wikidata_item, asked, judgement, confidence, probabilities, model)
     SELECT p.record_id, p.wikidata_item, ${askedSql('p')}, $2, $3, '{}'::jsonb, $4
       FROM experience_component_item_proposals p WHERE p.id = $1`,
    [id, judgement, confidence, model],
  );
}

const itemOf = async (recordId: number) => (await pool.query<{ item: string | null }>(
  'SELECT wikidata_items[1] AS item FROM source_records WHERE id = $1', [recordId],
)).rows[0].item;

const readContents = async (items: readonly string[]) => new Map(items.map(item => [
  item, { imageUrl: null, credit: null, description: 'caravanserai in Iran', articleUrl: null },
]));

const accept = () => acceptSureReadings(SITE, { readContents });

beforeEach(async () => {
  await clear();
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, 'Persian Caravanserai fixture', ST_SetSRID(ST_MakePoint(54.0, 32.4), 4326))`,
    [SITE],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, '9864', 'auto', NOW() FROM experience_sources s WHERE s.id = 1`,
    [SITE],
  );
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("the catalogue's answer to a candidate Jev is sure of", () => {
  it("records the item, names the rule and no curator, and keeps the answer the catalogue's", async () => {
    const rashti = await line('9864-049', 'Rashti', 54.01);
    const id = await proposal(rashti, RASHTI, 'Rashti Caravanserai');
    await reading(id, 'same', 0.95);

    expect(await accept()).toEqual({ accepted: 1, sites: 1, leftForNextPass: 0 });
    expect(await itemOf(rashti)).toBe(RASHTI);
    const answer = (await pool.query(
      'SELECT answer, answered_by, answered_by_catalogue FROM experience_component_item_proposals WHERE id = $1', [id],
    )).rows[0];
    expect(answer).toEqual({ answer: 'accepted', answered_by: null, answered_by_catalogue: true });
    const log = (await pool.query<{ curator_id: number | null; catalogue: string }>(
      `SELECT curator_id, details ->> 'catalogue' AS catalogue FROM experience_curation_log
        WHERE experience_id = $1 AND action = 'component_items_answered'`, [SITE],
    )).rows;
    expect(log).toEqual([{ curator_id: null, catalogue: 'reading' }]);
  });

  it('leaves a reading below the line, a reading that is not *same*, and one taken back to a curator', async () => {
    const low = await line('9864-048', 'Kharanaq', 54.02);
    await reading(await proposal(low, CASTLE, 'Kharanaq Castle'), 'same', SURE_READING - 0.35);
    const other = await line('9864-031', 'Izadkhast', 54.03);
    await reading(await proposal(other, OTHER, 'Izadkhast Castle'), 'other', 0.97);
    const takenBack = await line('9864-052', 'Afzal', 54.04);
    const back = await proposal(takenBack, RASHTI, 'Afzal Caravanserai');
    await reading(back, 'same', 0.99);
    await pool.query('UPDATE experience_component_item_proposals SET taken_back_at = NOW() WHERE id = $1', [back]);

    expect(await accept()).toEqual({ accepted: 0, sites: 0, leftForNextPass: 0 });
    expect(await itemOf(low)).toBeNull();
  });

  it('leaves a component with a second candidate read as the same place, and an item proposed for two components', async () => {
    const twin = await line('9864-039', 'Dehdasht', 54.05);
    await reading(await proposal(twin, RASHTI, 'Dehdasht Caravanserai'), 'same', 0.95);
    await reading(await proposal(twin, CASTLE, 'Dehdasht Castle'), 'same', 0.5);
    const shared = await line('9864-051', 'Chameshk', 54.06);
    await reading(await proposal(shared, OTHER, 'Chameshk Caravanserai'), 'same', 0.96);
    const sharing = await line('9864-050', 'Chameshk II', 54.07);
    await proposal(sharing, OTHER, 'Chameshk Caravanserai');

    expect(await accept()).toEqual({ accepted: 0, sites: 0, leftForNextPass: 0 });
  });

  it("keeps a sibling candidate a curator took back when it accepts another for the component", async () => {
    const rashti = await line('9864-049', 'Rashti', 54.01);
    const back = await proposal(rashti, OTHER, 'Rashti Castle');
    await pool.query('UPDATE experience_component_item_proposals SET taken_back_at = NOW() WHERE id = $1', [back]);
    await reading(await proposal(rashti, RASHTI, 'Rashti Caravanserai'), 'same', 0.95);

    expect(await accept()).toEqual({ accepted: 1, sites: 1, leftForNextPass: 0 });
    const kept = (await pool.query<{ answer: string | null; taken_back: boolean }>(
      'SELECT answer, taken_back_at IS NOT NULL AS taken_back FROM experience_component_item_proposals WHERE id = $1', [back],
    )).rows;
    expect(kept).toEqual([{ answer: null, taken_back: true }]);
  });

  it('takes into a search of the site a component that holds a kind of its own and answers under itself', async () => {
    const rashti = await line('9864-049', 'Rashti', 54.01);
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT rec.experience_id, s.kind_id, s.id, 'Q98649', 'auto', NOW()
         FROM source_records rec, experience_sources s WHERE rec.id = $1 AND s.id = 4`,
      [rashti],
    );
    await reading(await proposal(rashti, RASHTI, 'Rashti Caravanserai'), 'same', 0.95);

    expect(await accept()).toEqual({ accepted: 1, sites: 1, leftForNextPass: 0 });
    expect(await itemOf(rashti)).toBe(RASHTI);
  });

  it('records nothing on a stored reading once the deployment has no Jev', async () => {
    const rashti = await line('9864-049', 'Rashti', 54.01);
    await reading(await proposal(rashti, RASHTI, 'Rashti Caravanserai'), 'same', 0.95);
    vi.mocked(jevConfigured).mockReturnValueOnce(false);

    expect(await accept()).toEqual({ accepted: 0, sites: 0, leftForNextPass: 0 });
    expect(await itemOf(rashti)).toBeNull();
  });

  it('takes a reading of each model the line was measured on (#3142)', async () => {
    expect(MEASURED_MODELS).toEqual(['jev-1.14.0', 'jev-1.16.0']);
    const rashti = await line('9864-049', 'Rashti', 54.01);
    await reading(await proposal(rashti, RASHTI, 'Rashti Caravanserai'), 'same', 0.95, 'jev-1.14.0');

    expect(await accept()).toEqual({ accepted: 1, sites: 1, leftForNextPass: 0 });
    expect(await itemOf(rashti)).toBe(RASHTI);
  });

  it('leaves a reading another model gave to a curator, however sure (ADR-0264)', async () => {
    const rashti = await line('9864-049', 'Rashti', 54.01);
    await reading(await proposal(rashti, RASHTI, 'Rashti Caravanserai'), 'same', 0.97, 'jev-2.0.0');

    expect(await accept()).toEqual({ accepted: 0, sites: 0, leftForNextPass: 0 });
  });

  it('refuses to write a candidate a curator took back after the pass read it (ADR-0141 decision 4)', async () => {
    const rashti = await line('9864-049', 'Rashti', 54.01);
    const id = await proposal(rashti, RASHTI, 'Rashti Caravanserai');
    await pool.query('UPDATE experience_component_item_proposals SET taken_back_at = NOW() WHERE id = $1', [id]);

    const outcome = await answerComponentItemsUnderLock(
      SITE, null, null, [{ recordId: rashti, item: RASHTI, answer: 'accepted' }], await readContents([RASHTI]), 'reading',
    );

    expect(outcome.refusal).toEqual({ status: 409, error: 'A candidate was taken back by a curator' });
    expect(await itemOf(rashti)).toBeNull();
  });

  it('leaves for the next pass a candidate whose component a curator renamed while its content was read', async () => {
    const rashti = await line('9864-049', 'Rashti', 54.01);
    await reading(await proposal(rashti, RASHTI, 'Rashti Caravanserai'), 'same', 0.95);
    const renaming = async (items: readonly string[]) => {
      // The question names the component, so its reading no longer stands.
      await pool.query(
        `UPDATE experiences SET name = 'Rashti Caravanserai of Aqda'
          WHERE id = (SELECT experience_id FROM source_records WHERE id = $1)`, [rashti],
      );
      return readContents(items);
    };

    expect(await acceptSureReadings(SITE, { readContents: renaming })).toEqual({ accepted: 0, sites: 0, leftForNextPass: 1 });
    expect(await itemOf(rashti)).toBeNull();
  });

  it('reads no reading asked about the candidate as it stood before it changed', async () => {
    const rashti = await line('9864-049', 'Rashti', 54.01);
    const id = await proposal(rashti, RASHTI, 'Rashti Caravanserai');
    await reading(id, 'same', 0.95);
    await pool.query('UPDATE experience_component_item_proposals SET distance_m = 900 WHERE id = $1', [id]);

    expect(await accept()).toEqual({ accepted: 0, sites: 0, leftForNextPass: 0 });
  });
});
