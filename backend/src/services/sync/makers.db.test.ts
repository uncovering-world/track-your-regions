import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { upsertExperienceRecord, type ExperienceUpsertParams } from './experienceUpsert.js';
import { answeredValueSql } from '../../db/refusals.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { placeMakers as heldMakers, withHeldArticles, writeMakers } from '../../db/makerWriter.js';

/**
 * A place's makers through a run's upsert (#2651), executed against
 * PostgreSQL: the rows, the run's view on its membership and what a curator's
 * claim or answer makes of both. Which source's list is shown is
 * `shownValues.db.test.ts`'s, and a publication `publishMakers.db.test.ts`'s. The
 * fixture is one place held by Art Museums and Archaeology, both published;
 * its ids and items are the fixture's own, deleted before and after.
 */

const PLACE = 9450;
const PLACE_QID = 'Q9450001';

let artMuseums = 0;
let archaeology = 0;

const params = (sourceId: number, externalId: string, name: string): ExperienceUpsertParams => ({
  sourceId, externalId, name, nameLocal: { en: name }, subtitle: null, description: null, type: null, tags: [],
  lon: 2.3376, lat: 48.8606, imageUrl: null, metadata: { wikidataQid: externalId },
});

async function clear(): Promise<void> {
  await pool.query(
    'DELETE FROM experiences WHERE id = $1 OR id IN (SELECT experience_id FROM source_records WHERE external_id = $2)',
    [PLACE, PLACE_QID],
  );
}

async function sourceNamed(name: string): Promise<{ id: number; kind_id: number }> {
  const result = await pool.query<{ id: number; kind_id: number }>('SELECT id, kind_id FROM experience_sources WHERE name = $1', [name]);
  expect(result.rowCount).toBe(1);
  return result.rows[0];
}

beforeEach(async () => {
  await clear();
  const art = await sourceNamed('Art Museums');
  const arch = await sourceNamed('Archaeology');
  artMuseums = art.id;
  archaeology = arch.id;
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, 'Fixture Memorial', ST_SetSRID(ST_MakePoint(2.3376, 48.8606), 4326))`,
    [PLACE],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     VALUES ($1, $2, $3, $4, 'auto', NOW()), ($1, $5, $6, $4, 'auto', NOW())`,
    [PLACE, art.kind_id, artMuseums, PLACE_QID, arch.kind_id, archaeology],
  );
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("a place's makers (#2651)", () => {
  // The fixture's own items, never real ones: a maker read by a run, and a second one.
  const BUILDER = { item: 'Q9450101', label: 'Fixture Builder', role: 'architect' } as const;
  const SCULPTOR = { item: 'Q9450102', label: 'Fixture Sculptor', role: 'creator' } as const;

  const placeMakers = async () => (await pool.query<{ maker_item: string | null; maker_label: string; role: string }>(
    'SELECT maker_item, maker_label, role FROM experience_makers WHERE experience_id = $1 ORDER BY ordinal', [PLACE],
  )).rows;
  const viewOf = async (sourceId: number) => (await pool.query<{ reported_makers: unknown }>(
    'SELECT reported_makers FROM source_records WHERE experience_id = $1 AND source_id = $2', [PLACE, sourceId],
  )).rows[0].reported_makers;

  /** Run `body` with Art Museums ungated, whose write lands rather than waiting for a curator (#2335). */
  async function ungated(body: () => Promise<void>): Promise<void> {
    const gated = (await pool.query<{ r: boolean }>('SELECT requires_curation AS r FROM experience_sources WHERE id = $1', [artMuseums])).rows[0].r;
    await pool.query('UPDATE experience_sources SET requires_curation = FALSE WHERE id = $1', [artMuseums]);
    try {
      await body();
    } finally {
      await pool.query('UPDATE experience_sources SET requires_curation = $2 WHERE id = $1', [artMuseums, gated]);
    }
  }

  it('writes the reading as the place\'s rows and as the run\'s view on its membership', async () => {
    await ungated(async () => {
      const result = await upsertExperienceRecord({ ...params(artMuseums, PLACE_QID, 'Fixture Memorial'), makers: [BUILDER, SCULPTOR] });
      expect(await placeMakers()).toEqual([
        { maker_item: BUILDER.item, maker_label: BUILDER.label, role: 'architect' },
        { maker_item: SCULPTOR.item, maker_label: SCULPTOR.label, role: 'creator' },
      ]);
      expect(await viewOf(artMuseums)).toEqual([BUILDER, SCULPTOR]);
      expect(result.changeSet.changedFields.map(f => f.field)).toContain('makers');

      // The same makers in another order are no change: nothing is asked, and nothing is written.
      const again = await upsertExperienceRecord({ ...params(artMuseums, PLACE_QID, 'Fixture Memorial'), makers: [SCULPTOR, BUILDER] });
      expect(again.changeSet.changedFields.map(f => f.field)).not.toContain('makers');
      expect(await placeMakers()).toEqual([
        { maker_item: BUILDER.item, maker_label: BUILDER.label, role: 'architect' },
        { maker_item: SCULPTOR.item, maker_label: SCULPTOR.label, role: 'creator' },
      ]);
      // A run that reads none leaves the list alone, and says so on its view.
      await upsertExperienceRecord(params(artMuseums, PLACE_QID, 'Fixture Memorial'));
      expect(await placeMakers()).toHaveLength(2);
      expect(await viewOf(artMuseums)).toBeNull();
    });
  });

  it('keeps a curator\'s list and files another reading as a conflict', async () => {
    await ungated(async () => {
      await upsertExperienceRecord({ ...params(artMuseums, PLACE_QID, 'Fixture Memorial'), makers: [BUILDER] });
      await pool.query(`UPDATE experiences SET curated_fields = ARRAY['makers']::varchar[] WHERE id = $1`, [PLACE]);
      const result = await upsertExperienceRecord({ ...params(artMuseums, PLACE_QID, 'Fixture Memorial'), makers: [SCULPTOR] });
      expect(await placeMakers()).toEqual([{ maker_item: BUILDER.item, maker_label: BUILDER.label, role: 'architect' }]);
      expect(result.changeSet.curatedConflicts).toEqual([
        expect.objectContaining({ field: 'makers', old: [BUILDER], new: [SCULPTOR], curatedConflict: true }),
      ]);
    });
  });

  // The fixture place is published under both gated sources, as a verified place is.
  const heldOf = (result: Awaited<ReturnType<typeof upsertExperienceRecord>>) => result.changeSet.heldFields.map(f => f.field);

  it('writes the first list on a place a reader sees past the gate, filed as passed (first-makers)', async () => {
    // The Arc de Triomphe's case: a verified place showing no makers, and a gated run reading its architects.
    const result = await upsertExperienceRecord({ ...params(artMuseums, PLACE_QID, 'Fixture Memorial'), makers: [BUILDER, SCULPTOR] });
    expect(await placeMakers()).toEqual([
      { maker_item: BUILDER.item, maker_label: BUILDER.label, role: 'architect' },
      { maker_item: SCULPTOR.item, maker_label: SCULPTOR.label, role: 'creator' },
    ]);
    expect(heldOf(result)).not.toContain('makers');
    expect(result.changeSet.changedFields).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'makers', old: null, new: [BUILDER, SCULPTOR], passedTheGate: 'first-makers' }),
    ]));
  });

  it('holds a first list a curator has already refused, in any order, and writes another', async () => {
    await pool.query(
      `INSERT INTO experience_held_decisions (experience_id, field, answer, value) VALUES ($1, 'makers', 'refused', $2::jsonb)`,
      [PLACE, JSON.stringify([BUILDER, SCULPTOR])],
    );
    const refused = await upsertExperienceRecord({ ...params(artMuseums, PLACE_QID, 'Fixture Memorial'), makers: [SCULPTOR, BUILDER] });
    expect(heldOf(refused)).toContain('makers');
    expect(await placeMakers()).toEqual([]);
    const other = await upsertExperienceRecord({ ...params(artMuseums, PLACE_QID, 'Fixture Memorial'), makers: [BUILDER] });
    expect(heldOf(other)).not.toContain('makers');
    expect(await placeMakers()).toEqual([{ maker_item: BUILDER.item, maker_label: BUILDER.label, role: 'architect' }]);
  });

  it('holds a list a curator refused whichever of two gated sources of one item reads it first, and shows the next one asked of nobody', async () => {
    for (const order of [[artMuseums, archaeology], [archaeology, artMuseums]]) {
      await pool.query('DELETE FROM experience_makers WHERE experience_id = $1', [PLACE]);
      await pool.query('UPDATE source_records SET reported_makers = NULL, accepted_makers = NULL WHERE experience_id = $1', [PLACE]);
      await pool.query('DELETE FROM experience_held_decisions WHERE experience_id = $1', [PLACE]);
      await pool.query(
        `INSERT INTO experience_held_decisions (experience_id, field, answer, value) VALUES ($1, 'makers', 'refused', $2::jsonb)`,
        [PLACE, JSON.stringify([BUILDER, SCULPTOR])],
      );
      for (const makers of [[BUILDER, SCULPTOR], [SCULPTOR, BUILDER]]) {
        for (const source of order) {
          expect(heldOf(await upsertExperienceRecord({ ...params(source, PLACE_QID, 'Fixture Memorial'), makers }))).toContain('makers');
          expect(await placeMakers()).toEqual([]);
        }
      }
      expect(heldOf(await upsertExperienceRecord({ ...params(order[0], PLACE_QID, 'Fixture Memorial'), makers: [BUILDER] }))).not.toContain('makers');
      // The other source still reads the refused list, which would now replace one a reader sees.
      expect(heldOf(await upsertExperienceRecord({ ...params(order[1], PLACE_QID, 'Fixture Memorial'), makers: [SCULPTOR, BUILDER] }))).toContain('makers');
      expect(await placeMakers()).toEqual([{ maker_item: BUILDER.item, maker_label: BUILDER.label, role: 'architect' }]);
    }
  });

  it('asks once of a place in two gated kinds: the second run finds the list written (the Statue of Liberty)', async () => {
    await upsertExperienceRecord({ ...params(artMuseums, PLACE_QID, 'Fixture Memorial'), makers: [BUILDER, SCULPTOR] });
    const second = await upsertExperienceRecord({ ...params(archaeology, PLACE_QID, 'Fixture Memorial'), makers: [SCULPTOR, BUILDER] });
    expect(second.changeSet.changedFields.map(f => f.field)).not.toContain('makers');
    expect(heldOf(second)).not.toContain('makers');
    expect(await placeMakers()).toHaveLength(2);
  });

  it('takes a building\'s creator off past the gate, filed as passed (unstated-maker), unless a curator refused it (#3376)', async () => {
    // Tenryū-ji's case: a verified place showing a painter who made neither the building nor its garden.
    await upsertExperienceRecord({ ...params(archaeology, PLACE_QID, 'Fixture Memorial'), makers: [BUILDER, SCULPTOR] });
    await pool.query(
      `INSERT INTO experience_held_decisions (experience_id, field, answer, value) VALUES ($1, 'makers', 'refused', $2::jsonb)`,
      [PLACE, JSON.stringify([BUILDER])],
    );
    const refused = await upsertExperienceRecord({ ...params(archaeology, PLACE_QID, 'Fixture Memorial'), makers: [BUILDER] });
    expect(heldOf(refused)).toContain('makers');
    expect(await placeMakers()).toHaveLength(2);
    await pool.query('DELETE FROM experience_held_decisions WHERE experience_id = $1', [PLACE]);
    const passed = await upsertExperienceRecord({ ...params(archaeology, PLACE_QID, 'Fixture Memorial'), makers: [BUILDER] });
    expect(heldOf(passed)).not.toContain('makers');
    expect(passed.changeSet.changedFields).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'makers', old: [BUILDER, SCULPTOR], new: [BUILDER], passedTheGate: 'unstated-maker' }),
    ]));
    expect(await placeMakers()).toEqual([{ maker_item: BUILDER.item, maker_label: BUILDER.label, role: 'architect' }]);
  });

  const marksOf = async () => (await pool.query<{ maker_item: string; attributed: boolean }>(
    'SELECT maker_item, attributed FROM experience_makers WHERE experience_id = $1 ORDER BY ordinal', [PLACE],
  )).rows.map((row) => [row.maker_item, row.attributed]);

  it('marks a maker held by attribution on a place a reader sees with nobody asked, filed as passed (ADR-0320)', async () => {
    // Shōren-in's case: the makers a visitor reads as certain are "allegedly" on Wikidata.
    await upsertExperienceRecord({ ...params(artMuseums, PLACE_QID, 'Fixture Memorial'), makers: [BUILDER, SCULPTOR] });
    const doubted = [{ ...SCULPTOR, attributed: true as const }, BUILDER];
    const marked = await upsertExperienceRecord({ ...params(artMuseums, PLACE_QID, 'Fixture Memorial'), makers: doubted });
    expect(heldOf(marked)).not.toContain('makers');
    expect(marked.changeSet.changedFields).toEqual(expect.arrayContaining([expect.objectContaining({
      field: 'makers', old: [BUILDER, SCULPTOR], new: [BUILDER, { ...SCULPTOR, attributed: true }], passedTheGate: 'maker-attribution',
    })]));
    expect(await marksOf()).toEqual([[BUILDER.item, false], [SCULPTOR.item, true]]);
    const again = await upsertExperienceRecord({ ...params(artMuseums, PLACE_QID, 'Fixture Memorial'), makers: doubted });
    expect(again.changeSet.changedFields.map(f => f.field)).not.toContain('makers');
  });

  it('keeps the marks of a list a curator claimed, and files nothing for them (ADR-0320)', async () => {
    await upsertExperienceRecord({ ...params(artMuseums, PLACE_QID, 'Fixture Memorial'), makers: [{ ...BUILDER, attributed: true }] });
    await pool.query(`UPDATE experiences SET curated_fields = ARRAY['makers']::varchar[] WHERE id = $1`, [PLACE]);
    // An article still arrives, and leaves the mark as it is.
    const result = await upsertExperienceRecord({
      ...params(artMuseums, PLACE_QID, 'Fixture Memorial'), makers: [{ ...BUILDER, article: 'https://en.wikipedia.org/wiki/Fixture_Builder' }],
    });
    expect([...result.changeSet.changedFields, ...result.changeSet.curatedConflicts].map(f => f.field)).not.toContain('makers');
    expect(await marksOf()).toEqual([[BUILDER.item, true]]);
  });

  it('holds a change to a shown list, and its removal, for a curator', async () => {
    await upsertExperienceRecord({ ...params(artMuseums, PLACE_QID, 'Fixture Memorial'), makers: [BUILDER] });
    const changed = await upsertExperienceRecord({ ...params(artMuseums, PLACE_QID, 'Fixture Memorial'), makers: [SCULPTOR] });
    expect(changed.changeSet.heldFields).toEqual([
      expect.objectContaining({ field: 'makers', old: [BUILDER], new: [SCULPTOR], held: true }),
    ]);
    const removed = await upsertExperienceRecord({ ...params(artMuseums, PLACE_QID, 'Fixture Memorial'), makers: [] });
    expect(removed.changeSet.heldFields).toEqual([expect.objectContaining({ field: 'makers', old: [BUILDER], new: null })]);
    expect(await placeMakers()).toEqual([{ maker_item: BUILDER.item, maker_label: BUILDER.label, role: 'architect' }]);
  });

  // The fixture item's article: an address of the right shape, never a real page.
  const BUILDER_ARTICLE = 'https://en.wikipedia.org/wiki/Fixture_Builder';
  const SCULPTOR_ARTICLE = 'https://en.wikipedia.org/wiki/Fixture_Sculptor';

  it('writes a maker\'s article in its row, and an article that arrives for the same makers asks nobody (#2712)', async () => {
    // The fixture place is published under gated Art Museums: a changed list would be held, an article is not.
    await ungated(async () => {
      await upsertExperienceRecord({ ...params(artMuseums, PLACE_QID, 'Fixture Memorial'), makers: [BUILDER, SCULPTOR] });
    });
    const result = await upsertExperienceRecord({
      ...params(artMuseums, PLACE_QID, 'Fixture Memorial'), makers: [{ ...BUILDER, article: BUILDER_ARTICLE }, SCULPTOR],
    });
    expect(result.changeSet.heldFields.map(f => f.field)).not.toContain('makers');
    expect((await pool.query<{ maker_item: string; maker_article_url: string | null }>(
      'SELECT maker_item, maker_article_url FROM experience_makers WHERE experience_id = $1 ORDER BY ordinal', [PLACE],
    )).rows).toEqual([
      { maker_item: BUILDER.item, maker_article_url: BUILDER_ARTICLE },
      { maker_item: SCULPTOR.item, maker_article_url: null },
    ]);
    expect(await viewOf(artMuseums)).toEqual([{ ...BUILDER, article: BUILDER_ARTICLE }, SCULPTOR]);
  });

  it('writes an article that arrives on a list a curator claimed, and keeps the curator\'s list (#2712)', async () => {
    await ungated(async () => {
      await upsertExperienceRecord({ ...params(artMuseums, PLACE_QID, 'Fixture Memorial'), makers: [BUILDER] });
      await pool.query(`UPDATE experiences SET curated_fields = ARRAY['makers']::varchar[] WHERE id = $1`, [PLACE]);
      const result = await upsertExperienceRecord({
        ...params(artMuseums, PLACE_QID, 'Fixture Memorial'), makers: [{ ...BUILDER, article: BUILDER_ARTICLE }, SCULPTOR],
      });
      expect((await pool.query<{ maker_item: string; maker_article_url: string | null }>(
        'SELECT maker_item, maker_article_url FROM experience_makers WHERE experience_id = $1 ORDER BY ordinal', [PLACE],
      )).rows).toEqual([{ maker_item: BUILDER.item, maker_article_url: BUILDER_ARTICLE }]);
      expect(result.changeSet.curatedConflicts).toEqual([expect.objectContaining({ field: 'makers', curatedConflict: true })]);
    });
  });

  it('gives a curator\'s maker with an item the article the place holds for it, and a typed name none (#2712)', async () => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const locked = await lockExperience(client, PLACE);
      if (!locked) throw new Error('fixture place not found');
      await writeMakers(client, locked.lock, [{ ...BUILDER, article: BUILDER_ARTICLE }]);
      // The dialog sends the item it kept and no address; a name typed by hand has no item.
      const sent = [{ item: BUILDER.item, label: BUILDER.label, role: 'architect' as const }, { label: 'Fixture Mason', role: 'engineer' as const }];
      const filled = await withHeldArticles(client, PLACE, sent);
      expect(filled).toEqual([{ ...sent[0], article: BUILDER_ARTICLE }, sent[1]]);
      await writeMakers(client, locked.lock, filled);
      expect(await heldMakers(client, PLACE)).toEqual(filled);
      // A run took the article off the row while a source's view still names it: the row answers.
      // An item the rows do not name takes the view's.
      await writeMakers(client, locked.lock, [sent[0]]);
      await client.query(
        `UPDATE source_records SET reported_makers = $2::jsonb WHERE experience_id = $1 AND kind_id IS NOT NULL`,
        [PLACE, JSON.stringify([{ ...BUILDER, article: BUILDER_ARTICLE }, { ...SCULPTOR, article: SCULPTOR_ARTICLE }])],
      );
      expect(await withHeldArticles(client, PLACE, [sent[0], SCULPTOR])).toEqual([sent[0], { ...SCULPTOR, article: SCULPTOR_ARTICLE }]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  });

  it('refuses an article that is no English Wikipedia page, or one on a maker with no item', async () => {
    await pool.query(
      `INSERT INTO experience_makers (experience_id, ordinal, maker_item, maker_label, role) VALUES ($1, 0, $2, 'Fixture Builder', 'architect')`,
      [PLACE, BUILDER.item],
    );
    await expect(pool.query(
      `UPDATE experience_makers SET maker_article_url = 'https://fr.wikipedia.org/wiki/X' WHERE experience_id = $1`, [PLACE],
    )).rejects.toMatchObject({ code: '23514' });
    await expect(pool.query(
      `UPDATE experience_makers SET maker_item = NULL, maker_article_url = $2 WHERE experience_id = $1`, [PLACE, BUILDER_ARTICLE],
    )).rejects.toMatchObject({ code: '23514' });
  });

  it('matches a curator\'s answer to the same makers in another order, and to nothing else', async () => {
    const answers = async (field: string, answered: unknown, proposed: unknown) => (await pool.query<{ same: boolean }>(
      `SELECT ${answeredValueSql('$1::text', '$2::jsonb', '$3::jsonb')} AS same`,
      [field, JSON.stringify(answered), proposed === undefined ? null : JSON.stringify(proposed)],
    )).rows[0].same;
    expect(await answers('makers', [BUILDER, SCULPTOR], [SCULPTOR, BUILDER])).toBe(true);
    expect(await answers('makers', [BUILDER, SCULPTOR], [{ ...SCULPTOR, label: 'Fixture Sculptor (re-worded)' }, BUILDER])).toBe(true);
    expect(await answers('makers', [BUILDER, SCULPTOR], [BUILDER])).toBe(false);
    expect(await answers('makers', [BUILDER], [{ ...BUILDER, role: 'engineer' }])).toBe(false);
    expect(await answers('makers', null, undefined)).toBe(true);
    // Every other field is matched as it was, by its value as stored.
    expect(await answers('subjects.depicts', ['Q1', 'Q2'], ['Q2', 'Q1'])).toBe(false);
  });

  it('is refused on the place\'s metadata by the database, as every kind\'s own fact was', async () => {
    for (const key of ['year', 'creators']) {
      await expect(pool.query(
        `UPDATE experiences SET metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object($2::text, 1) WHERE id = $1`,
        [PLACE, key],
      )).rejects.toMatchObject({ code: '23514' });
    }
  });
});
