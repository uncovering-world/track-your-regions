/**
 * The curation log as the admin reads it (#611): one curator's acts, and the
 * feed across every curator. Both are one query, `readCurationActivity`, so a
 * filter means the same on either screen.
 */

import type { z } from 'zod/v4';
import type { CurationActivity, CuratorActivity, CuratorActivityEntry } from '../../api/responses/admin.js';
import { actorIdSql, actorNameSql } from '../../db/actorName.js';
import { pool } from '../../db/index.js';
import type {
  ExperienceCurationLogRow, ExperiencesRow, RegionsRow, UsersRow,
} from '../../db/schema.generated.js';
import type {
  curationActivityQuerySchema, curatorActivityQuerySchema, userIdParamSchema,
} from '../../types/index.js';
import { AGAINST_THE_RULE_ACTIONS, EDITED_BY_HAND_ACTIONS, RUN_ACTIONS } from '@tyr/shared/curationLog';
import { actKindNameSql } from '../../db/actKind.js';
import { likeParam } from '../experience/reviewQueueKeys.js';

/** One act of the log as the activity read selects it. */
type ActivityRow = Pick<ExperienceCurationLogRow, 'id' | 'details' | 'created_at' | 'region_id' | 'curator_id'> & {
  action: CuratorActivityEntry['action'];
  experience_id: ExperiencesRow['id'];
  experience_name: ExperiencesRow['name'];
  experience_image_url: ExperiencesRow['image_url'];
  experience_image_credit: unknown;
  kind_id: number | null;
  kind_name: string | null;
  region_name: RegionsRow['name'] | null;
  curator_name: UsersRow['display_name'];
  reason_code: string | null;
  /** Set where the entry stands for a batch (#957): its id, how many places, and the first names. */
  batch_id?: string | null;
  batch_size?: string | number | null;
  batch_names?: string[] | null;
};

/** Key by key, the timestamp as the wire carries it and `details` as the object its action wrote. */
function activityEntryOf(row: ActivityRow): CuratorActivityEntry {
  return {
    id: row.id,
    action: row.action,
    created_at: row.created_at === null ? null : row.created_at.toISOString(),
    details: row.details as CuratorActivityEntry['details'],
    experience_id: row.experience_id,
    experience_name: row.experience_name,
    experience_image_url: row.experience_image_url ?? null,
    experience_image_credit: (row.experience_image_credit ?? null) as CuratorActivityEntry['experience_image_credit'],
    kind_id: row.kind_id ?? null,
    kind_name: row.kind_name ?? null,
    reason_code: (row.reason_code ?? null) as CuratorActivityEntry['reason_code'],
    batch: row.batch_id && row.batch_size
      ? { id: row.batch_id, count: Number(row.batch_size), names: row.batch_names ?? [] }
      : null,
    region_id: row.region_id,
    region_name: row.region_name,
    curator_id: row.curator_id,
    curator_name: row.curator_name,
  };
}

type ActivityFilters = z.output<typeof curationActivityQuerySchema>;

/** The period's counts, as the driver hands a `count(*)` over: a string. */
interface CountsRow {
  entries_total: string;
  against: string;
  turned_away: string;
  kept_out: string;
  edited: string;
  published: string;
}

/**
 * An act the curator gave a reason for (#959): one picked, a note, or the text of
 * a rejection, which its writer keeps as `reason`. A `reason` of another act is
 * the rule's or the catalogue's. A text of blanks and line breaks alone is none,
 * as the row reads it (`curatorWords`).
 */
const WITH_WORDS = `(cl.reason_code IS NOT NULL OR cl.details->>'note' ~ '\\S'
      OR (cl.action = 'rejected' AND cl.details->>'reason' ~ '\\S'))`;

/** How many of a batch's places its entry names; the rest are counted. */
const BATCH_NAMES = 12;

/**
 * A page of the log, newest first, and how many entries the filters keep.
 *
 * A region keeps an act on a place assigned to it or to any region below it,
 * and an act naming such a region (an add or a removal): what happened in
 * Japan this week is about Japan's places, wherever in Japan they sit. `q`
 * keeps the acts on a place whose name holds it. The id breaks a tie between
 * acts one batch wrote in the same instant, so a page boundary never repeats
 * or skips one.
 *
 * A batch is one entry (#957): the acts one click made over many places carry
 * one `batch_id` (`curationLogWriter.ts`), and those of one act read as
 * "Put back 121 places" with their first names, as many considered clicks
 * never do. A considered act carries no batch and is an entry of its own: two
 * of them are never one group, whatever their time. A batch names its kind
 * where every act of it was about one kind, and none where they span several
 * (`kind_id`, #863, #2650). `batchId` reads one batch's own acts, one an
 * entry, which is how its entry opens.
 * A run's own acts are left out: the feed is the curators' and the
 * catalogue's merges, not what each run refused or let in.
 */
async function readCurationActivity(
  { curatorId, action, regionId, since, before, q, batchId, withWords, limit, offset }: ActivityFilters,
): Promise<CuratorActivity> {
  // A run's own acts (#2650, #2682), its refusal of what it had admitted and the
  // arrivals it let in because their end is dated, are the run's report's, read in its
  // history and the place's: one run that refuses or lets in hundreds of places would
  // bury the curators' acts this feed is for. Read by who acted and the act, not by
  // `sync_log_id`: the refusals migration 275 restated name no run.
  const values: unknown[] = [];
  const param = (value: unknown) => { values.push(value); return `$${values.length}`; };
  const where: string[] = [`NOT (cl.actor = 'catalogue' AND cl.action = ANY(${param(RUN_ACTIONS)}::text[]))`];
  // No act is found by an account that waits to be erased, as by one that is gone (ADR-0282).
  if (curatorId !== undefined) {
    where.push(`cl.curator_id = (SELECT id FROM users WHERE id = ${param(curatorId)} AND deletion_requested_at IS NULL)`);
  }
  if (action !== undefined) where.push(`cl.action = ${param(action)}`);
  if (since !== undefined) where.push(`cl.created_at >= ${param(since)}::timestamptz`);
  if (before !== undefined) where.push(`cl.created_at < ${param(before)}::timestamptz`);
  if (q !== undefined) where.push(`e.name ILIKE ${param(likeParam(q))} ESCAPE '\\'`);
  if (batchId !== undefined) where.push(`cl.batch_id = ${param(batchId)}::uuid`);
  if (withWords === 'true') where.push(WITH_WORDS);
  const subtree = regionId === undefined ? null : `subtree AS (
      SELECT id FROM regions WHERE id = ${param(regionId)}
      UNION ALL
      SELECT r.id FROM regions r JOIN subtree s ON r.parent_region_id = s.id
    )`;
  if (regionId !== undefined) {
    where.push(`(cl.region_id IN (SELECT id FROM subtree)
      OR EXISTS (SELECT 1 FROM experience_regions er
                  WHERE er.experience_id = cl.experience_id AND er.region_id IN (SELECT id FROM subtree)))`);
  }
  const filter = where.length ? `WHERE ${where.join(' AND ')}` : '';
  // The acts the filters keep, each with its batch's size and rank, and the entries a
  // page lists: an act, or a batch once. One batch's own acts are each an entry.
  const regionCte = subtree ? subtree + ',' : '';
  const fold = batchId === undefined;
  const ctes = `WITH RECURSIVE ${regionCte}
    acts AS (
      SELECT cl.id, cl.action, cl.created_at, cl.details, cl.curator_id, cl.actor, cl.region_id, cl.experience_id, cl.kind_id,
             cl.batch_id, cl.reason_code, e.name AS experience_name
        FROM experience_curation_log cl
        JOIN experiences e ON cl.experience_id = e.id
        ${filter}
    ),
    -- A batch is its id and its act; an act with no batch is a batch of one, since
    -- NULL = NULL groups nothing. It counts places, not acts: the review feed asks
    -- once per membership (#1264), so one click on a place refused in two kinds
    -- writes two acts on it. A click on one place folds nothing: each of its acts
    -- is an entry with its own kind, as the place's History reads them.
    numbered AS (
      SELECT a.*, dense_rank() OVER (PARTITION BY a.batch_id, a.action ORDER BY a.experience_id) AS place_no
        FROM acts a
    ),
    batched AS (
      SELECT a.id, a.action, a.created_at, a.details, a.curator_id, a.actor, a.region_id, a.experience_id, a.batch_id, a.reason_code,
             CASE WHEN a.batch_id IS NULL OR NOT ${fold} OR max(a.place_no) OVER together = 1 THEN a.kind_id
                  WHEN count(a.kind_id) OVER together = count(*) OVER together
                   AND min(a.kind_id) OVER together = max(a.kind_id) OVER together
                  THEN a.kind_id END AS kind_id,
             CASE WHEN a.batch_id IS NULL OR NOT ${fold} OR max(a.place_no) OVER together = 1 THEN 1 ELSE max(a.place_no) OVER together END AS batch_size,
             CASE WHEN a.batch_id IS NULL OR NOT ${fold} OR max(a.place_no) OVER together = 1 THEN 1
                  ELSE row_number() OVER (together ORDER BY a.created_at DESC, a.id DESC) END AS batch_rank
        FROM numbered a
      WINDOW together AS (PARTITION BY a.batch_id, a.action)
    ),
    entries AS (SELECT * FROM batched WHERE batch_rank = 1),
    -- The period's acts by what an auditor reads them for; a batch counts every place it published.
    counts AS (
      SELECT (SELECT count(*) FROM entries) AS entries_total,
             count(*) FILTER (WHERE action = ANY(${param(AGAINST_THE_RULE_ACTIONS)}::text[])) AS against,
             count(*) FILTER (WHERE action = 'arrival_refused') AS turned_away,
             count(*) FILTER (WHERE action = 'admission_confirmed') AS kept_out,
             count(*) FILTER (WHERE action = ANY(${param(EDITED_BY_HAND_ACTIONS)}::text[])) AS edited,
             count(*) FILTER (WHERE action = 'published') AS published
        FROM acts
    )`;

  // One statement, so the page and its counts read one snapshot: a batch a curator
  // completes between two statements would otherwise fold rows the total already counted.
  const result = await pool.query<ActivityRow & CountsRow>(`${ctes},
    page AS (
    SELECT
      en.id, en.action, en.created_at, en.details, en.reason_code, ${actorIdSql('en.curator_id')} AS curator_id,
      ${actorNameSql("en.actor = 'curator'")} AS curator_name,
      e.id AS experience_id,
      e.name AS experience_name,
      e.image_url AS experience_image_url,
      e.metadata->'imageCredit' AS experience_image_credit,
      en.kind_id,
      ${actKindNameSql('en')} AS kind_name,
      r.id AS region_id,
      r.name AS region_name,
      CASE WHEN en.batch_size > 1 THEN en.batch_id END AS batch_id,
      CASE WHEN en.batch_size > 1 THEN en.batch_size END AS batch_size,
      -- A batch's first names, each place once, read for the page's batches only.
      CASE WHEN en.batch_size > 1 THEN ARRAY(
        SELECT p.experience_name FROM (
          SELECT DISTINCT ON (b.experience_id) b.experience_name, b.created_at, b.id FROM acts b
           WHERE b.batch_id = en.batch_id AND b.action = en.action
           ORDER BY b.experience_id, b.created_at DESC, b.id DESC) p
         ORDER BY p.created_at DESC, p.id DESC LIMIT ${BATCH_NAMES}) END AS batch_names
    FROM entries en
    JOIN experiences e ON en.experience_id = e.id
    LEFT JOIN regions r ON en.region_id = r.id
    LEFT JOIN users u ON en.curator_id = u.id
    ORDER BY en.created_at DESC, en.id DESC
    LIMIT ${param(limit)} OFFSET ${param(offset)}
    )
    -- The counts' one row, with the page's rows beside it, or alone for an empty page.
    SELECT page.*, counts.* FROM counts LEFT JOIN page ON true
    ORDER BY page.created_at DESC, page.id DESC
  `, values);
  const counts = result.rows[0];

  return {
    activity: result.rows.filter((row) => row.id !== null).map(activityEntryOf),
    total: parseInt(counts.entries_total),
    limit,
    offset,
    counts: {
      againstTheRule: parseInt(counts.against),
      arrivalsTurnedAway: parseInt(counts.turned_away),
      keptOutAsTheRuleSaid: parseInt(counts.kept_out),
      editedByHand: parseInt(counts.edited),
      published: parseInt(counts.published),
    },
  };
}

/**
 * One curator's acts, an admin's without an assignment row included (#905).
 * GET /api/admin/curators/:userId/activity
 */
export async function getCuratorActivity(
  { params: { userId }, query }: {
    params: z.output<typeof userIdParamSchema>; query: z.output<typeof curatorActivityQuerySchema>;
  },
): Promise<CuratorActivity> {
  return readCurationActivity({ ...query, curatorId: userId });
}

/**
 * Every curator's acts, and a sync run's own merges, in one feed (#611), with
 * everyone the log names as having acted: the Curators directory lists only
 * who curates now, and an audit is often of someone whose scope was taken back.
 * GET /api/admin/curation-activity
 */
export async function getCurationActivity(
  { query }: { query: z.output<typeof curationActivityQuerySchema> },
): Promise<CurationActivity> {
  const [page, actors] = await Promise.all([
    readCurationActivity(query),
    pool.query<{ id: UsersRow['id']; name: UsersRow['display_name'] }>(`
      SELECT u.id, u.display_name AS name FROM users u
       WHERE u.deletion_requested_at IS NULL AND EXISTS (SELECT 1 FROM experience_curation_log cl WHERE cl.curator_id = u.id)
       ORDER BY u.display_name NULLS LAST, u.id`),
  ]);
  return { ...page, curators: actors.rows };
}
