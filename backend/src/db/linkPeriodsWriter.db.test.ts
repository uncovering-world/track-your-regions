import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { PoolClient } from 'pg';
import { periodOf } from '@tyr/shared/lifetime';
import { pool } from './index.js';
import { lockExperience, type LockedExperience } from './experienceWriter.js';
import { randomUUID } from 'node:crypto';
import { writeLinkPeriods, writeLinkView, type LinkPeriod } from './linkPeriodsWriter.js';
import { applyHeldPartWrites, planHeldPartWrites } from '../controllers/experience/publishHeldParts.js';
import { linkStoodOnSql } from './readerPredicates.js';
import { writeLinkTimes } from '../services/sync/museum/linkPeriodWrites.js';
import { upsertVenueTreasures } from '../services/sync/museum/treasureWriter.js';
import type { ContentsByKind, ProcessedContent } from '../services/sync/types.js';

/**
 * A work's time at a place, held as periods on its link (#2622, ADR-0217
 * decision 4), executed against PostgreSQL: what the schema refuses, what it
 * derives, and what a read as of a date finds.
 *
 * The Isabella Stewart Gardner Museum held *The Concert* from 1892 and *The
 * Storm on the Sea of Galilee*, undated, until the theft of 18 March 1990.
 * Guernica hung at MoMA from 1939 to 1981, and has been at the Reina Sofía
 * since 1992. Ids and references are the fixture's own, deleted before and
 * after.
 */

const GARDNER = 9751;
const MOMA = 9752;
const WORKS = { concert: 'Q975100101', storm: 'Q975100102', guernica: 'Q975200101' };
const link: Record<keyof typeof WORKS, number> = { concert: 0, storm: 0, guernica: 0 };
const work: Record<keyof typeof WORKS, number> = { concert: 0, storm: 0, guernica: 0 };
let museums = 0;

const on = (year: number, month: number | null = null, day: number | null = null, property: string | null = 'P276') =>
  ({ year, month, day, span: null, circa: false, property, statement: null });
const THEFT = on(1990, 3, 18);
const CONCERT: LinkPeriod[] = [{ from: on(1892), ended: true, until: THEFT, ending: 'lost' }];
const STORM: LinkPeriod[] = [{ from: null, ended: true, until: on(1990, 3, 18, 'P195'), ending: 'lost' }];

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [[GARDNER, MOMA]]);
  await pool.query('DELETE FROM treasures WHERE external_id = ANY($1::text[])', [Object.values(WORKS)]);
}

/** Run `write` in a transaction holding `id`'s lock, and commit it. */
async function underLock<T>(id: number, write: (client: PoolClient, lock: LockedExperience) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const locked = await lockExperience(client, id);
    if (!locked) throw new Error(`no place ${id}`);
    const out = await write(client, locked.lock);
    await client.query('COMMIT');
    return out;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

const periods = (name: keyof typeof WORKS, list: LinkPeriod[]) => underLock(name === 'guernica' ? MOMA : GARDNER,
  (client, lock) => writeLinkPeriods(client, lock, link[name], list, { sourceId: museums, decidedBy: null }));

const hereToday = async (name: keyof typeof WORKS) => (await pool.query<{ here_today: boolean }>(
  'SELECT here_today FROM experience_treasures WHERE id = $1', [link[name]],
)).rows[0].here_today;

/** Rows written past the writer's own check, so the schema's is the one asked; the error's code, or null. */
async function raw(linkId: number, rows: string): Promise<string | null> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`INSERT INTO experience_treasure_periods (link_id, ordinal, from_year, ended, until_year, source_id) VALUES ${rows}`.replaceAll('$link', String(linkId)));
    await client.query('COMMIT');
    return null;
  } catch (error) {
    await client.query('ROLLBACK');
    return (error as { code?: string }).code ?? 'unknown';
  } finally {
    client.release();
  }
}

/** The fixture's works the Gardner held on a day, as a read as of a date asks it. */
const stoodAt = async (year: number) => (await pool.query<{ external_id: string }>(
  `SELECT t.external_id FROM experience_treasures et JOIN treasures t ON t.id = et.treasure_id
    WHERE et.experience_id = $1 AND ${linkStoodOnSql('et', '$2')} ORDER BY t.external_id`,
  [GARDNER, periodOf({ year, month: 6, day: 1, span: null, circa: false }).first],
)).rows.map(row => row.external_id);

beforeEach(async () => {
  await clear();
  museums = (await pool.query<{ id: number }>("SELECT id FROM experience_sources WHERE name = 'Art Museums'")).rows[0].id;
  for (const [id, name, qid] of [[GARDNER, 'Isabella Stewart Gardner Museum', 'Q9751001'], [MOMA, 'Museum of Modern Art', 'Q9752001']] as const) {
    await pool.query(
      `INSERT INTO experiences (id, source_id, external_id, name, location)
       VALUES ($1, $2, $3, $4, ST_SetSRID(ST_MakePoint(-71.099, 42.338), 4326))`, [id, museums, qid, name],
    );
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, $2, 'auto', NOW() FROM experience_sources s WHERE s.id = $3`, [id, qid, museums],
    );
  }
  for (const [name, ref] of Object.entries(WORKS) as [keyof typeof WORKS, string][]) {
    work[name] = (await pool.query<{ id: number }>(
      `INSERT INTO treasures (external_id, name, treasure_type, curation_state) VALUES ($1, $1, 'painting', 'auto') RETURNING id`, [ref],
    )).rows[0].id;
    link[name] = (await pool.query<{ id: number }>(
      `INSERT INTO experience_treasures (experience_id, treasure_id, curation_state) VALUES ($1, $2, 'auto') RETURNING id`,
      [name === 'guernica' ? MOMA : GARDNER, work[name]],
    )).rows[0].id;
  }
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a link holds when the work was there (#2622)', () => {
  it('derives here_today: a link with no period is here, one whose every period ended is not', async () => {
    expect(await hereToday('concert')).toBe(true);
    await periods('concert', CONCERT);
    expect(await hereToday('concert')).toBe(false);
    await periods('concert', []);
    expect(await hereToday('concert')).toBe(true);
  });

  it('finds both works at the Gardner in 1985 and neither in 2000', async () => {
    await periods('concert', CONCERT);
    await periods('storm', STORM);
    expect(await stoodAt(1985)).toEqual([WORKS.concert, WORKS.storm]);
    expect(await stoodAt(2000)).toEqual([]);
  });

  it('refuses two periods that share a day: Guernica at MoMA from 1939 to 1981, and again from 1958', async () => {
    const overlap = `($link, 1, 1939, true, 1981, ${museums}), ($link, 2, 1958, false, NULL, ${museums})`;
    expect(await raw(link.guernica, overlap)).toBe('23P01');
    await expect(periods('guernica', [
      { from: on(1939), ended: true, until: on(1981), ending: 'moved' },
      { from: on(1958), ended: false, until: null, ending: null },
    ])).rejects.toThrow(/two periods overlap/);
    // Had it come back in 1992, the second period would stand.
    expect(await raw(link.guernica, `($link, 1, 1939, true, 1981, ${museums}), ($link, 2, 1992, false, NULL, ${museums})`)).toBeNull();
  });

  it('refuses an end after today', async () => {
    const next = new Date().getUTCFullYear() + 1;
    expect(await raw(link.guernica, `($link, 1, 1939, true, ${next}, ${museums})`)).toBe('23514');
    await expect(periods('guernica', [{ from: on(1939), ended: true, until: on(next), ending: 'moved' }])).rejects.toThrow(/not a date|future/);
  });

  it('does not ask again a departure a curator kept the work here against', async () => {
    const view = { linkId: link.concert, treasureId: work.concert, name: 'The Concert', ref: WORKS.concert, seen: true, fresh: false, periods: CONCERT };
    const asked = await underLock(GARDNER, (client, lock) => writeLinkTimes(client, lock, { sourceId: museums, readAt: '2026-12-01' }, [view]));
    // Asked with where it was read: the work's item, the location statement that ended, the day.
    expect(asked).toEqual([expect.objectContaining({ fields: [expect.objectContaining({
      field: 'periods', held: true, evidence: { door: 'wikidata', of: WORKS.concert, statement: 'P276', readAt: '2026-12-01' },
    })] })]);
    expect(await hereToday('concert')).toBe(true);

    await pool.query(
      `INSERT INTO experience_held_decisions (experience_id, treasure_id, field, answer, value)
       VALUES ($1, $2, 'periods', 'refused', $3::jsonb)`, [GARDNER, work.concert, JSON.stringify(CONCERT)],
    );
    const again = await underLock(GARDNER, (client, lock) => writeLinkTimes(client, lock, { sourceId: museums }, [view]));
    expect(again).toEqual([]);
    expect(await hereToday('concert')).toBe(true);
  });

  it('publishes on a yes the periods the card showed, whatever the source\'s view became since', async () => {
    const curator = (await pool.query<{ id: number }>(
      `INSERT INTO users (uuid, display_name) VALUES ($1, 'A curator') RETURNING id`, [randomUUID()],
    )).rows[0].id;
    const run = (await pool.query<{ id: number }>(
      `INSERT INTO experience_sync_logs (source_id, status, completed_at) VALUES ($1, 'success', NOW()) RETURNING id`, [museums],
    )).rows[0].id;
    try {
      // The card asks the theft; a later pass read the Concert as here again before the curator answered.
      await underLock(GARDNER, (client, lock) => writeLinkView(client, lock, link.concert, museums, []));
      const contents = { treasures: { added: [], withdrawn: [], returned: [], changed: [{
        item: { name: WORKS.concert, ref: WORKS.concert },
        fields: [{ field: 'periods', old: null, new: CONCERT, significance: 'minor', curatedConflict: false, held: true }],
      }] } } as unknown as ContentsByKind;

      await underLock(GARDNER, async (client, lock) => applyHeldPartWrites(
        client, lock, await planHeldPartWrites(client, GARDNER, contents, new Map(), null, run), curator,
      ));

      expect(await hereToday('concert')).toBe(false);
      const written = await pool.query<{ until_year: number; decided_by: number }>(
        'SELECT until_year, decided_by FROM experience_treasure_periods WHERE link_id = $1', [link.concert],
      );
      expect(written.rows).toEqual([{ until_year: 1990, decided_by: curator }]);
    } finally {
      await pool.query('DELETE FROM experience_treasure_periods WHERE link_id = $1', [link.concert]);
      await pool.query('DELETE FROM experience_sync_logs WHERE id = $1', [run]);
      await pool.query('DELETE FROM users WHERE id = $1', [curator]);
    }
  });

  it('links a work the run reads as gone with its end in one go: never on today\'s list, never an arrival or a return', async () => {
    // The Concert's link was marked when no statement placed it at the Gardner; the Storm has none yet.
    await pool.query('UPDATE experience_treasures SET missing_since = NOW() WHERE id = $1', [link.concert]);
    await pool.query('DELETE FROM experience_treasures WHERE id = $1', [link.storm]);
    const left = (ref: string, name: string, periods: LinkPeriod[]): ProcessedContent => ({
      externalId: ref, name, treasureType: 'painting', artists: [], made: null, imageUrl: null, sitelinksCount: 40,
      linkPeriods: periods,
    });

    const delta = await upsertVenueTreasures(
      GARDNER,
      [left(WORKS.concert, 'The Concert', CONCERT), left(WORKS.storm, 'The Storm on the Sea of Galilee', STORM)],
      { fetched: new Map(), stored: new Map() },
      { syncLogId: null, withdrawalSkippedReason: null, sourceId: museums, readAt: '2026-12-01' },
      [],
    );

    expect(delta.added).toEqual([]);
    expect(delta.returned).toEqual([]);
    expect(delta.withdrawn).toEqual([]);
    const links = await pool.query<{ external_id: string; missing: boolean; here_today: boolean; periods: number }>(
      `SELECT t.external_id, et.missing_since IS NOT NULL AS missing, et.here_today,
              (SELECT count(*)::int FROM experience_treasure_periods p WHERE p.link_id = et.id) AS periods
         FROM experience_treasures et JOIN treasures t ON t.id = et.treasure_id
        WHERE et.experience_id = $1 ORDER BY t.external_id`, [GARDNER],
    );
    expect(links.rows).toEqual([
      { external_id: WORKS.concert, missing: false, here_today: false, periods: 1 },
      { external_id: WORKS.storm, missing: false, here_today: false, periods: 1 },
    ]);
  });

  it('keeps a curator\'s list theirs after their account is deleted: a run fills no start into it', async () => {
    const curator = (await pool.query<{ id: number }>(
      `INSERT INTO users (uuid, display_name) VALUES ($1, 'A curator') RETURNING id`, [randomUUID()],
    )).rows[0].id;
    try {
      await underLock(GARDNER, (client, lock) => writeLinkPeriods(client, lock, link.storm, STORM, { sourceId: museums, decidedBy: curator }));
      await pool.query('DELETE FROM users WHERE id = $1', [curator]);
      // The Storm with a start: a fill on a run's own list, kept on a curator's.
      const dated = [{ ...STORM[0], from: on(1898) }];
      const view = { linkId: link.storm, treasureId: work.storm, name: 'The Storm', ref: WORKS.storm, seen: false, fresh: false, periods: dated };
      await underLock(GARDNER, (client, lock) => writeLinkTimes(client, lock, { sourceId: museums }, [view]));
      const stored = await pool.query<{ from_year: number | null; decided: boolean }>(
        'SELECT from_year, decided_at IS NOT NULL AS decided FROM experience_treasure_periods WHERE link_id = $1', [link.storm],
      );
      expect(stored.rows).toEqual([{ from_year: null, decided: true }]);
    } finally {
      await pool.query('DELETE FROM users WHERE id = $1', [curator]);
    }
  });

  it('leaves hidden a departed work whose curator says it is here: the source\'s word never puts it back on today\'s list unasked', async () => {
    const curator = (await pool.query<{ id: number }>(
      `INSERT INTO users (uuid, display_name) VALUES ($1, 'A curator') RETURNING id`, [randomUUID()],
    )).rows[0].id;
    try {
      await underLock(GARDNER, (client, lock) => writeLinkPeriods(
        client, lock, link.concert, [{ from: on(1892), ended: false, until: null, ending: null }], { sourceId: museums, decidedBy: curator },
      ));
      await pool.query('UPDATE experience_treasures SET missing_since = NOW() WHERE id = $1', [link.concert]);

      await upsertVenueTreasures(
        GARDNER,
        [{ externalId: WORKS.concert, name: 'The Concert', treasureType: 'painting', artists: [], made: null, imageUrl: null, sitelinksCount: 40, linkPeriods: CONCERT }],
        { fetched: new Map(), stored: new Map() },
        { syncLogId: null, withdrawalSkippedReason: null, sourceId: museums, readAt: '2026-12-01' },
        [],
      );

      const after = await pool.query<{ missing: boolean; here_today: boolean }>(
        'SELECT missing_since IS NOT NULL AS missing, here_today FROM experience_treasures WHERE id = $1', [link.concert],
      );
      expect(after.rows).toEqual([{ missing: true, here_today: true }]);
    } finally {
      await pool.query('DELETE FROM experience_treasure_periods WHERE link_id = $1', [link.concert]);
      await pool.query('DELETE FROM users WHERE id = $1', [curator]);
    }
  });
});
