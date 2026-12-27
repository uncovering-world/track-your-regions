import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../services/jev/jevClient.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/jev/jevClient.js')>()),
  jevConfigured: vi.fn(() => true),
}));
import { pool } from '../../db/index.js';
import { jevConfigured } from '../../services/jev/jevClient.js';
import { MEASURED_REFUSAL_MODELS, SURE_READING } from './candidateReading.js';
import { askedSql } from './componentItemSuggestions.js';
import { answerComponentItemsUnderLock } from './componentItemController.js';
import {
  answerSureReadings, MEASURED_MODELS, SURE_OTHER_DISTANCE_M, sureAnswers,
} from './sureReadings.js';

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

/** How a candidate was found, where a case asks for other than a near one 16 m off with half its name alike. */
interface Found {
  distance?: number;
  similarity?: number;
  exact?: boolean;
  basis?: 'near' | 'part_of' | 'numbered' | 'toponym';
  registerCode?: string | null;
  registerDisagrees?: boolean;
}

/** A candidate for the record `recordId`, near and not exact unless `found` says otherwise. */
async function proposal(recordId: number, item: string, label: string, found: Found = {}): Promise<number> {
  return (await pool.query<{ id: number }>(
    `INSERT INTO experience_component_item_proposals
            (record_id, wikidata_item, item_label, distance_m, name_similarity, exact, basis, register_code, register_disagrees)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
    [recordId, item, label, found.distance ?? 16, found.similarity ?? 0.6, found.exact ?? false, found.basis ?? 'near',
      found.registerCode ?? null, found.registerDisagrees ?? false],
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
  item, { imageUrl: null, credit: null, description: 'caravanserai in Iran', articleUrl: null, websiteUrl: null },
]));

const accept = () => answerSureReadings(SITE, { readContents });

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

    expect(await accept()).toEqual({ accepted: 1, refused: 0, sites: 1, leftForNextPass: 0 });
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

    expect(await accept()).toEqual({ accepted: 0, refused: 0, sites: 0, leftForNextPass: 0 });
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

    expect(await accept()).toEqual({ accepted: 0, refused: 0, sites: 0, leftForNextPass: 0 });
  });

  it("keeps a sibling candidate a curator took back when it accepts another for the component", async () => {
    const rashti = await line('9864-049', 'Rashti', 54.01);
    const back = await proposal(rashti, OTHER, 'Rashti Castle');
    await pool.query('UPDATE experience_component_item_proposals SET taken_back_at = NOW() WHERE id = $1', [back]);
    await reading(await proposal(rashti, RASHTI, 'Rashti Caravanserai'), 'same', 0.95);

    expect(await accept()).toEqual({ accepted: 1, refused: 0, sites: 1, leftForNextPass: 0 });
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

    expect(await accept()).toEqual({ accepted: 1, refused: 0, sites: 1, leftForNextPass: 0 });
    expect(await itemOf(rashti)).toBe(RASHTI);
  });

  it('records nothing on a stored reading once the deployment has no Jev', async () => {
    const rashti = await line('9864-049', 'Rashti', 54.01);
    await reading(await proposal(rashti, RASHTI, 'Rashti Caravanserai'), 'same', 0.95);
    vi.mocked(jevConfigured).mockReturnValueOnce(false);

    expect(await accept()).toEqual({ accepted: 0, refused: 0, sites: 0, leftForNextPass: 0 });
    expect(await itemOf(rashti)).toBeNull();
  });

  it('takes a reading of each model the line was measured on (#3142)', async () => {
    expect(MEASURED_MODELS).toEqual(['jev-1.14.0', 'jev-1.16.0']);
    const rashti = await line('9864-049', 'Rashti', 54.01);
    await reading(await proposal(rashti, RASHTI, 'Rashti Caravanserai'), 'same', 0.95, 'jev-1.14.0');

    expect(await accept()).toEqual({ accepted: 1, refused: 0, sites: 1, leftForNextPass: 0 });
    expect(await itemOf(rashti)).toBe(RASHTI);
  });

  it('leaves a reading another model gave to a curator, however sure (ADR-0264)', async () => {
    const rashti = await line('9864-049', 'Rashti', 54.01);
    await reading(await proposal(rashti, RASHTI, 'Rashti Caravanserai'), 'same', 0.97, 'jev-2.0.0');

    expect(await accept()).toEqual({ accepted: 0, refused: 0, sites: 0, leftForNextPass: 0 });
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

    expect(await answerSureReadings(SITE, { readContents: renaming })).toEqual({ accepted: 0, refused: 0, sites: 0, leftForNextPass: 1 });
    expect(await itemOf(rashti)).toBeNull();
  });

  it('reads no reading asked about the candidate as it stood before it changed', async () => {
    const rashti = await line('9864-049', 'Rashti', 54.01);
    const id = await proposal(rashti, RASHTI, 'Rashti Caravanserai');
    await reading(id, 'same', 0.95);
    await pool.query('UPDATE experience_component_item_proposals SET distance_m = 900 WHERE id = $1', [id]);

    expect(await accept()).toEqual({ accepted: 0, refused: 0, sites: 0, leftForNextPass: 0 });
  });
});

/**
 * The catalogue's refusal of a candidate Jev is sure is another place (#3139,
 * ADR-0271): read as *other* at 0.9 or more by the model it was measured on,
 * standing 150 m or more from its component, and nothing on its card for it.
 */
describe("the catalogue's refusal of a candidate Jev is sure is another place", () => {
  /** A line with one candidate Jev read as another place, sure, unless the case says otherwise. Answers the record and the proposal. */
  async function readOther(
    ref: string, item: string, found: Found, { confidence = 0.97, model = 'jev-1.16.0' } = {},
  ): Promise<{ record: number; id: number }> {
    const record = await line(ref, `Component ${ref}`, 54 + Number(ref.slice(-3)) / 100);
    const id = await proposal(record, item, `Caravanserai ${ref}`, found);
    await reading(id, 'other', confidence, model);
    return { record, id };
  }

  it("refuses it as the catalogue's answer, names the rule and no curator, and records no item", async () => {
    const { record, id } = await readOther('9864-031', OTHER, { distance: 400 });

    expect(await accept()).toEqual({ accepted: 0, refused: 1, sites: 1, leftForNextPass: 0 });
    expect(await itemOf(record)).toBeNull();
    const answer = (await pool.query(
      'SELECT answer, answered_by, answered_by_catalogue FROM experience_component_item_proposals WHERE id = $1', [id],
    )).rows[0];
    expect(answer).toEqual({ answer: 'refused', answered_by: null, answered_by_catalogue: true });
    const log = (await pool.query<{ curator_id: number | null; details: unknown }>(
      `SELECT curator_id, details FROM experience_curation_log
        WHERE experience_id = $1 AND action = 'component_items_answered'`, [SITE],
    )).rows;
    expect(log).toEqual([{
      curator_id: null,
      details: {
        accepted: [], refused: [{ recordId: record, point: 'Component 9864-031', item: OTHER, label: 'Caravanserai 9864-031' }],
        catalogue: 'reading',
      },
    }]);
  });

  it('refuses only a reading of the model it was measured on, standing apart, with nothing on its card for it', async () => {
    expect(MEASURED_REFUSAL_MODELS).toEqual(['jev-1.16.0']);
    const atTheLine = await readOther('9864-031', 'Q98651', { distance: SURE_OTHER_DISTANCE_M });
    // A register entry of another kind than the site's other candidates speaks against it, not for it.
    const otherEntry = await readOther('9864-032', 'Q98652', { distance: 400, registerCode: 'IR-1', registerDisagrees: true });
    // A building on or in the component reads as another place within the distance.
    await readOther('9864-033', 'Q98653', { distance: SURE_OTHER_DISTANCE_M - 1 });
    await readOther('9864-034', 'Q98654', { distance: 400 }, { confidence: SURE_READING - 0.01 });
    await readOther('9864-035', 'Q98655', { distance: 400 }, { model: 'jev-1.14.0' });
    await readOther('9864-036', 'Q98656', { distance: -1 });
    await readOther('9864-037', 'Q98657', { distance: 400, exact: true });
    await readOther('9864-038', 'Q98658', { distance: 400, registerCode: 'IR-2', registerDisagrees: false });
    await readOther('9864-039', 'Q98659', { distance: 400, basis: 'numbered' });
    await readOther('9864-040', 'Q98660', { distance: 400, basis: 'part_of', similarity: 1 });
    const back = await readOther('9864-041', 'Q98661', { distance: 400 });
    await pool.query('UPDATE experience_component_item_proposals SET taken_back_at = NOW() WHERE id = $1', [back.id]);
    // Another item carries the component's own reference: the card warns about it.
    const carried = await line('9864-042', 'Component 9864-042', 54.42);
    const warned = await proposal(carried, 'Q98662', 'Caravanserai 9864-042', { distance: 400 });
    await pool.query(
      `UPDATE experience_component_item_proposals
          SET reference_carriers = '[{"item": "Q98663", "label": "Another caravanserai"}]'::jsonb,
              evidence = jsonb_build_object('carriersFor', '9864-042')
        WHERE id = $1`, [warned],
    );
    await reading(warned, 'other', 0.97);

    expect(await sureAnswers(SITE)).toEqual(new Map([[SITE, [
      { recordId: atTheLine.record, item: 'Q98651', answer: 'refused' },
      { recordId: otherEntry.record, item: 'Q98652', answer: 'refused' },
    ]]]));
  });

  it('refuses nothing on a stored reading once the deployment has no Jev', async () => {
    const { record } = await readOther('9864-031', OTHER, { distance: 400 });
    vi.mocked(jevConfigured).mockReturnValueOnce(false);

    expect(await accept()).toEqual({ accepted: 0, refused: 0, sites: 0, leftForNextPass: 0 });
    expect(await sureAnswers(SITE)).toEqual(new Map([[SITE, [{ recordId: record, item: OTHER, answer: 'refused' }]]]));
  });

  it('leaves the site for the next pass when a refusal no longer meets the rule under the lock', async () => {
    const rashti = await line('9864-049', 'Rashti', 54.01);
    await reading(await proposal(rashti, RASHTI, 'Rashti Caravanserai'), 'same', 0.95);
    const { id } = await readOther('9864-031', OTHER, { distance: 400 });
    // While the acceptance's content is read, the finder places the other candidate on the component.
    const moving = async (items: readonly string[]) => {
      await pool.query('UPDATE experience_component_item_proposals SET distance_m = 60 WHERE id = $1', [id]);
      return readContents(items);
    };

    expect(await answerSureReadings(SITE, { readContents: moving })).toEqual({ accepted: 0, refused: 0, sites: 0, leftForNextPass: 2 });
    expect(await itemOf(rashti)).toBeNull();
    const answer = (await pool.query('SELECT answer FROM experience_component_item_proposals WHERE id = $1', [id])).rows[0];
    expect(answer).toEqual({ answer: null });
  });
});
