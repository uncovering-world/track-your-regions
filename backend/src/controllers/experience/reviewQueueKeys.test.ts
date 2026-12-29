/**
 * The keys union: what the one statement says, held to the promises ADR-0051
 * makes about it.
 *
 * The pool is a mock here, so these read the SQL rather than its answer — the
 * shape of the order, which filter each facet ignores, that the search reaches
 * the database as a parameter and never as text. What a mock cannot see (a
 * mistyped column, a join that returns the wrong rows) is the live probe's job,
 * and the module's own doc comment records what it measured.
 */

import { answeringPlaceOfSql, itemHeldSql } from '../../db/placeWholes.js';
import { recordRoughSql } from '../../db/placePins.js';
import { claimedSql } from '../../db/claims.js';
import { describe, it, expect, vi, beforeEach } from 'vitest';

// The admin's kept keys are built against PostgreSQL (reviewQueueKept.db.test.ts); here they are taken as fresh.
vi.mock('./reviewQueueKept.js', () => ({ KEPT_KEYS: 'review_queue_admin_keys', freshAdminKeys: vi.fn(async () => undefined) }));
vi.mock('../../db/index.js', () => ({ pool: { query: vi.fn() } }));

import { pool } from '../../db/index.js';
import { queryQueueKeys, encodeCursor, decodeCursor, KIND_RANK } from './reviewQueueKeys.js';
import { freshAdminKeys } from './reviewQueueKept.js';
import { linkableFindSql, mayBeFindOriginSql } from './siteFinds.js';
import {
  missingOpenSql, refusedOpenSql, arrivalOpenSql, heldOpenSql, withdrawnPartRecordOpenSql, withdrawnContainerOpenSql,
  conflictChangeOpenSql, mergeGroupCardsSql, mergeProposalOpenSql, pairCardSql, pairMembershipSql, visitQuestionOpenSql,
} from './reviewQueuePredicates.js';
import { contentsWaitingSql } from './waitingCounts.js';
import { firstAskedSql } from '../../db/changeFields.js';
import { membershipOfferedSql, recordAnswererSql } from '../../db/membership.js';
import { answer as answerRoute, routeAt } from '../../api/routeTesting.js';
import { experienceCurationRoutes } from '../../routes/experienceRoutes.js';
import { handPlacementAskedSql, handPlacementScopeSql } from './handPlacements.js';
import { seriesQuestionOpenSql } from './seriesQuestionPredicates.js';
import { unplacedWorkOpenSql } from './unplacedWorkPredicates.js';
import { borderAskOpenSql } from './borderAskPredicates.js';

/** The declared routes these specs answer through (ADR-0071). */
const getReviewQueue = routeAt(experienceCurationRoutes, '/review/queue', 'get');

const mockedQuery = pool.query as unknown as ReturnType<typeof vi.fn>;
const base = { userId: 7, isAdmin: false, filters: { sort: 'date' as const, limit: 25 } };

/** An empty page, in the shape the statement returns it. */
function empty() {
  return { rows: [{ page: null, total: 0, facets: null }] };
}

function lastCall(): [string, unknown[]] {
  const call = mockedQuery.mock.calls[0];
  if (!call) throw new Error('the statement was never sent');
  return [String(call[0]), call[1] as unknown[]];
}

/** The text of one CTE, from its own name to the next one's. */
function between(sql: string, from: string, to: string): string {
  const start = sql.indexOf(from);
  const end = sql.indexOf(to);
  expect(start, `no ${from} in the statement`).toBeGreaterThan(-1);
  expect(end, `no ${to} in the statement`).toBeGreaterThan(start);
  return sql.slice(start, end);
}

describe('queryQueueKeys', () => {
  beforeEach(() => {
    mockedQuery.mockReset();
    mockedQuery.mockResolvedValue(empty());
  });

  it('dates every kind by the run that asked it', async () => {
    await queryQueueKeys(base);
    const [sql] = lastCall();
    expect(sql).toContain("'waiting'");          // the three gated kinds collapse to one row per object

    // Each kind's own date expression, so a branch that stopped reading its
    // run — and started reading the neighbouring branch's column, or nothing —
    // fails here rather than reordering the queue quietly.
    const conflict = between(sql, "SELECT 'conflict'::text", "SELECT 'waiting'");
    // Off the run that first asked (ADR-0174), the newest changeset row's own where none is stamped.
    expect(conflict).toContain('q.first_asked_at AS asked_at');
    expect(conflict).toContain('COALESCE(fl.completed_at, l.completed_at) AS first_asked_at');
    expect(conflict).toContain(`(SELECT ${firstAskedSql('ch', 'curatedConflict')} AS run) first`);
    expect(conflict).toContain('LEFT JOIN experience_sync_logs fl ON fl.id = first.run');
    const waiting = between(sql, "SELECT 'waiting'", "SELECT 'withdrawn'");
    expect(waiting).toContain("l.completed_at AS asked_at, 'arrival'::text AS sub");
    expect(waiting).toContain("COALESCE(fl.completed_at, l.completed_at), 'held'");
    expect(waiting).toContain(`(SELECT ${firstAskedSql('ch', 'held')} AS run) first`);
    expect(waiting).toContain('LEFT JOIN experience_sync_logs fl ON fl.id = first.run');
    expect(waiting).toContain('JOIN experience_sync_logs l ON l.id = m.pending_change_sync_log_id');
    const contents = between(sql, 'GREATEST(', "), 'contents'");
    expect(contents).toContain('max(pr.created_at)');
    expect(contents).toContain('max(et.created_at)');
    const withdrawn = between(sql, "SELECT 'withdrawn'", "SELECT 'refused'");
    // A part's line withdrawn on its record, by the record (ADR-0216).
    expect(withdrawn).toContain('max(w.since)');
    expect(withdrawn).toContain('rec.missing_since AS since');
    const refused = between(sql, "SELECT 'refused'", "SELECT 'missing'");
    expect(refused).toContain('COALESCE(l.completed_at, m.updated_at)');
    const missing = between(sql, "SELECT 'missing'", ', searched AS (');
    expect(missing).toContain('e.missing_since, ARRAY[]::text[]');
  });

  it('finds under a run the held and conflict questions it proposed again, not only those it asked first', async () => {
    await queryQueueKeys({ ...base, filters: { ...base.filters, runId: 430 } });
    const [sql, params] = lastCall();
    expect(sql).toMatch(/k\.run_id = \$\d+\s+OR \(k\.kind IN \('waiting', 'conflict'\) AND EXISTS \(/);
    // A held card is found by a run that held its values again, a conflict card by one that met the claim again.
    expect(sql.replace(/\s+/g, ' ')).toContain(
      `CASE k.kind WHEN 'waiting' THEN ${firstAskedSql('again', 'held')} ELSE ${firstAskedSql('again', 'curatedConflict')} END IS NOT NULL`
        .replace(/\s+/g, ' '),
    );
    expect(params).toContain(430);
  });

  it('takes a waiting row\'s run from the newest sub-kind that names one', async () => {
    await queryQueueKeys(base);
    const [sql] = lastCall();
    // Unread contents carry no run pointer, so the newest-first pick alone
    // would file a place holding contents *and* a held proposal under no run
    // at all, and the run chip its held half belongs to would not list it.
    expect(sql).toContain('array_agg(run_id ORDER BY (run_id IS NULL), asked_at DESC NULLS LAST)');
    // A set, not a bag: two changeset rows under one run must not say 'held' twice.
    expect(sql).toContain('array_agg(DISTINCT sub) AS subs');
  });

  it('asks whether a held change is open only of the changes a membership points at (#2719)', async () => {
    await queryQueueKeys(base);
    const [sql] = lastCall();
    // Materialized before the open test, so the test runs on the pointed-at changes and not on every changeset row.
    expect(sql).toMatch(/JOIN \(WITH pointed AS MATERIALIZED \(\s+SELECT pch\.\* FROM experience_sync_changes pch\s+WHERE EXISTS \(SELECT 1 FROM source_records pm\s+WHERE pm\.experience_id = pch\.experience_id\s+AND pm\.pending_change_sync_log_id = pch\.sync_log_id\)\)/);
    expect(sql).not.toMatch(/JOIN experience_sync_changes ch ON ch\.experience_id = e\.id\s+AND ch\.sync_log_id = m\.pending_change_sync_log_id/);
  });

  it('carries the scope filter into every branch of the union', async () => {
    await queryQueueKeys(base);
    // Conflict, two sources (#1246), arrival, held, contents, withdrawn,
    // refused, the two missing branches — the place's, and one kind's
    // (#1264) —, component items (#1272), near places with similar names
    // (#1249), pin questions (#1367), visit questions (#1770), and roughly
    // placed components with a hint (#1853) and with none (#1903), and sites a run
    // proposed finds for (#2304), gone places with a successor proposed (#3022), by the gone place
    // and by the one in its stead, places whose dates a run held back (#2649), closures and seasons
    // OpenStreetMap proposes (#2649), places the series check asks about (#2126) and points near a
    // border (#2999). The scope
    // CTE's own join reads `r.parent_region_id = s.id`, so it is not counted here, and dropping the
    // predicate from one branch fails this. Hand placements are scoped by
    // each asked row (#2652), below.
    expect(lastCall()[0].match(/JOIN curator_scoped_regions s ON s\.id = er\.region_id/g))
      .toHaveLength(22);
  });

  it('dates near places by the newest proposal, files a group on one card and scopes it by either place of a pair (#1249, #2829)', async () => {
    await queryQueueKeys(base);
    const [sql] = lastCall();
    const pairs = between(sql, "SELECT 'merge-proposals'", "SELECT 'pin-question'");
    expect(pairs).toContain(`'merge-proposals', ${KIND_RANK['merge-proposals']}, e.id, e.name`);
    expect(pairs).toContain('max(p.proposed_at)');
    expect(pairs).toContain('array_agg(DISTINCT m.source_id), NULL');
    // A group of near places is one row, on its card; a pair one item proposes on its anchor (#2126).
    expect(pairs).toContain(`LEFT JOIN ${mergeGroupCardsSql()} cards ON p.found_by <> 'shared_item' AND cards.place_id = p.place_a`);
    expect(pairs).toContain(`JOIN experiences e ON e.id = ${pairCardSql('p', 'cards')}`);
    // Either place's sources, a part's through its site (#1250).
    expect(pairs).toContain(pairMembershipSql('p', 'm'));
    expect(pairs).toContain(mergeProposalOpenSql('p', 'a', 'b'));
  });

  it("files a pin question under the run that asked it, dated when it was first asked (#1367)", async () => {
    await queryQueueKeys(base);
    const [sql] = lastCall();
    expect(sql).toContain("SELECT 'pin-question', 9, e.id, e.name");
    expect(sql).toContain('(array_agg(m.admission_question_sync_log_id ORDER BY m.admission_questioned_at DESC))[1]');
    expect(sql).toContain("('admission' = ANY(m.curated_fields)) AND m.admission_questioned_at IS NOT NULL");
  });

  it('files a question about a place with nothing to see under the run that asked it (#1770)', async () => {
    await queryQueueKeys(base);
    const [sql] = lastCall();
    const visits = between(sql, "SELECT 'visit-question'", "SELECT 'approximate-points'");
    expect(visits).toContain(`'visit-question', ${KIND_RANK['visit-question']}, e.id, e.name`);
    expect(visits).toContain('(array_agg(q.sync_log_id ORDER BY q.asked_at DESC))[1], max(q.asked_at)');
    expect(visits).toContain(visitQuestionOpenSql('q', 'm', 'e'));
  });

  it('files a site with a roughly placed component, undated and under no run, last of the classes (#1853)', async () => {
    await queryQueueKeys(base);
    const [sql] = lastCall();
    const rough = between(sql, "SELECT 'approximate-points'", "SELECT 'approximate-unhinted'");
    expect(rough).toContain(`'approximate-points', ${KIND_RANK['approximate-points']}, e.id, e.name`);
    // Asked by the component's record, on the place that answers for it.
    expect(rough).toContain(`${recordRoughSql('rec', 'pl')} IS NOT NULL`);
    expect(rough).toContain(`JOIN experiences e ON e.id = ${recordAnswererSql('rec')}`);
    expect(rough).toContain('AND (EXISTS (SELECT 1 FROM experience_point_hints hint');
    expect(rough).not.toContain('AND NOT (EXISTS (SELECT 1 FROM experience_point_hints hint');
    // The components nothing says more about are listed apart, after them (#1903).
    const unhinted = between(sql, "SELECT 'approximate-unhinted'", "SELECT 'find-sites'");
    expect(unhinted).toContain('AND NOT (EXISTS (SELECT 1 FROM experience_point_hints hint');
    expect(KIND_RANK['approximate-unhinted']).toBe(KIND_RANK['approximate-points'] + 1);
  });

  it('files a site a run proposed finds for after the roughly placed components, dated by its newest proposal and under no run (#2304)', async () => {
    await queryQueueKeys(base);
    const [sql] = lastCall();
    const finds = between(sql, "SELECT 'find-sites'", ', searched AS (');
    expect(finds).toContain(`'find-sites', ${KIND_RANK['find-sites']}, e.id, e.name, array_agg(DISTINCT m.source_id), NULL`);
    expect(finds).toContain('max(fsl.proposed_at)');
    expect(finds).toContain("WHERE fsl.state = 'proposed'");
    // The finds the place's dialog asks about, and only on a place they may come from.
    expect(finds).toContain(linkableFindSql('t'));
    expect(finds).toContain(mayBeFindOriginSql('e'));
    expect(KIND_RANK['find-sites']).toBe(KIND_RANK['approximate-unhinted'] + 1);
  });

  it('files what Wikidata says replaced a place after the finds, on the gone place, scoped by both places (#3022)', async () => {
    await queryQueueKeys(base);
    const asked = between(lastCall()[0], "SELECT 'successors'", "SELECT 'held-periods'");
    expect(asked).toContain(`'successors', ${KIND_RANK.successors}, e.id, e.name, array_agg(DISTINCT m.source_id), NULL::int, max(rel.proposed_at)`);
    expect(asked).toContain("rel.relation = 'replaced_by' AND rel.state = 'proposed'");
    expect(asked).toContain('er.experience_id = e.id');
    expect(asked).toContain('er.experience_id = rel.to_id');
    expect(KIND_RANK.successors).toBe(KIND_RANK['find-sites'] + 1);
    expect(KIND_RANK.successors).toBe(KIND_RANK['held-periods'] - 1);
  });

  it('files the places whose dates a run held back after the finds, under no run (#2649)', async () => {
    await queryQueueKeys(base);
    const [sql] = lastCall();
    expect(sql).toContain(`'held-periods', ${KIND_RANK['held-periods']}, e.id, e.name, array_agg(DISTINCT m.source_id), NULL::int, max(q.asked_at)`);
    expect(KIND_RANK['held-periods']).toBe(KIND_RANK['time-proposals'] - 1);
  });

  it('files the closures and seasons OpenStreetMap proposes after the dates, on places a kind offers (#2649)', async () => {
    await queryQueueKeys(base);
    const [sql] = lastCall();
    const proposals = between(sql, "SELECT 'time-proposals'", "SELECT 'hand-placements'");
    expect(proposals).toContain(`'time-proposals', ${KIND_RANK['time-proposals']}, e.id, e.name, array_agg(DISTINCT m.source_id), NULL::int, max(p.created_at)`);
    expect(proposals).toContain('p.decided_at IS NULL AND p.refused_at IS NULL');
    expect(proposals).toContain(membershipOfferedSql('m'));
    expect(KIND_RANK['time-proposals']).toBe(KIND_RANK['hand-placements'] - 1);
  });

  it('files the hand placements a region edit moved after the closures, by each row\'s scope and under no run (#2652)', async () => {
    await queryQueueKeys(base);
    const [sql] = lastCall();
    const placements = between(sql, "SELECT 'hand-placements'", "SELECT 'series-questions'");
    expect(placements).toContain(`'hand-placements', ${KIND_RANK['hand-placements']}, e.id, e.name, ARRAY[]::int[], NULL::int`);
    expect(placements).toContain(handPlacementAskedSql('er'));
    // A row is listed to a curator who may answer it: its region or the place in scope.
    expect(placements).toContain(handPlacementScopeSql(false));
    expect(handPlacementScopeSql(false)).toContain('er.region_id IN (SELECT id FROM curator_scoped_regions)');
    expect(KIND_RANK['hand-placements']).toBe(KIND_RANK['series-questions'] - 1);
  });

  it('files the series questions last of all, open ones on places a kind offers, under no run (#2126)', async () => {
    await queryQueueKeys(base);
    const [sql] = lastCall();
    const questions = between(sql, "SELECT 'series-questions'", "SELECT 'border-asks'");
    expect(questions).toContain(`'series-questions', ${KIND_RANK['series-questions']}, e.id, e.name, array_agg(DISTINCT m.source_id), NULL::int, max(q.proposed_at)`);
    expect(questions).toContain(seriesQuestionOpenSql('q', 'e'));
    expect(questions).toContain(membershipOfferedSql('m'));
    expect(KIND_RANK['series-questions']).toBe(KIND_RANK['border-asks'] - 1);
  });

  it('files the points near a border after every other question about a place, open ones under the place they are answered under, undated (#2999)', async () => {
    await queryQueueKeys(base);
    const [sql] = lastCall();
    const asks = between(sql, "SELECT 'border-asks'", "SELECT 'unplaced-works'");
    expect(asks).toContain(`'border-asks', ${KIND_RANK['border-asks']}, e.id, e.name, array_agg(DISTINCT m.source_id), NULL,`);
    expect(asks).toContain(borderAskOpenSql('e'));
    expect(asks).toContain(`m.experience_id = ${answeringPlaceOfSql('e.id')}`);
    expect(asks).toContain(membershipOfferedSql('m'));
    const { 'unplaced-works': works, ...aboutPlaces } = KIND_RANK;
    expect(Math.max(...Object.values(aboutPlaces))).toBe(KIND_RANK['border-asks']);
    expect(works).toBeGreaterThan(KIND_RANK['border-asks']);
  });

  it('asks where a famous work is shown last of all, under a number no place has, by the source alone (#1751)', async () => {
    await queryQueueKeys(base);
    const [sql] = lastCall();
    const works = between(sql, "SELECT 'unplaced-works'", ', searched AS (');
    expect(works).toContain('-m.id');
    expect(works).toContain(unplacedWorkOpenSql('m'));
    // The regions a curator holds decide nothing: a work lies in none.
    expect(works).not.toContain('curator_scoped_regions');
  });

  it('dates a site\'s candidate items by the newest proposal and files them under no run (#1272)', async () => {
    await queryQueueKeys(base);
    const [sql] = lastCall();
    const items = between(sql, "SELECT 'component-items'", ', searched AS (');
    expect(items).toContain('max(p.proposed_at)');
    expect(items).toContain('array_agg(DISTINCT m.source_id), NULL');
    // The site's own lifecycle guards and the open-candidate rule, both from
    // the predicates module the card reads.
    expect(items).toContain(`NOT ${claimedSql('rec', 'wikidata_items')}`);
    expect(items).toContain(itemHeldSql('p.wikidata_item'));
    expect(items).toContain(`JOIN experiences e ON e.id = ${recordAnswererSql('rec')}`);
  });

  it('asks a waiting question of every membership of a place, in scope by its own source (#1264)', async () => {
    await queryQueueKeys(base);
    const [sql] = lastCall();
    const waiting = sql.slice(sql.indexOf("SELECT 'waiting'"), sql.indexOf("SELECT 'withdrawn'"));
    // The Capitoline Museums' Archaeology arrival is asked about whichever
    // source brought the place first: no join pins the place's own source.
    // A curator holding the Archaeology source sees it, by the membership's source.
    expect(waiting).toContain('ca.source_id = m.source_id');
    // One row per place, carrying every source that asks.
    expect(waiting).toContain('array_agg(DISTINCT source_id) AS source_ids');
    expect(waiting).toMatch(/GROUP BY id, name\s/);
  });

  it("asks a sources question in scope by every source the place's views come from, a serial site's included (#2063)", async () => {
    await queryQueueKeys(base);
    const [sql] = lastCall();
    const sources = sql.slice(sql.indexOf("SELECT 'sources'"), sql.indexOf("SELECT 'waiting'"));
    // Köln-Praetorium holds only an Archaeology membership, yet its card asks
    // about UNESCO's view too: an Archaeology-only curator could not answer it.
    expect(sources).toContain("p.reason = 'component'");
    expect(sources).toContain('FROM unnest(g.source_ids) AS m(source_id) WHERE NOT');
    expect(sources).toContain('ca.source_id = m.source_id');
  });

  it('asks whether a conflict is still open of the newest changeset row, not of any row', async () => {
    await queryQueueKeys(base);
    const [sql] = lastCall();
    const conflict = sql.slice(sql.indexOf("SELECT 'conflict'::text"), sql.indexOf('UNION ALL'));
    // The card picks the newest row and then asks whether anything on it is
    // unanswered. Asked inside the DISTINCT ON, an older row with an
    // unanswered field would win the pick and raise a card the queue has not.
    expect(conflict.indexOf('experience_conflict_decisions'))
      .toBeGreaterThan(conflict.indexOf('ORDER BY e.id, ch.id DESC'));
  });

  it('scopes a curator and not an admin', async () => {
    await queryQueueKeys(base);
    expect(lastCall()[0]).toContain('JOIN curator_scoped_regions s ON s.id = er.region_id');

    mockedQuery.mockClear();
    await queryQueueKeys({ ...base, isAdmin: true });
    // The scope CTE itself stays — it opens the WITH RECURSIVE list and binds
    // $1, which the region facet and the set-aside rows read either way. What
    // an admin does not get is the predicate that reads it.
    expect(lastCall()[0]).toContain('curator_scoped_regions');
    expect(lastCall()[0]).not.toContain('JOIN curator_scoped_regions s ON s.id = er.region_id');
  });

  it("reads an admin's keys from the kept ones, built again first where stale, and a curator's from the live union (#2728)", async () => {
    await queryQueueKeys({ ...base, isAdmin: true });
    expect(vi.mocked(freshAdminKeys)).toHaveBeenCalled();
    expect(lastCall()[0]).toContain(', keys AS (SELECT kind, rank, id, name, source_ids, run_id, asked_at, subs FROM review_queue_admin_keys)');

    vi.mocked(freshAdminKeys).mockClear();
    mockedQuery.mockClear();
    await queryQueueKeys(base);
    expect(vi.mocked(freshAdminKeys)).not.toHaveBeenCalled();
    expect(lastCall()[0]).not.toContain('review_queue_admin_keys');
  });

  it('reads an admin\'s keys from the live union in a read-only preview, which cannot build the kept ones', async () => {
    vi.stubEnv('PREVIEW_READ_ONLY', '1');
    try {
      vi.mocked(freshAdminKeys).mockClear();
      await queryQueueKeys({ ...base, isAdmin: true });
      expect(vi.mocked(freshAdminKeys)).not.toHaveBeenCalled();
      expect(lastCall()[0]).not.toContain('review_queue_admin_keys');
      expect(lastCall()[0]).not.toContain('JOIN curator_scoped_regions s ON s.id = er.region_id');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('searches by name with a parameter, never by concatenation', async () => {
    await queryQueueKeys({ ...base, filters: { ...base.filters, q: "O'Keeffe" } });
    const [sql, params] = lastCall();
    expect(sql).toContain('k.name ILIKE');
    expect(params).toContain("%O'Keeffe%");
    expect(sql).not.toContain("O'Keeffe");
  });

  it('escapes the wildcards of a search rather than letting them match', async () => {
    await queryQueueKeys({ ...base, filters: { ...base.filters, q: '100% _' } });
    const [sql, params] = lastCall();
    expect(params).toContain('%100\\% \\_%');
    expect(sql).toContain("ESCAPE '\\'");
  });

  it('hides a batch the curator set aside unless asked to show it', async () => {
    await queryQueueKeys(base);
    expect(lastCall()[0]).toContain('curator_queue_set_aside');
    expect(lastCall()[0]).toMatch(/NOT EXISTS \(\s*SELECT 1 FROM curator_queue_set_aside/);

    mockedQuery.mockClear();
    await queryQueueKeys({ ...base, filters: { ...base.filters, showAside: true } });
    expect(lastCall()[0]).not.toMatch(/NOT EXISTS \(\s*SELECT 1 FROM curator_queue_set_aside/);
  });

  it('orders newest first, then by question rank, then by id — and the reverse order by question first', async () => {
    await queryQueueKeys(base);
    expect(lastCall()[0]).toContain("ORDER BY COALESCE(asked_at, '-infinity') DESC, rank, id");

    mockedQuery.mockClear();
    await queryQueueKeys({ ...base, filters: { ...base.filters, sort: 'question' } });
    expect(lastCall()[0]).toContain("ORDER BY rank, COALESCE(asked_at, '-infinity') DESC, id");
  });

  it('pages by keyset from the cursor, asking one row more than the page', async () => {
    const cursor = encodeCursor({ askedAt: '2026-09-05T19:01:19.748Z', rank: KIND_RANK.waiting, id: 600 });
    await queryQueueKeys({ ...base, filters: { ...base.filters, cursor } });
    const [sql, params] = lastCall();
    expect(sql).toContain('LIMIT $');
    expect(params).toContain(26);
    expect(params).toContain('2026-09-05T19:01:19.748Z');
    expect(params).toContain(600);
  });

  it('expands the keyset comparison in the sense of the order it pages', async () => {
    const cursor = encodeCursor({ askedAt: null, rank: 2, id: 600 });
    await queryQueueKeys({ ...base, filters: { ...base.filters, cursor } });
    // date order: older first, then a later question of the same instant, then a higher id
    expect(lastCall()[0]).toMatch(/COALESCE\(asked_at, '-infinity'\) < COALESCE\(\$\d+::timestamptz, '-infinity'\)/);

    mockedQuery.mockClear();
    await queryQueueKeys({ ...base, filters: { ...base.filters, sort: 'question', cursor } });
    // question order: the rank leads, and only then the date
    expect(lastCall()[0]).toMatch(/\(\s*rank > \$\d+/);
  });

  it('names the next page from the last row of this one, and only when there is one', async () => {
    const row = (id: number) => ({
      kind: 'waiting', rank: KIND_RANK.waiting, id, run_id: 98,
      asked_at: '2026-09-05T19:01:19.748023+00:00', subs: ['held'],
    });
    mockedQuery.mockResolvedValue({ rows: [{ page: [row(1), row(2), row(3)], total: 3, facets: null }] });
    const short = await queryQueueKeys({ ...base, filters: { ...base.filters, limit: 3 } });
    expect(short.keys).toHaveLength(3);
    expect(short.nextCursor).toBeNull();

    mockedQuery.mockClear();
    const full = await queryQueueKeys({ ...base, filters: { ...base.filters, limit: 2 } });
    expect(full.keys).toHaveLength(2);
    expect(decodeCursor(full.nextCursor!)).toEqual({
      askedAt: '2026-09-05T19:01:19.748023+00:00', rank: KIND_RANK.waiting, id: 2,
    });
    // What the caller reads is still one ISO string, rounded like any date.
    expect(full.keys[1].askedAt).toBe('2026-09-05T19:01:19.748Z');
  });

  it('pages by the stored timestamp, not by the millisecond it rounds to', async () => {
    // 1 255 held keys share run 98's completed_at to the microsecond. A cursor
    // rounded down to .748Z asks for rows strictly older than that instant, so
    // the boundary would fall inside the group and drop its tail.
    const row = (id: number) => ({
      kind: 'waiting', rank: KIND_RANK.waiting, id, run_id: 98,
      asked_at: '2026-09-05T19:01:19.748023+00:00', subs: ['held'],
    });
    mockedQuery.mockResolvedValue({ rows: [{ page: [row(1), row(2)], total: 2, facets: null }] });
    const first = await queryQueueKeys({ ...base, filters: { ...base.filters, limit: 1 } });

    mockedQuery.mockClear();
    mockedQuery.mockResolvedValue(empty());
    await queryQueueKeys({ ...base, filters: { ...base.filters, limit: 1, cursor: first.nextCursor! } });
    expect(lastCall()[1]).toContain('2026-09-05T19:01:19.748023+00:00');
    expect(lastCall()[1]).not.toContain('2026-09-05T19:01:19.748Z');
  });

  it('round-trips a cursor and refuses garbage', () => {
    const c = { askedAt: null, rank: 4, id: 12 };
    expect(decodeCursor(encodeCursor(c))).toEqual(c);
    expect(decodeCursor(encodeCursor({ askedAt: '2026-09-05T19:01:19.748023+00:00', rank: 2, id: 6 })))
      .toEqual({ askedAt: '2026-09-05T19:01:19.748023+00:00', rank: 2, id: 6 });
    expect(decodeCursor('not-a-cursor')).toBeNull();
    expect(decodeCursor(Buffer.from('{"id":"x"}').toString('base64url'))).toBeNull();
    // A date the database would refuse is refused here: it reaches the
    // statement as `$n::timestamptz`, and a 500 is not what a mangled address
    // bar deserves.
    expect(decodeCursor(Buffer.from('{"askedAt":"garbage","rank":1,"id":1}').toString('base64url')))
      .toBeNull();
  });

  it('opens the first page one key before a linked row, by the filters the page lists (#843)', async () => {
    await queryQueueKeys({ ...base, filters: { ...base.filters, row: { kind: 'waiting', id: 126 } } });
    const [sql, params] = lastCall();
    const anchor = between(sql, ', anchor AS (', ', page_start AS (');
    expect(anchor).toMatch(/k\.kind = \$\d+ AND k\.id = \$\d+/);
    expect(params).toContain('waiting');
    expect(params).toContain(126);
    // The key before it: the order turned round, its first row.
    const start = between(sql, ', page_start AS (', ', page_rows AS (');
    expect(start).toContain("ORDER BY COALESCE(k.asked_at, '-infinity') ASC, k.rank DESC, k.id DESC");
    expect(start).toContain('LIMIT 1');
    // A row the filters exclude anchors nothing: the page is then the list's top.
    expect(between(sql, ', page_rows AS (', 'ORDER BY COALESCE(asked_at')).toContain('NOT EXISTS (SELECT 1 FROM page_start)');
  });

  it("reads a link's row in the answer's words, and drops one it cannot hold (#843)", async () => {
    const ask = async (row: string) => {
      mockedQuery.mockClear();
      await answerRoute(getReviewQueue,
        { user: { id: 1, role: 'admin' as const }, query: { sort: 'date', limit: 25, row } } as never,
        { json: vi.fn(), status: vi.fn().mockReturnThis() } as never,
      ).catch(() => undefined);
      // The keys statement, among the lists read beside it (#2719).
      const keysCall = mockedQuery.mock.calls.find(call => String(call[0]).includes('AS page'));
      if (!keysCall) throw new Error('the keys statement was never sent');
      return [String(keysCall[0]), keysCall[1] as unknown[]] as const;
    };
    const [linked, linkedParams] = await ask('component-items:3210');
    expect(linked).toContain('page_start');
    expect(linkedParams).toContain('component-items');
    expect(linkedParams).toContain(3210);
    // `conflicts` is the page's own word for a row, not the server's; an id past int4 fits no key.
    expect((await ask('conflicts:12'))[0]).not.toContain('page_start');
    expect((await ask('waiting:99999999999'))[0]).not.toContain('page_start');
  });

  it('reads a list again from the key it opened at, inclusive, before any row (#843)', async () => {
    const from = encodeCursor({ askedAt: '2026-09-05T19:01:19.748023+00:00', rank: KIND_RANK.waiting, id: 599 });
    await queryQueueKeys({ ...base, filters: { ...base.filters, from, row: { kind: 'waiting', id: 600 } } });
    const [sql, params] = lastCall();
    expect(sql).not.toContain('page_start');
    expect(sql).toMatch(/NOT \(COALESCE\(k\.asked_at, '-infinity'\) > COALESCE\(\$\d+::timestamptz/);
    expect(params).toContain('2026-09-05T19:01:19.748023+00:00');
    expect(params).toContain(599);
    // Asked whether anything listed comes before the page, to say where it began.
    expect(sql).toContain('AS midway');
    expect(sql).not.toContain('false AS midway');
  });

  it('asks nothing about where a page began when it opens at the top', async () => {
    await queryQueueKeys(base);
    expect(lastCall()[0]).toContain('false AS midway');
  });

  it('pages by the cursor, not the linked row, once there is one', async () => {
    const cursor = encodeCursor({ askedAt: null, rank: 2, id: 600 });
    await queryQueueKeys({ ...base, filters: { ...base.filters, cursor, row: { kind: 'waiting', id: 126 } } });
    const [sql, params] = lastCall();
    expect(sql).not.toContain('page_start');
    expect(params).not.toContain(126);
  });

  it('ignores a cursor it cannot read rather than answering an error', async () => {
    await queryQueueKeys({ ...base, filters: { ...base.filters, cursor: 'not-a-cursor' } });
    expect(lastCall()[0]).not.toContain('::timestamptz');
  });

  it('filters a region by its subtree and "none" by the absence of any region row', async () => {
    await queryQueueKeys({ ...base, filters: { ...base.filters, regionId: 6737 } });
    expect(lastCall()[0]).toContain('region_subtree');

    mockedQuery.mockClear();
    await queryQueueKeys({ ...base, filters: { ...base.filters, regionId: 'none' } });
    expect(lastCall()[0]).toMatch(/NOT EXISTS \(\s*SELECT 1 FROM experience_regions/);
  });

  it('names the region the address picked, whatever its depth, and nothing for none or the unplaced bucket (#1920)', async () => {
    await queryQueueKeys({ ...base, filters: { ...base.filters, regionId: 6901 } });
    const [deepSql, params] = lastCall();
    let sql = deepSql;
    const picked = between(sql, ', picked_path AS (', ', picked_region AS (');
    // One ancestors walk from the bound id, root first in the path.
    expect(picked).toContain("p.name || ' > ' || up.path");
    expect(picked).toMatch(/WHERE r\.id = \$\d+/);
    expect(params).toContain(6901);
    expect(sql).toContain("'picked', (SELECT json_build_object('id', x.id, 'name', x.name, 'path', x.path, 'worldView', x.world_view)");
    // Named under the world view's visibility: a curator typing a hidden world
    // view's region id into the address is told nothing of it; an admin is.
    const named = between(sql, ', picked_region AS (', ', facet_kind AS (');
    expect(named).toContain('(w.is_public OR EXISTS (SELECT 1 FROM curator_assignments ca');
    // The one exception region_roots makes, kept: a region this curator is assigned is named whatever its world view.
    expect(named).toContain("ca.scope_type = 'region' AND ca.region_id = r.id");
    mockedQuery.mockClear();
    await queryQueueKeys({ ...base, isAdmin: true, filters: { ...base.filters, regionId: 6901 } });
    expect(between(lastCall()[0], ', picked_region AS (', ', facet_kind AS (')).toContain('(TRUE OR EXISTS');

    for (const regionId of ['none' as const, undefined]) {
      mockedQuery.mockClear();
      await queryQueueKeys({ ...base, filters: { ...base.filters, regionId } });
      [sql] = lastCall();
      expect(between(sql, ', picked_path AS (', ', picked_region AS (')).toContain('WHERE r.id = NULL');
    }
  });

  it('counts each facet under every filter but its own', async () => {
    await queryQueueKeys({
      ...base,
      filters: { ...base.filters, sourceIds: [3], kinds: ['arrival'], runId: 98, regionId: 6737 },
    });
    const [sql] = lastCall();
    // Each facet drops its own chip's filter and keeps the other three, so a
    // chip states what picking it would leave rather than what is on screen.
    const source = between(sql, ', facet_source AS (', ', facet_region AS (');
    expect(source).not.toContain('k.source_ids &&');
    // A place two sources ask about counts under each of them (#1264).
    expect(source).toContain('unnest(k.source_ids)');
    expect(source).toContain('k.subs &&');
    expect(source).toContain('k.run_id =');
    expect(source).toContain('region_subtree');

    const kind = between(sql, ', facet_kind AS (', ', facet_source AS (');
    expect(kind).toContain('k.source_ids &&');
    expect(kind).not.toContain('k.subs &&');

    const region = between(sql, ', facet_region AS (', ', facet_run AS (');
    expect(region).toContain('k.source_ids &&');
    expect(region).not.toContain('JOIN region_subtree rs ON');

    const run = between(sql, ', facet_run AS (', ', aside_counts AS (');
    expect(run).toContain('JOIN region_subtree rs ON');
    expect(run).not.toContain('k.run_id = $');
  });

  it('offers every source, including one the other chips leave at zero', async () => {
    await queryQueueKeys({ ...base, filters: { ...base.filters, sourceIds: [1], kinds: ['withdrawn'] } });
    const [sql] = lastCall();
    const source = between(sql, ', facet_source AS (', ', facet_region AS (');
    // Driven from the source table, like facet_region from region_roots: a
    // source whose count under the other chips is zero is a dimmed row rather
    // than a missing one, or the chip that picked it could not untick it.
    expect(source).toContain('FROM experience_sources cat');
    expect(source).toContain('COALESCE(counted.n, 0) AS count');
    expect(source).toContain('LEFT JOIN');
  });

  it('counts a region through the root row placement already wrote', async () => {
    await queryQueueKeys(base);
    const [sql] = lastCall();
    const region = between(sql, ', facet_region AS (', ', facet_run AS (');
    expect(region).toContain('JOIN experience_regions er ON er.experience_id = k.id');
    expect(region).toContain('JOIN region_roots roots ON roots.id = er.region_id');
    // No walk: placement propagates every ancestor (assignAncestors), so the
    // root's own row is there to be counted. The region *filter* keeps its
    // subtree walk, which is what a curator's chip is answered by.
    expect(sql).not.toContain('root_of');
  });

  it('names the world view each offered root belongs to', async () => {
    await queryQueueKeys(base);
    const [sql] = lastCall();
    // Two roots are called Europe (world views 2 and 5), so the name alone
    // cannot tell a curator which row is which. Both branches of the offer
    // carry the world view; the unplaced bucket is in none and says null.
    const roots = between(sql, ', region_roots AS (', ', page_rows AS (');
    expect(roots.match(/JOIN world_views w ON w\.id = r\.world_view_id/g)).toHaveLength(2);
    expect(roots.match(/w\.name AS world_view/g)).toHaveLength(2);
    const region = between(sql, ', facet_region AS (', ', facet_run AS (');
    expect(region).toContain('rr.world_view');
    expect(region).toContain("SELECT NULL, 'Unplaced', NULL, count(*)::int");
    expect(sql).toContain("'worldView', x.world_view");
  });

  it('lists a run the curator set aside, and says so, so the batch has a way back', async () => {
    await queryQueueKeys(base);
    const [sql] = lastCall();
    const run = between(sql, ', facet_run AS (', ', aside_counts AS (');
    // Counted before the exclusion, and the flag read from the table: over
    // `scoped` the batch would be missing from its own chip and every run
    // would say setAside false.
    expect(run).toContain('FROM searched k');
    expect(run).not.toContain('FROM scoped k');
    expect(run).toMatch(/EXISTS \(SELECT 1 FROM curator_queue_set_aside sa\s+WHERE sa\.user_id = \$1 AND sa\.sync_log_id = k\.run_id\) AS set_aside/);
    expect(run).not.toContain('is_aside');
  });

  it('counts the batches set aside before the exclusion drops them', async () => {
    const [sql] = await queryQueueKeys(base).then(() => lastCall());
    // over `keys`, not over `scoped`: the batches the chip names are exactly
    // the ones the exclusion took out, which `scoped` no longer holds.
    const aside = between(sql, ', aside_counts AS (', 'SELECT (SELECT json_agg');
    expect(aside).toContain('FROM keys k');
    // The batch is the unit (ADR-0051 decision 4) and the only number returned:
    // a count of the rows behind them was read by nobody.
    expect(aside).toContain('count(DISTINCT k.run_id)::int AS batches');
    expect(sql).toContain("'setAside', (SELECT json_build_object('batches', x.batches)");
  });

  it('binds no parameter the SQL does not reference, and references none it did not bind', async () => {
    await queryQueueKeys({
      ...base,
      filters: {
        ...base.filters, q: 'x', sourceIds: [1], kinds: ['arrival', 'refused'], runId: 98, regionId: 6737,
      },
    });
    const [sql, params] = lastCall();
    for (let i = 1; i <= params.length; i += 1) expect(sql).toContain(`$${i}`);
    const referenced = [...sql.matchAll(/\$(\d+)/g)].map(m => Number(m[1]));
    expect(Math.max(...referenced)).toBe(params.length);
  });

  it('keys and hydration read one predicate per kind', async () => {
    // The keys side, from queryQueueKeys directly.
    await queryQueueKeys(base);
    const [keysSql] = lastCall();

    // The hydration side, from the controller: one id per kind, so every
    // per-kind statement below actually runs (Task 4's `EVERY_KIND` shape).
    // With the columns the keys statement selects beside the kind and the id,
    // since `respond()` holds the answer's order to its schema in this lane.
    const page = [
      { kind: 'conflict', id: 1239 },
      { kind: 'waiting', id: 11586, subs: ['arrival', 'held', 'contents'] },
      { kind: 'withdrawn', id: 502 },
      { kind: 'refused', id: 6205 },
      { kind: 'missing', id: 208 },
    ].map(key => ({ asked_at: null, run_id: null, subs: [], ...key }));
    mockedQuery.mockClear();
    mockedQuery.mockImplementation(async (sql: string) => (
      String(sql).includes('AS page')
        ? { rows: [{ page, total: page.length, facets: {} }] }
        : { rows: [] }
    ));
    await answerRoute(getReviewQueue, 
      { user: { id: 1, role: 'admin' as const }, query: { sort: 'date', limit: 25 } } as never,
      { json: vi.fn(), status: vi.fn().mockReturnThis() } as never,
    );

    const hydrationSql = (fragment: string): string => {
      const call = mockedQuery.mock.calls
        .find(c => !String(c[0]).includes('AS page') && String(c[0]).includes(fragment));
      if (!call) throw new Error(`no hydration query contained ${fragment}`);
      return String(call[0]);
    };

    expect(keysSql).toContain(missingOpenSql('e'));
    expect(hydrationSql("'missing' AS kind")).toContain(missingOpenSql('e'));

    expect(keysSql).toContain(refusedOpenSql('m'));
    expect(hydrationSql("'refused' AS kind")).toContain(refusedOpenSql('m'));

    expect(keysSql).toContain(arrivalOpenSql('e', 'm'));
    expect(hydrationSql("'arrival' AS kind")).toContain(arrivalOpenSql('e', 'm'));

    expect(keysSql).toContain(heldOpenSql('e', 'm', 'ch'));
    expect(hydrationSql("'held' AS kind")).toContain(heldOpenSql('e', 'm', 'ch'));

    expect(keysSql).toContain(contentsWaitingSql('e', 'm'));
    expect(hydrationSql("'contents' AS kind")).toContain(contentsWaitingSql('e', 'm'));

    expect(keysSql).toContain(withdrawnPartRecordOpenSql('rec', 'part'));
    expect(keysSql).toContain(withdrawnContainerOpenSql('e'));
    const withdrawnSql = hydrationSql("'withdrawn' AS kind");
    expect(withdrawnSql).toContain(withdrawnPartRecordOpenSql('wrec', 'wpart'));
    expect(withdrawnSql).toContain(withdrawnContainerOpenSql('e'));

    expect(keysSql).toContain(conflictChangeOpenSql('e', 'ch', 'l'));
    expect(hydrationSql("'conflict' AS kind")).toContain(conflictChangeOpenSql('e', 'ch', 'l'));
  });
});
