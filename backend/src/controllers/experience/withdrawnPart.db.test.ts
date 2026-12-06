import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { partOfferedSql } from '../../db/readerPredicates.js';
import { writeComponentLines } from '../../services/sync/componentLineWriter.js';
import { withdrawnPartRecordOpenSql } from './reviewQueuePredicates.js';
import { answerPartRecordStateUnderLock } from './partRecordStateController.js';
import { queryWithdrawn } from './reviewQueueContents.js';

/**
 * A component the World Heritage list stops giving stays shown, on the map and
 * in its site's "k of N", until a curator answers (ADR-0216, #2123), against
 * PostgreSQL: Ancient Thebes as its run writes it, then the list without the
 * Theban Necropolis. The withdrawal is the part's record's, the part stands,
 * and the site's card asks it. Ids are the fixture's own, deleted before and
 * after.
 */

const THEBES = 9970;
const KARNAK = { name: 'Temple of Karnak', ref: '87-001', lon: 32.6573, lat: 25.7188 };
const LUXOR = { name: 'Luxor Temple', ref: '87-002', lon: 32.6390, lat: 25.6995 };
const NECROPOLIS = { name: 'Theban Necropolis', ref: '87-003', lon: 32.6060, lat: 25.7330 };
const TRAVELLER = '00000000-0000-4000-8000-000000009970';

let run: { sourceId: number; syncLogId: number | null };

async function clear(): Promise<void> {
  await pool.query(
    'DELETE FROM experiences WHERE id IN (SELECT part_id FROM experience_parts WHERE whole_id = $1) OR merged_into_id = $1',
    [THEBES],
  );
  await pool.query('DELETE FROM experiences WHERE id = $1', [THEBES]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [TRAVELLER]);
}

beforeEach(async () => {
  await clear();
  const source = (await pool.query<{ id: number; kind_id: number }>(
    `SELECT id, kind_id FROM experience_sources WHERE name = 'UNESCO World Heritage Sites'`,
  )).rows[0];
  run = { syncLogId: null, sourceId: source.id };
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, 'Ancient Thebes (withdrawal fixture)', ST_SetSRID(ST_MakePoint(32.65, 25.71), 4326))`,
    [THEBES],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     VALUES ($1, $2, $3, '9970', 'auto', NOW())`,
    [THEBES, source.kind_id, source.id],
  );
});

afterAll(async () => {
  await clear();
  await pool.end();
});

/** The Theban Necropolis's line: its record in Ancient Thebes, and its part. */
async function necropolis() {
  const { rows } = await pool.query<{
    part_id: number; record_id: number; ordinal: number | null; record_state: string;
    record_missing: Date | null; listing: string; offered: boolean; asked: boolean;
  }>(
    `SELECT p.part_id, rec.id AS record_id, rec.listing_ordinal AS ordinal, rec.curation_state AS record_state,
            rec.missing_since AS record_missing, rec.source_membership AS listing,
            ${partOfferedSql('e')} AS offered, ${withdrawnPartRecordOpenSql('rec', 'e')} AS asked
       FROM experience_parts p
       JOIN experiences e ON e.id = p.part_id
       JOIN source_records rec ON rec.experience_id = p.part_id AND rec.whole_id = p.whole_id AND rec.source_id = 10
      WHERE p.whole_id = $1 AND rec.external_id = $2`,
    [THEBES, NECROPOLIS.ref],
  );
  return rows[0];
}

/** Whether the part is gone: its standing periods say so (ADR-0217 decision 5). */
async function partGone(partId: number): Promise<boolean> {
  const { rows } = await pool.query<{ gone: boolean }>(`SELECT e.gone FROM experiences e WHERE e.id = $1`, [partId]);
  return rows[0].gone;
}

describe('a component the list stops giving stays shown until a curator answers', () => {
  /** A curator's verdict on the necropolis's record, as the withdrawn card sends it. */
  async function answer(
    verdict: { membership?: 'former' | 'present'; gone?: boolean },
    expected: { membership: 'former' | 'present'; gone: boolean; flagged: boolean }
      = { membership: 'present', gone: false, flagged: true },
  ) {
    const curator = (await pool.query<{ id: number }>(
      `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A traveller', 'user')
       ON CONFLICT (uuid) DO UPDATE SET display_name = EXCLUDED.display_name RETURNING id`, [TRAVELLER],
    )).rows[0].id;
    const { record_id } = await necropolis();
    return answerPartRecordStateUnderLock(record_id, THEBES, curator, null, {
      ...verdict, expected,
    });
  }

  beforeEach(async () => {
    await writeComponentLines(THEBES, [KARNAK, LUXOR, NECROPOLIS], run);
    await writeComponentLines(THEBES, [KARNAK, LUXOR], run);
  });

  it('keeps the dropped line standing and shown, writes the withdrawal on its record, and asks it there', async () => {
    expect(await necropolis()).toMatchObject({ ordinal: null, listing: 'present', offered: true, asked: true });
    expect((await necropolis()).record_missing).not.toBeNull();
  });

  it("asks it on the site's withdrawn card as a line keyed on the record", async () => {
    const { part_id, record_id } = await necropolis();
    const card = await queryWithdrawn({ scopeFilter: 'TRUE', sourceFilter: 'AND TRUE', params: [0], ids: [THEBES] });
    expect(card.rows[0]?.withdrawn_points).toEqual([expect.objectContaining({
      id: part_id, recordId: record_id, externalRef: NECROPOLIS.ref,
      replacedMetres: null, replacedRef: null, visited: false,
    })]);
  });

  it('names the line that replaces it, measured from where its part stands', async () => {
    // A line the list gives under another reference and the same name, whose
    // part a reader is shown: a renumbering an older run wrote as a new part,
    // as Alta's 352 lines stand beside their 352bis ones on the dev catalogue.
    // The withdrawn record holds no view, so its part's name and pin are read.
    const twin = (await pool.query<{ id: number }>(
      `INSERT INTO experiences (name, location)
       VALUES ($1, ST_SetSRID(ST_MakePoint($2, $3), 4326)) RETURNING id`,
      [NECROPOLIS.name, NECROPOLIS.lon + 0.005, NECROPOLIS.lat],
    )).rows[0].id;
    await pool.query(
      `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, reported_name, reported_location,
                                   curation_state, published_at)
       VALUES ($1, $2, 10, '87-004', $3, ST_SetSRID(ST_MakePoint($4, $5), 4326), 'verified', NOW())`,
      [twin, THEBES, NECROPOLIS.name, NECROPOLIS.lon + 0.005, NECROPOLIS.lat],
    );
    const card = await queryWithdrawn({ scopeFilter: 'TRUE', sourceFilter: 'AND TRUE', params: [0], ids: [THEBES] });
    const [line] = card.rows[0]?.withdrawn_points ?? [];
    expect(line).toMatchObject({ externalRef: NECROPOLIS.ref, replacedRef: '87-004' });
    // About 500 m east at this latitude.
    expect(line.replacedMetres).toBeGreaterThan(450);
    expect(line.replacedMetres).toBeLessThan(550);
  });

  it('refuses a verdict sent under a place the record does not answer under', async () => {
    const { record_id, part_id } = await necropolis();
    const outcome = await answerPartRecordStateUnderLock(record_id, part_id, 1, null, {
      membership: 'former', expected: { membership: 'present', gone: false, flagged: true },
    });
    expect(outcome.refusal?.status).toBe(404);
    expect(await necropolis()).toMatchObject({ listing: 'present', asked: true });
  });

  it('refuses the same verdict sent twice', async () => {
    await answer({ membership: 'former' });
    const again = await answer({ membership: 'former' });
    expect(again.refusal?.status).toBe(409);
  });

  it('clears the withdrawal, and the question, when the list gives the line again', async () => {
    await writeComponentLines(THEBES, [KARNAK, LUXOR, NECROPOLIS], run);

    expect(await necropolis()).toMatchObject({ record_missing: null, offered: true, asked: false });
    expect((await necropolis()).ordinal).not.toBeNull();
  });

  it('refuses former on a line the list still gives, writing nothing', async () => {
    await writeComponentLines(THEBES, [KARNAK, LUXOR, NECROPOLIS], run);
    const outcome = await answer({ membership: 'former' }, { membership: 'present', gone: false, flagged: false });

    expect(outcome.refusal?.status).toBe(409);
    expect(await necropolis()).toMatchObject({ listing: 'present', record_missing: null, offered: true });
  });

  it('hides the part once a curator answers former, on its record', async () => {
    const outcome = await answer({ membership: 'former' });

    expect(outcome.refusal).toBeUndefined();
    const after = await necropolis();
    expect(after).toMatchObject({ listing: 'former', offered: false, asked: false });
    expect(after.record_missing).not.toBeNull();
  });

  it('writes gone on the part\'s standing, the record keeping its mark', async () => {
    await answer({ gone: true });

    const { part_id } = await necropolis();
    expect(await partGone(part_id)).toBe(true);
    expect(await necropolis()).toMatchObject({ asked: false, listing: 'present' });
    expect((await necropolis()).record_missing).not.toBeNull();
  });

  it('shows the part again when a curator takes former back: still listed', async () => {
    expect((await answer({ membership: 'former' })).result?.offeredToReaders).toBe(false);

    const taken = await answer({ membership: 'present' }, { membership: 'former', gone: false, flagged: true });

    expect(taken.refusal).toBeUndefined();
    expect(taken.result?.offeredToReaders).toBe(true);
    expect(await necropolis()).toMatchObject({ listing: 'present', record_missing: null, offered: true });
  });

  it('shows the part again when a curator takes gone back, and asks again while the list leaves it out', async () => {
    expect((await answer({ gone: true })).result?.offeredToReaders).toBe(false);

    const taken = await answer({ gone: false }, { membership: 'present', gone: true, flagged: true });

    expect(taken.refusal).toBeUndefined();
    expect(taken.result?.offeredToReaders).toBe(true);
    const { part_id } = await necropolis();
    expect(await partGone(part_id)).toBe(false);
    // Still standing says nothing of the list, which still leaves the line out.
    expect(await necropolis()).toMatchObject({ offered: true, listing: 'present', asked: true });
    expect((await necropolis()).record_missing).not.toBeNull();
  });

  it('takes the mark off the record on a false alarm, the part still shown', async () => {
    await answer({ membership: 'present' });

    expect(await necropolis()).toMatchObject({ record_missing: null, offered: true, asked: false });
  });
});

describe('a line the list gives under another part of the site is no move', () => {
  it('keeps the old part standing, withdrawn on its record, when a run already made the line a part of its own', async () => {
    // A run before #2182 read the renumbered necropolis as a new component and made it a part of its own.
    const renumbered = { ...NECROPOLIS, ref: '87-004', lat: NECROPOLIS.lat + 0.05 };
    await writeComponentLines(THEBES, [KARNAK, LUXOR, NECROPOLIS], run);
    await writeComponentLines(THEBES, [KARNAK, LUXOR, NECROPOLIS, renumbered], run);
    await writeComponentLines(THEBES, [KARNAK, LUXOR, renumbered], run);

    expect(await necropolis()).toMatchObject({ listing: 'present', offered: true, asked: true });
    expect((await necropolis()).record_missing).not.toBeNull();
  });
});

describe('a component nobody has read goes when the list stops giving it', () => {
  it('marks the record of an unread part withdrawn, asking nothing', async () => {
    // Under the World Heritage source's gate, the site's new parts arrive unread.
    const gated = (await pool.query<{ requires_curation: boolean }>(
      'SELECT requires_curation FROM experience_sources WHERE id = $1', [run.sourceId],
    )).rows[0].requires_curation;
    await pool.query('UPDATE experience_sources SET requires_curation = TRUE WHERE id = $1', [run.sourceId]);
    try {
      await writeComponentLines(THEBES, [KARNAK, LUXOR, NECROPOLIS], run);
      await writeComponentLines(THEBES, [KARNAK, LUXOR], run);
    } finally {
      await pool.query('UPDATE experience_sources SET requires_curation = $2 WHERE id = $1', [run.sourceId, gated]);
    }

    const after = await necropolis();
    expect(after).toMatchObject({ record_state: 'pending', asked: false });
    expect(after.record_missing).not.toBeNull();
  });
});
