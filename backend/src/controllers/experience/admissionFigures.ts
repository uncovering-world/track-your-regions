/**
 * The tests a kind's rule weighed a membership by (#2650, #2179): what a
 * curator reads in the refused and the arriving card's "Why it is in" row.
 *
 * GET /api/experiences/review/admission-figures/:membershipId
 *
 * Answered only for a membership whose place the caller may be shown, a 404
 * otherwise, as the kind neighbours' read does.
 *
 * - **The place**: what the rule read where its code carries the figures
 *   (`below-world-bars`, `admitted-by-a-mark`), so Aqua Claudia's card shows
 *   the 24 editions and 45,185 readers the run refused it at; otherwise the
 *   membership's fame as last measured (`membership_fame`), its readers and
 *   guide's mark only where a reading is dated (ADR-0175 decision 6).
 * - **The bars**: the world tier's of the run that last saw the membership
 *   (`last_seen_sync_log_id`), the run that judged it. A refusal a later run
 *   upholds is not seen again by it, so where that run read no pool the bars
 *   are the newest a live run of the membership's source read since; none
 *   where no run did.
 * - **The tests** (#2179): the world tier's against those bars, the
 *   surroundings tier's as the run kept them on the reason, and the place's
 *   Wikipedia languages.
 * - **The kind's best-known place** by each signal, the far end of each world
 *   test's strip: over the kind's memberships readers are offered, computed
 *   per read, since a curator's read is rare. About 25 ms on dev over
 *   Squares & streets and Archaeology.
 * - **The best place within the radius** by each signal, the far end of each
 *   surroundings test's strip, as the run kept it on the reason
 *   (`nearbyTopKeys`, #2783): a local line is drawn on a local scale, never
 *   on one that ends at a cathedral 2,000 km away.
 */

import type { z } from 'zod/v4';
import { nearbyTopKeys, type AdmissionCode, type AdmissionEvidence, type NearbySignal } from '@tyr/shared/admission';
import { editionHost } from '@tyr/shared/wikipedia';
import type { AdmissionFigures } from '../../api/responses/admissionFigures.js';
import { pool } from '../../db/index.js';
import { claimedSql } from '../../db/claims.js';
import { FAME, MEMBERSHIPS, membershipOfferedSql } from '../../db/membership.js';
import { notFound } from '../../middleware/errorHandler.js';
import { yearInWordsSql } from '../../services/sync/places/worldMemory.js';
import { editionUrl } from '../../services/wikipediaEditionNames.js';
import type { guideArticlesParamSchema } from '../../types/guideArticlesSchema.js';
import { shownToCallerSql, type CallerParams } from './partRecordRead.js';
import { admissionMinimums } from './admissionMinimums.js';

/** Something that answers a query: the pool, or a client inside a transaction. */
interface Queryable {
  query: typeof pool.query;
}

/** The codes whose evidence holds the place's figures as the rule read them (`worldBars.ts`). */
const FIGURED: readonly AdmissionCode[] = ['below-world-bars', 'admitted-by-a-mark'];

/** The kind's best-known place by each signal, as the read finds it. */
interface BestRow { value: number; name: string }

/** The place's own figures, as the world tier reads them. */
interface PlaceFigures {
  editions: number | null;
  readers: number | null;
  guide: boolean | null;
  atlas: boolean | null;
  heritage: boolean | null;
}

/** The world tier's bars of the run that judged the membership, and the readership year they were read on. */
interface Bars {
  runId: number;
  pool: number;
  fromLastSeenRun: boolean;
  editions: number;
  readers: number | null;
  guidedReaders: number | null;
  year: string | null;
}

interface FiguresRow {
  pinned: boolean;
  museum_rule: boolean;
  admission: 'admitted' | 'refused';
  tier: 'world' | 'surroundings' | null;
  admission_code: AdmissionCode | null;
  admission_evidence: AdmissionEvidence | null;
  wikipedia_editions: number | null;
  readers: number | null;
  readers_read: boolean;
  guide_editions: number | null;
  guides_read: boolean;
  item: string | null;
  bars: Bars | null;
  best: Record<'editions' | 'readers', BestRow | null>;
  languages: { wiki: string; title: string }[];
}

const asCount = (value: unknown): number | null => (typeof value === 'number' ? value : null);
const asText = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);
const asMark = (value: unknown): boolean | null => (typeof value === 'boolean' ? value : null);

/** The place's figures: the rule's reading where its code carries one, else the fame as last measured. */
function placeOf(row: FiguresRow): PlaceFigures {
  if (row.admission_code !== null && FIGURED.includes(row.admission_code) && row.admission_evidence) {
    const read = row.admission_evidence;
    return {
      editions: asCount(read.editions), readers: asCount(read.readers),
      guide: asMark(read.guide), atlas: asMark(read.atlas), heritage: asMark(read.heritage),
    };
  }
  return {
    editions: row.wikipedia_editions,
    readers: row.readers_read ? row.readers : null,
    guide: row.guides_read && row.guide_editions !== null ? row.guide_editions > 0 : null,
    atlas: null,
    heritage: null,
  };
}

/** Whether a figure reaches a line, neither unread. */
const reaches = (value: number | null, line: number | null): boolean => value !== null && line !== null && value >= line;

/**
 * The world tier's tests: the editions and readers against their bars, and the
 * marks a guide or a list gives with the readers they open. Atlas Obscura's
 * "no" stands only where the run says it asked (`atlasAsked`): a reason kept
 * before runs said so wrote "no" for a place it never asked, so a place a guide
 * already names is never shown as unlisted. A "yes" is a listing either way.
 */
function worldOf(row: FiguresRow, place: PlaceFigures): AdmissionFigures['world'] {
  const { bars, best } = row;
  if (!bars) return null;
  const read = row.admission_code !== null && FIGURED.includes(row.admission_code) ? row.admission_evidence : null;
  const atlas = place.atlas === true || read?.atlasAsked === true ? place.atlas : null;
  const page = typeof read?.atlasId === 'string' && ATLAS_ID.test(read.atlasId) ? `https://www.atlasobscura.com/places/${read.atlasId}` : null;
  const marked = place.guide === true || atlas === true || place.heritage === true;
  return {
    basis: { runId: bars.runId, pool: bars.pool, fromLastSeenRun: bars.fromLastSeenRun },
    tests: [
      { signal: 'editions', value: place.editions, line: bars.editions, passed: reaches(place.editions, bars.editions), best: best.editions },
      { signal: 'readers', value: place.readers, line: bars.readers, passed: reaches(place.readers, bars.readers), best: best.readers },
    ],
    named: {
      guide: place.guide, guides: row.guides_read ? row.guide_editions : null, atlas, atlasUrl: atlas ? page : null,
      heritage: place.heritage, readersLine: bars.guidedReaders, passed: marked && reaches(place.readers, bars.guidedReaders),
    },
    year: bars.year,
  };
}

/** An Atlas Obscura place ID, as the last part of its page's address: `trevi-fountain`. */
const ATLAS_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** The surroundings tier's codes, whose evidence holds what it read of the place. */
const NEARBY_CODES: readonly AdmissionCode[] = [
  'admitted-surroundings', 'stays-surroundings', 'kept-surroundings-unread', 'below-surroundings-cut',
  'under-surroundings-editions', 'under-surroundings-readers', 'too-few-neighbours',
];

/** The surroundings tier's code the reason carries: its own, or the one kept beside a world refusal; null for none. */
function nearbyCode(row: FiguresRow): AdmissionCode | null {
  const code = row.admission_code;
  if (code !== null && NEARBY_CODES.includes(code)) return code;
  const beside = code === 'below-world-bars' ? row.admission_evidence?.nearby : null;
  return NEARBY_CODES.find((known) => known === beside) ?? null;
}

/**
 * What the surroundings tier read of the place, as the run kept it on its
 * reason: the tier's own (a place it admitted, holds or refused), or beside a
 * world refusal (`nearby`, #2179). Not needed where the world tier let it in;
 * unread where the run kept nothing.
 */
function nearbyOf(row: FiguresRow): AdmissionFigures['nearby'] {
  // A kind with no tiers (World Heritage Sites, Art Museums) has no surroundings tier.
  if (!row.bars && row.tier === null) return null;
  const evidence = row.admission_evidence ?? {};
  const code = nearbyCode(row);
  if (code === null) {
    const notNeeded = row.admission === 'admitted' && row.tier === 'world';
    return { read: notNeeded ? 'notNeeded' : 'unread', radiusKm: null, best: null, neighbours: null, tooFew: null, along: false, minimums: [], tests: [] };
  }
  const base = {
    radiusKm: asCount(evidence.radius), best: asCount(evidence.best), neighbours: asCount(evidence.neighbours),
    tooFew: null, along: false, minimums: admissionMinimums(code, evidence),
  };
  if (base.minimums.some(test => test.result === 'failed')) return { ...base, read: 'read', tests: [] };
  if (code === 'too-few-neighbours') return { ...base, read: 'read', tooFew: asCount(evidence.floor), tests: [] };
  const by = Array.isArray(evidence.by) ? evidence.by : [];
  const along = typeof evidence.venuesAlongMetres === 'number';
  const test = (signal: NearbySignal, value: string, median: string, line: string) => ({
    signal, value: asCount(evidence[value]), median: asCount(evidence[median]), line: asCount(evidence[line]),
    passed: by.includes(signal), ...nearbyTop(evidence, signal),
  });
  const tests = [
    test('editions', 'editions', 'editionsReference', 'editionsLine'),
    test('readers', 'readers', 'readersReference', 'readersLine'),
    test('guides', 'guideEditions', 'guideReference', 'guideLine'),
  ];
  if ('venues' in evidence) tests.push(test('venues', 'venues', 'venueReference', 'venueLine'));
  return { ...base, read: 'read', along, tests };
}

/**
 * The best place within the radius by a signal, as the run kept it: its figure
 * and its name, or its item where the subset held no name; none where no place
 * around carried the figure. A reason written before the run kept one says so
 * (`bestUnrecorded`), and never borrows the kind's best in the world.
 */
function nearbyTop(evidence: AdmissionEvidence, signal: NearbySignal): { best: BestRow | null; bestUnrecorded: boolean } {
  const keys = nearbyTopKeys(signal);
  if (!(keys.value in evidence)) return { best: null, bestUnrecorded: true };
  const value = asCount(evidence[keys.value]);
  const name = asText(evidence[keys.name]) ?? asText(evidence[keys.item]);
  return { best: value !== null && name !== null ? { value, name } : null, bestUnrecorded: false };
}

/** The best-known place of the kind by a fame column, among the places readers are offered in it. */
const bestBySql = (column: string, read: string) => `(SELECT json_build_object('value', bf.${column}, 'name', be.name)
               FROM ${MEMBERSHIPS} bn
               JOIN ${FAME} bf ON bf.membership_id = bn.id
               JOIN experiences be ON be.id = bn.experience_id
              WHERE bn.kind_id = asked.kind_id AND ${membershipOfferedSql('bn')} AND ${read}
              ORDER BY bf.${column} DESC, bn.id LIMIT 1)`;

/** The bar of a signal of the pool `p`, its value or null. */
const barSql = (signal: string) => `(SELECT b.value FROM experience_sync_bars b
                WHERE b.sync_log_id = p.sync_log_id AND b.tier = p.tier AND b.signal = '${signal}')`;

/**
 * The membership's tests against its run's bars and its surroundings, through `db`
 * so a spec can measure it inside a transaction it rolls back. `caller` is
 * asked of the place as the neighbours' read asks it; null where none is found.
 */
export async function readAdmissionFigures(
  db: Queryable, membershipId: number, caller: Express.User,
): Promise<AdmissionFigures | null> {
  const asked: CallerParams = { user: '$1', admin: '$3::boolean' };
  // $1 the caller, $2 the membership, $3 whether an admin asks.
  const found = await db.query<FiguresRow>(
    `WITH asked AS (
       SELECT m.id, m.kind_id, m.source_id, m.admission, m.tier, m.admission_code, m.admission_evidence, m.last_seen_sync_log_id,
              ${claimedSql('m', 'admission')} AS pinned,
              EXISTS (SELECT 1 FROM record_rule_reads r WHERE r.record_id = m.id
                        AND r.archaeology_nature IS NOT NULL) AS museum_rule,
              CASE WHEN m.external_id ~ '^Q[0-9]+$' THEN m.external_id END AS item,
              f.wikipedia_editions, f.readers, f.readers_read_at IS NOT NULL AS readers_read,
              f.guide_editions, f.guides_read_at IS NOT NULL AS guides_read
         FROM ${MEMBERSHIPS} m
         JOIN experiences e ON e.id = m.experience_id
         LEFT JOIN ${FAME} f ON f.membership_id = m.id
        WHERE m.id = $2 AND m.kind_id IS NOT NULL AND ${shownToCallerSql('e', asked)}
     )
     SELECT asked.*,
            (SELECT json_build_object('runId', p.sync_log_id, 'pool', p.pool_size,
                                      'fromLastSeenRun', coalesce(p.sync_log_id = asked.last_seen_sync_log_id, false),
                                      'editions', ${barSql('editions')}, 'readers', ${barSql('readers')},
                                      'guidedReaders', ${barSql('guided_readers')}, 'year', ${yearInWordsSql('p')})
               FROM experience_sync_pools p
               JOIN experience_sync_logs l ON l.id = p.sync_log_id
              WHERE l.source_id = asked.source_id AND p.tier = 'world' AND p.sync_log_id >= asked.last_seen_sync_log_id
                AND (p.sync_log_id = asked.last_seen_sync_log_id OR (l.mode = 'live' AND l.status IN ('success', 'partial')))
                AND ${barSql('editions')} IS NOT NULL
              ORDER BY p.sync_log_id = asked.last_seen_sync_log_id DESC, p.sync_log_id DESC LIMIT 1) AS bars,
            json_build_object(
              'editions', ${bestBySql('wikipedia_editions', 'bf.wikipedia_editions > 0')},
              'readers', ${bestBySql('readers', 'bf.readers_read_at IS NOT NULL AND bf.readers > 0')}) AS best,
            coalesce((SELECT json_agg(json_build_object('wiki', w.wiki, 'title', w.title) ORDER BY w.wiki)
                        FROM wikipedia_editions w WHERE w.item = asked.item), '[]'::json) AS languages
       FROM asked`,
    [caller.id, membershipId, caller.role === 'admin'],
  );
  const row = found.rows[0];
  if (!row) return null;
  const world = worldOf(row, placeOf(row));
  const nearby = nearbyOf(row);
  return {
    decision: {
      admitted: row.admission === 'admitted', tier: row.tier, reason: row.admission_code,
      pinned: row.pinned,
      museumRule: row.museum_rule,
      why: row.admission_code === null ? null : { code: row.admission_code, evidence: row.admission_evidence ?? {} },
    },
    world,
    nearby,
    languages: row.languages.map(({ wiki, title }) => ({ host: editionHost(wiki), title, url: editionUrl(wiki, title) })),
  };
}

export async function getAdmissionFigures(
  { params: { membershipId }, caller }: { params: z.output<typeof guideArticlesParamSchema>; caller: Express.User },
): Promise<AdmissionFigures> {
  const figures = await readAdmissionFigures(pool, membershipId, caller);
  if (!figures) throw notFound('Membership not found');
  return figures;
}
