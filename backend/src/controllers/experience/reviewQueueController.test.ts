/**
 * Tests for the review queue's kinds.
 *
 * Its own file beside `lifecycleController.test.ts`, split at the seam the
 * code has:
 * the queue is one read with an independent query per kind, and everything left
 * behind is a curator write under a row lock — and #526 split the controllers
 * along the same seam, so this file now sits beside the module it tests.
 *
 * What these pin, one sentence each: every kind carries the curator scope filter
 * and the refusal predicate; a row the source stopped listing raises one card
 * rather than two that contradict each other; a field a curator claimed belongs
 * to `conflict` and a field the gate held belongs to `held`; and each kind says
 * which kind it is.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../db/index.js', () => ({
  pool: { query: vi.fn(), connect: vi.fn() },
}));
vi.mock('../../services/sync/pairingAfterCommit.js', () => ({ pairingSettled: vi.fn().mockResolvedValue(undefined) }));

import { pool } from '../../db/index.js';
import { pairingSettled } from '../../services/sync/pairingAfterCommit.js';
import { admissionAnsweredSql, membershipAdmittedSql, membershipOfferedSql, placeOfferedSql } from '../../db/membership.js';
import {
  linkedForReaderSql, offeredLinkSql, offeredLocationSql, venuesSql,
} from '../../db/readerPredicates.js';
import { CONTENTS_ROWS_SHOWN } from './reviewQueueContents.js';
import { contentsTakeableSql, contentsWaitingSql, pointAskedUnreadSql } from './waitingCounts.js';
import { ORPHANED_RUN_ERROR } from '../../services/sync/syncLogMarkers.js';
import { answer as answerRoute, routeAt } from '../../api/routeTesting.js';
import { experienceCurationRoutes } from '../../routes/experienceRoutes.js';
import { pointsShownSql } from '../../db/placePoints.js';

/** The declared routes these specs answer through (ADR-0071). */
const getReviewQueue2 = routeAt(experienceCurationRoutes, '/review/queue', 'get');

const mockedQuery = pool.query as unknown as ReturnType<typeof vi.fn>;

function makeRes() {
  return { json: vi.fn(), status: vi.fn().mockReturnThis() };
}

const CURATOR = { id: 7, role: 'curator' as const };
const ADMIN = { id: 1, role: 'admin' as const };

/**
 * One key of every class, so every card statement is asked for.
 *
 * The handler runs a kind's statement only where the keys phase named a row of
 * it (ADR-0051 decision 2), so a keys answer of nothing is an endpoint that
 * sends two statements — and most of the assertions in this file are about the
 * SQL of the other seven. The ids are the objects this file already names.
 */
const EVERY_KIND = [
  { kind: 'conflict', id: 1239 },   // Berlin Modernism Housing Estates
  { kind: 'waiting', id: 11586, subs: ['arrival', 'held', 'contents'] },
  { kind: 'withdrawn', id: 502 },   // Bilbao Fine Arts Museum
  { kind: 'refused', id: 6205 },    // the British Museum
  { kind: 'missing', id: 208 },     // Bamiyan Valley
];

/**
 * The keys phase answers with that page; every card statement answers with what
 * `rows` says about it, or with nothing.
 *
 * The keys statement is the one that builds `AS page`, which is also how
 * `callMatching` below tells it apart from the statements it is looking for.
 */
function mockQueue(rows: (sql: string) => unknown[] = () => []) {
  mockedQuery.mockImplementation(async (sql: string) => (
    String(sql).includes('AS page')
      ? { rows: [{ page: pageOf(EVERY_KIND), total: EVERY_KIND.length, facets: {} }] }
      : { rows: rows(String(sql)).map(row => cardRow(String(sql), row as Record<string, unknown>)) }
  ));
}

/**
 * The keys phase's page entries with the columns its statement selects beside
 * the kind and the id, which the tests below do not vary.
 */
function pageOf(keys: ReadonlyArray<Record<string, unknown>>): Array<Record<string, unknown>> {
  return keys.map(key => ({ asked_at: null, run_id: null, subs: [], ...key }));
}

/**
 * A card row with the columns every card statement selects, as the driver hands
 * them over: `respond()` holds the answer to its schema in this lane, and each
 * test names only the columns it is about. The kind is the statement's own label.
 */
function cardRow(sql: string, row: Record<string, unknown>): Record<string, unknown> {
  const kind = /'([a-z-]+)' AS kind/.exec(sql)?.[1];
  return {
    external_id: `ext-${String(row.id)}`, name: 'An object', kind_id: 1, kind_name: 'World Heritage Sites',
    missing_since: null, source_membership: 'present', gone: false, kind, proposed: null,
    ...row,
  };
}

/** How a curator's name reaches a card: trimmed of all whitespace, and "a curator" when nothing is left (#998). */
const BLANK_NAME_FALLBACK = "COALESCE(NULLIF(regexp_replace(u.display_name, '^[[:space:]]+|[[:space:]]+$', '', 'g'), ''), 'a curator')";

describe('getReviewQueue', () => {
  beforeEach(() => {
    mockedQuery.mockReset();
    mockQueue();
  });

  it('reads nothing until the near pairs an answer asked for are written (#2719)', async () => {
    let drained!: () => void;
    vi.mocked(pairingSettled).mockReturnValueOnce(new Promise<void>(resolve => { drained = resolve; }));
    const read = answerRoute(getReviewQueue2, { user: ADMIN, query: {} } as never, makeRes() as never);
    await new Promise(resolve => setImmediate(resolve));
    expect(mockedQuery).not.toHaveBeenCalled();
    drained();
    await read;
    expect(mockedQuery).toHaveBeenCalled();
  });

  it('asks separately for the rows its kind refused', async () => {
    await answerRoute(getReviewQueue2, { user: ADMIN, query: {} } as never, makeRes() as never);

    // An answered refusal — pinned by a card, or marked by a batch that pins
    // nothing (ADR-0067) — is what takes it out of the open list, in both
    // directions, so a confirmed row does not reappear here either. It
    // reappears in the kept-out list below, which is a different thing: not a
    // question, just the only way back. The verdict and the answer are the
    // membership's (#822), through the one spelling the writers honour.
    const [refusedSql] = callMatching(`NOT ${admissionAnsweredSql('m')}`);
    expect(refusedSql).toContain("m.admission = 'refused'");
    // Every membership a rule refused, each in scope by its own source (#1264).
    expect(refusedSql).toMatch(/JOIN source_records m ON m\.experience_id = e\.id\s/);
    expect(refusedSql).not.toContain('m.source_id = e.source_id');
    expect(refusedSql).toContain("jsonb_build_object('code', m.admission_code");
  });

  it('names a curator with a blank display name as "a curator", in the claim and in the decisions before (#998)', async () => {
    await answerRoute(getReviewQueue2, { user: ADMIN, query: {} } as never, makeRes() as never);

    // A name of blanks is not missing to COALESCE, and would reach the card as
    // "Claimed by    on …"; trimmed of every whitespace character -- tabs and
    // line breaks too, as the web's trim is -- and emptied, it takes the
    // fallback. btrim alone removes spaces only.
    const all = mockedQuery.mock.calls.map(c => String(c[0])).join('\n');
    expect(all.split(`'by', ${BLANK_NAME_FALLBACK}`)).toHaveLength(3);
    expect(all).not.toContain("COALESCE(u.display_name, 'a curator')");
  });

  it('asks for the confirmed refusals too, since nothing else can show them', async () => {
    await answerRoute(getReviewQueue2, { user: ADMIN, query: {} } as never, makeRes() as never);

    // Every read hides a refused row and none of them takes a toggle, so a
    // confirmed refusal is invisible everywhere else. Without this query the
    // "put it back" button has nowhere to live and one click is permanent.
    const [keptOutSql] = callMatching("'kept-out' AS kind");
    expect(keptOutSql).toContain("m.admission = 'refused'");
    // A batch-confirmed refusal is kept out too, though it carries no pin.
    expect(keptOutSql).toContain(admissionAnsweredSql('m'));
    expect(keptOutSql).not.toContain(`NOT ${admissionAnsweredSql('m')}`);
    // Every kept-out membership of a place, one card each under its own kind
    // and narrowed by its own source (#1264), so another source's refusal does
    // not surface under this source's chip.
    expect(keptOutSql).toMatch(/JOIN source_records m ON m\.experience_id = e\.id\s/);
    expect(keptOutSql).not.toContain('m.source_id = e.source_id');
  });

  it('returns the confirmed refusals under their own key', async () => {
    const res = makeRes();
    mockQueue(sql => (sql.includes("'kept-out' AS kind")
      ? [{ id: 6205, name: 'British Museum', admission_why: { code: 'curator', evidence: {} }, answer_reason_code: 'not-this-kind' }]
      : []));

    await answerRoute(getReviewQueue2, { user: ADMIN, query: {} } as never, res as never);

    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      keptOut: [expect.objectContaining({ name: 'British Museum' })],
      refused: [],
    }));
  });

  it('keeps a refused row out of the gone-from-the-source list', async () => {
    await answerRoute(getReviewQueue2, { user: ADMIN, query: {} } as never, makeRes() as never);

    // The same row under both headings would ask two contradictory questions,
    // and only one of them has a true answer.
    const [missingSql] = callMatching('missing_since IS NOT NULL');
    expect(missingSql).toContain(placeOfferedSql('e'));
  });

  it('returns the refusals as their own group, with the reason on them', async () => {
    const res = makeRes();
    // Anchored on the card's own label rather than on `m.admission = 'refused'`,
    // which the kept-out statement and the keys union both carry as well.
    mockQueue(sql => (sql.includes("'refused' AS kind")
      ? [{ id: 6205, name: 'British Museum', admission_why: { code: 'painting-share', evidence: { paintings: 0, sculptures: 5 } } }]
      : []));

    await answerRoute(getReviewQueue2, { user: ADMIN, query: {} } as never, res as never);

    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      refused: [expect.objectContaining({ admission_why: { code: 'painting-share', evidence: { paintings: 0, sculptures: 5 } } })],
    }));
  });

  it('limits a curator to experiences their scope reaches', async () => {
    await answerRoute(getReviewQueue2, { user: CURATOR, query: {} } as never, makeRes() as never);

    const [sql] = callMatching("'missing' AS kind");
    expect(sql).toContain('curator_scoped_regions');
    expect(sql).toContain('experience_regions');
  });

  it('does not scope an admin, who covers everything', async () => {
    await answerRoute(getReviewQueue2, { user: ADMIN, query: {} } as never, makeRes() as never);

    const [sql] = callMatching("'missing' AS kind");
    expect(sql).not.toContain('JOIN curator_scoped_regions s ON s.id = er.region_id');
  });

  it('asks only for rows a run flagged and nobody has judged yet', async () => {
    await answerRoute(getReviewQueue2, { user: ADMIN, query: {} } as never, makeRes() as never);

    const [sql] = callMatching("'missing' AS kind");
    // A row already moved to 'former' has been decided; it is not a question
    expect(sql).toContain('missing_since IS NOT NULL');
    expect(sql).toContain("source_membership = 'present'");
  });

  it('binds no parameter the SQL does not reference', async () => {
    // Postgres cannot infer a type for a placeholder that appears in the
    // parameter list but in no expression, and refuses the statement outright.
    // A mocked pool cannot see that, so assert the property that causes it.
    // Every request shape that adds a bind, because each moves the numbering of
    // every statement after it: the source chip binds an id list the seven card
    // statements do reference, and the search binds a pattern only the two
    // answered lists do — which is why it is bound onto a list of theirs rather
    // than onto the shared one. A live probe answered 42P18 when it was not.
    for (const query of [{}, { source: '2' }, { q: 'colo' }, { q: 'colo', source: '2' }]) {
      mockedQuery.mockClear();
      await answerRoute(getReviewQueue2, { user: CURATOR, query } as never, makeRes() as never);

      for (const [sql, params] of mockedQuery.mock.calls as Array<[string, unknown[]]>) {
        for (let i = 1; i <= params.length; i++) {
          expect(String(sql)).toContain(`$${i}`);
        }
      }
    }
  });

  it('drops a source id no source could have, rather than binding it', async () => {
    // `experience_sources.id` is SERIAL, so a larger number names no source —
    // and bound into an `int[]` it is an error from Postgres rather than a
    // filter that matches nothing. The schema bounds the parameter's length; the
    // value of each id in it is bounded where the list is split, which is the
    // same place a `kind` word the vocabulary does not know is dropped.
    await answerRoute(getReviewQueue2, 
      { user: ADMIN, query: { source: '99999999999' } } as never, makeRes() as never,
    );

    for (const [sql, params] of mockedQuery.mock.calls as Array<[string, unknown[]]>) {
      expect(String(sql)).not.toContain('99999999999');
      expect(JSON.stringify(params)).not.toContain('99999999999');
    }
  });

  it('narrows the three answered lists by the source chip and by the search', async () => {
    // Those two are outside the keys phase, so a filter that does not reach them
    // here does not reach them at all: a curator looking for one object by name
    // was shown every other object's kept-out row beside it.
    await answerRoute(getReviewQueue2, {
      user: ADMIN, query: { q: '100%', source: '1', region: 6737, run: 98 },
    } as never, makeRes() as never);

    for (const [anchor, source] of [["'kept-out' AS kind", 'm.source_id = ANY($'], ["'withdrawn-answered' AS kind", 'ps.kind_id IS NOT NULL ORDER BY 1) && $']]) {
      const [sql, params] = callMatching(anchor);
      expect(sql).toContain('e.name ILIKE $');
      expect(sql).toContain("ESCAPE '\\'");
      // The union's own escaping (`likeParam`), not a second spelling of it: a
      // curator typing `100%` wants a per-cent sign, not every name there is.
      expect(params).toContain('%100\\%%');
      // A kept-out row is a membership's, narrowed by its own source (#1264); a
      // withdrawn point's by any source of its place (#1893).
      expect(sql).toContain(source);
      // The region does not reach them, and neither does the run: these rows are
      // answers rather than questions, and a run is what a question was asked by.
      expect(sql).not.toContain('region_subtree');
    }
  });

  it('measures a source curator against each row, whether or not they filtered', async () => {
    // Correlating on any bound parameter would compare every row against the
    // caller's optional filter, so a source curator who did not filter would
    // lose the scope they hold. Both request shapes, since the source chip
    // changes the numbering: unfiltered, the binds are userId and the ids.
    for (const query of [{}, { source: '2' }]) {
      mockedQuery.mockClear();
      await answerRoute(getReviewQueue2, { user: CURATOR, query } as never, makeRes() as never);

      const [sql] = callMatching("'missing' AS kind");
      // A whole place's question: a curator of any source the place holds (#1893).
      expect(sql).toContain('held_by.experience_id = e.id AND held_by.source_id = ca.source_id');
      expect(sql).not.toMatch(/ca\.source_id = \$\d/);
    }
  });

  /**
   * The call that ran a given statement, found by a fragment unique to it.
   *
   * Positional indexing broke the moment a third query joined the two: the
   * conflicts read moved from calls[1] to calls[2] and six tests failed for a
   * reason unrelated to what any of them was checking.
   *
   * The conflicts tests below anchor on `'conflict' AS kind`, not on
   * `q.proposed IS NOT NULL` as they once did: `held` carries that same guard
   * now, so `.find()` would silently return whichever of the two happens to
   * run first — these tests passed for the wrong reason (call order) until
   * that ambiguity was found in review, not because the anchor was unique.
   *
   * The keys statement is skipped outright, and it has to be: it restates every
   * kind's `WHERE` to page them as one list (ADR-0051), so it contains most of
   * the anchors below, runs first, and would answer every one of these lookups
   * with itself. What these tests are about is the card each kind draws.
   */
  function callMatching(fragment: string): [string, unknown[]] {
    const found = mockedQuery.mock.calls
      .find(c => !String(c[0]).includes('AS page') && String(c[0]).includes(fragment));
    if (!found) throw new Error(`no query contained ${fragment}`);
    return [String(found[0]), found[1] as unknown[]];
  }

  it('carries a place\'s claims on every row that lists one', async () => {
    await answerRoute(getReviewQueue2, { user: ADMIN, query: {} } as never, makeRes() as never);

    // Every point the page shows can be corrected from the dialog it opens in
    // (#583), and a correction claims the field it changed (migration 027). A
    // row that did not carry the claim would show a pin a curator moved as the
    // source's — on the very screen where the next curator decides about it.
    const [contentsSql] = callMatching("'contents' AS kind");
    expect(contentsSql).toContain("'curatedFields', curated_fields");
    const [heldSql] = callMatching("'held' AS kind");
    expect(heldSql).toContain("'curatedFields', loc.curated_fields");
    const [withdrawnSql] = callMatching("'withdrawn' AS kind");
    expect(withdrawnSql).toContain("'curatedFields', el.curated_fields");
    const [answeredSql] = callMatching("'withdrawn-answered' AS kind");
    expect(answeredSql).toContain("'curatedFields', curated_fields");
  });

  it('carries a work\'s claims and its other museums on every row that lists one', async () => {
    await answerRoute(getReviewQueue2, { user: ADMIN, query: {} } as never, makeRes() as never);

    // The same rule one level over (#731): a work is corrected from the row the
    // curator is looking at, so the row carries what is already claimed on it
    // and how far the correction reaches. The held part's key is its own, not
    // the point's — both parts are built by one `jsonb_build_object`, and a
    // shared name would have a work's claims answer under a place's.
    // The pair, contiguously, and not `'curatedFields', curated_fields` alone:
    // the location half of the same statement carries that fragment too, so on
    // its own this assertion would pass with the work's claims deleted.
    const [contentsSql] = callMatching("'contents' AS kind");
    expect(contentsSql).toMatch(
      /'curatedFields', curated_fields,\s*'venueCount', venue_count/,
    );
    const [heldSql] = callMatching("'held' AS kind");
    expect(heldSql).toContain("'workCuratedFields', work.curated_fields");
    expect(heldSql).toContain("'venueCount', work.venue_count");
    // And the row's name *now*, beside the record's: the record is the name as
    // the run saw it and is never rewritten, so a part corrected since would be
    // headed and seeded with the name it no longer has. One key for both kinds,
    // since exactly one lateral is non-null.
    expect(heldSql).toContain("'storedName', COALESCE(loc.name, work.name)");
    // And ordered by it: a work carries no ordinal, so the name is what orders
    // the works on a card, and a retitled one must not sit where its old name
    // sorted while its heading shows the new one.
    expect(heldSql).toContain("COALESCE(part->>'storedName', part->'item'->>'name')");
    // The work's stored article, for the way out to the source its heading offers
    // (#1777), off the same row publishing resolves the work by.
    expect(heldSql).toContain("'wikipediaUrl', work.wikipedia_url,");
    expect(heldSql).toMatch(/SELECT t\.id, t\.name, [^;]*t\.wikipedia_url/);
  });

  it('carries the run\'s own question on every card', async () => {
    await answerRoute(getReviewQueue2, { user: ADMIN, query: {} } as never, makeRes() as never);

    // A row the rule could not settle is held with the doubt written down
    // (ADR-0058) — an art museum with an antiquities department, where whether
    // the exposition is substantially archaeology is nobody's class to answer.
    // The card is where that gets answered, and where a batch can dispose of
    // the row without the object ever being opened (#852), so the note travels
    // with the rest of the object's context on every card, as the code and figures of why the rule
    // let it in (#2650). Through the shared fragment, which is why it
    // is asserted on more than the one kind that carries it today: a column
    // added to one query is exactly the drift `objectContextSelectSql` exists
    // to prevent.
    for (const kind of ["'arrival' AS kind", "'held' AS kind", "'contents' AS kind"]) {
      const [sql] = callMatching(kind);
      // Every kind's question off its own membership (ADR-0153), so a place two
      // kinds doubt carries both, and only off a membership its source still
      // lists, whose run can still take the question back.
      expect(sql).toMatch(/jsonb_agg\(jsonb_build_object\('kindId', note_m\.kind_id, 'why', CASE WHEN note_m\.admission_code IS NULL[\s\S]*?ORDER BY note_m\.source_id\)\s+FROM source_records note_m\s+WHERE note_m\.experience_id = \S+\.id AND [\s\S]*?note_m\.admission = 'admitted' AND note_m\.admission_code IS NOT NULL\) AS admission_whys/);
    }
  });

  it('drops a conflict once the field is no longer claimed', async () => {
    await answerRoute(getReviewQueue2, { user: ADMIN, query: {} } as never, makeRes() as never);

    // Accepting the source releases the claim but leaves the changeset row as
    // the record of what the run did — the claim is what makes it a question
    const [conflictSql] = callMatching("'conflict' AS kind");
    // The claims the proposal meets: the place's, and the proposing source's
    // membership's claim on the type (ADR-0084).
    expect(conflictSql).toContain("(e.curated_fields || COALESCE((");
    expect(conflictSql).toContain('cm.source_id = l.source_id');
    expect(conflictSql).toContain('q.proposed IS NOT NULL');
  });

  it('hydrates only the ids the keys page named, per kind', async () => {
    mockedQuery.mockImplementation(async (sql: string) => (
      String(sql).includes('AS page')
        ? {
          rows: [{
            page: pageOf([
              { kind: 'refused', id: 6218 },
              { kind: 'waiting', id: 11586, subs: ['arrival'] },
            ]),
            total: 2,
            facets: {},
          }],
        }
        : { rows: [] }
    ));

    await answerRoute(getReviewQueue2, 
      { user: ADMIN, query: { sort: 'date', limit: 25 } } as never, makeRes() as never,
    );

    const [refusedSql, refusedParams] = callMatching("'refused' AS kind");
    expect(refusedSql).toContain('e.id = ANY($');
    expect(refusedParams).toContainEqual([6218]);
    const [arrivalsSql, arrivalsParams] = callMatching("'arrival' AS kind");
    expect(arrivalsParams).toContainEqual([11586]);
    expect(arrivalsSql).not.toContain('OFFSET');
    // An arrival is dated by the run that first brought its membership, not the card's newest question (#2703).
    expect(arrivalsSql).toMatch(/l\.id = m\.first_seen_sync_log_id\) AS first_asked_at/);
    // a kind with no key on the page is not asked for at all
    expect(mockedQuery.mock.calls.some(([sql]) => String(sql).includes("'missing' AS kind")))
      .toBe(false);
  });

  it('asks for one row more than the page on the three lists that still page', async () => {
    const res = makeRes();
    // Exactly `limit + 1` rows come back: the extra one is the answer to "is there more",
    // and it must not reach the caller as an item. `keptOut`, `answeredWithdrawals` and
    // `refusedParts` are the only lists that ask it — they are not open questions, so the
    // keys phase does not page them and they keep an offset and a page size of their own.
    mockQueue(sql => (sql.includes("'kept-out' AS kind")
      ? Array.from({ length: 4 }, (_, i) => ({ id: i }))
      : []));

    await answerRoute(getReviewQueue2, { user: ADMIN, query: { limit: 3 } } as never, res as never);

    const answered = res.json.mock.calls[0][0];
    expect(answered.keptOut).toHaveLength(3);
    expect(answered.paging.keptOut).toEqual({ offset: 0, hasMore: true });
    expect(answered.paging.answeredWithdrawals).toEqual({ offset: 0, hasMore: false });
    expect(answered.paging.refusedParts).toEqual({ offset: 0, hasMore: false });
    // And all three asked for `limit + 1`. The mock answers with four rows whatever it is
    // asked, so without this the page size could regress to `limit` and the three items
    // plus `hasMore: true` above would still be produced — by the mock, not the code.
    for (const anchor of [
      "'kept-out' AS kind", "'withdrawn-answered' AS kind", "'contents-refused' AS kind",
    ]) {
      const [, params] = callMatching(anchor);
      expect(params.at(-2)).toBe(4);
    }
  });

  it('stops asking about a proposal a curator already refused', async () => {
    await answerRoute(getReviewQueue2, { user: ADMIN, query: {} } as never, makeRes() as never);

    // Standing by your own edit is recorded as an action, or the card comes
    // back after every run — Aksum's three times in two days, with the source
    // proposing the identical value each time.
    const [conflictSql] = callMatching("'conflict' AS kind");
    expect(conflictSql).toContain('experience_conflict_decisions');
    expect(conflictSql).toContain("d.field = f->>'field'");
  });

  it('compares the refusal by value, so a source that changed its mind is heard', async () => {
    await answerRoute(getReviewQueue2, { user: ADMIN, query: {} } as never, makeRes() as never);

    // The one case a curator must not miss. Suppressing by field would answer
    // every future proposal with an answer given about a different value.
    //
    // Asserted as one predicate rather than as three substrings that could each be
    // satisfied by a sibling fragment of the same statement — the whole point is that
    // the field and the value are tested *together*, on the same row.
    // A place's makers are compared as a set (`answeredValueSql`), every other field as stored.
    const [conflictSql] = callMatching("'conflict' AS kind");
    expect(conflictSql).toMatch(
      /NOT EXISTS \(\s*SELECT 1 FROM experience_conflict_decisions d\s+WHERE d\.experience_id = e\.id\s+AND d\.field = f->>'field'\s+AND \(CASE WHEN f->>'field' = 'makers' THEN [\s\S]+? ELSE d\.declined = COALESCE\(f->'new', 'null'::jsonb\) END\)\)/,
    );
  });

  it.each([
    // A source that stops publishing a claimed `metadata.*` key proposes `undefined`,
    // which JSON.stringify drops from the changeset row — while the refusal of it is
    // stored as jsonb `null`. Compared against SQL NULL that is never true, so the card
    // would return after a refusal that answered 200 and said the question was settled.
    { rule: 'treats a proposal with no value and a refusal of none as the same thing', clause: "COALESCE(f->'new', 'null'::jsonb)" },
    // A run that finds the source agreeing writes no changeset row at all, so
    // the absence of a newer conflict proves nothing. last_seen_sync_log_id is
    // what such a run does leave behind.
    { rule: 'drops a conflict a later run stopped proposing', clause: 'last_seen_sync_log_id' },
    // last_seen is stamped per item inside the loop; the changeset lands in one
    // batch after it. Mid-run the newer value exists and the rows it would be
    // read against do not, so every conflict would vanish for the whole run.
    { rule: 'waits for the later run to finish before reading anything into it', clause: 'prev.completed_at IS NOT NULL' },
    { rule: 'ignores conflicts that only a preview proposed', clause: "l.mode = 'live'" },
  ])('$rule', async ({ clause }) => {
    await answerRoute(getReviewQueue2, { user: ADMIN, query: {} } as never, makeRes() as never);

    const [conflictSql] = callMatching("'conflict' AS kind");
    expect(conflictSql).toContain(clause);
  });

  it('translates the changeset field name to the key curated_fields holds', async () => {
    await answerRoute(getReviewQueue2, { user: ADMIN, query: {} } as never, makeRes() as never);

    // 'imageUrl' is claimed as 'image_url' — the column, not the changeset's
    // word — while 'metadata.website' is in no map at all: a metadata
    // claim names its key (ADR-0077 decision 3), and the field falls back to it.
    // Counted back from the end: the tail is the key map, the families and the
    // page's ids.
    const [, conflictParams] = callMatching("'conflict' AS kind");
    const map = JSON.parse(String(conflictParams.at(-3)));
    expect(map.imageUrl).toBe('image_url');
    expect(map['metadata.website']).toBeUndefined();
  });

  it('resolves a per-language entry to the column its claim is stored under', async () => {
    await answerRoute(getReviewQueue2, { user: ADMIN, query: {} } as never, makeRes() as never);

    // The second lookup, and the reason it exists: a run records one language at
    // a time (#728), and no name of the form `nameLocal.<lang>` is in the map
    // above or ever could be — the languages are the source's. The claim they
    // all fall under is `name_local`, which the upsert honours whole, so without
    // this arm such a conflict would be protected and asked nowhere.
    const [, conflictParams] = callMatching("'conflict' AS kind");
    const families = JSON.parse(String(conflictParams.at(-2)));
    expect(families.nameLocal).toBe('name_local');
    // And `metadata` is deliberately absent: its claims are per key, so a family
    // rule over it would answer a whole-column question of `metadata.website`.
    expect(families.metadata).toBeUndefined();
  });

  it('reads the claim key the way claimKeyFor does, in the same order', async () => {
    await answerRoute(getReviewQueue2, { user: ADMIN, query: {} } as never, makeRes() as never);

    // The SQL is `claimKeyFor` in another runtime, and the two are pinned by
    // shape rather than by structure — nothing can import one into the other.
    // Map first, then the family off the name before the dot, then the
    // field itself: any other order sends `metadata.website` somewhere else.
    const [conflictSql] = callMatching("'conflict' AS kind");
    const claimKey = /COALESCE\(\$\d+::jsonb->>\(f->>'field'\), \$\d+::jsonb->>split_part\(f->>'field', '\.', 1\), f->>'field'\)/;
    // Both readers of it: the claim's author, and whether the claim stands.
    expect(conflictSql.match(new RegExp(claimKey, 'g'))).toHaveLength(2);
  });

  it('names who claimed each field and when, by the key the claim is stored under', async () => {
    await answerRoute(getReviewQueue2, { user: ADMIN, query: {} } as never, makeRes() as never);

    const [conflictSql] = callMatching("'conflict' AS kind");
    // The claim itself is set membership in `curated_fields` and carries no
    // author; the act that put it there is an `edited` log entry, keyed by the
    // *column* name — so the lookup goes through the same map the claim does.
    // Reading it by the changeset's own name would find nothing for
    // `imageUrl`, and the card would say "a curator" about every edit.
    // Both actions that can put a key in `curated_fields`, not just the object's
    // own edit: a correction to a single-point object's point claims `location`
    // on the experience and records `location_edited` (ADR-0029), and matching
    // one of them left exactly that claim unattributed — on the ordinary path,
    // since a corrected site raises a conflict card on every run afterwards.
    expect(conflictSql).toContain("log.action = 'edited'");
    // And the point-level act only where it really claimed the object's field: a
    // point rename writes a `name` key and claims nothing on the experience, so
    // on the action alone the newest rename outranked the edit that claimed the
    // museum's name and the card named a curator who never claimed it.
    expect(conflictSql).toContain("log.action = 'location_edited'");
    expect(conflictSql).toContain("(log.details->>'anchorMoved')::boolean");
    expect(conflictSql).toMatch(/log\.details \? COALESCE\(\$\d+::jsonb->>\(f->>'field'\),/);
    // Newest wins, and `created_at` alone does not decide it: two edits in one
    // request share a timestamp, so the id breaks the tie the way it does
    // everywhere else in this file.
    expect(conflictSql).toContain('ORDER BY log.created_at DESC, log.id DESC');
    // A curator with no display name is still a person who decided: the card
    // says "a curator", never `null` and never an email address.
    expect(conflictSql).toContain(BLANK_NAME_FALLBACK);
  });

  it('reads the log through the log’s own per-row scope, not the object’s', async () => {
    await answerRoute(getReviewQueue2, { user: CURATOR, query: {} } as never, makeRes() as never);

    const [conflictSql] = callMatching("'conflict' AS kind");
    // The outer filter admits an object through *any* of its regions, so a curator
    // scoped to one of them sees a card about an object another curator edited under a
    // region they do not cover. Reading the log per experience would then name that
    // curator, their dates and the values they applied — the rows `getCurationLog`
    // drops for the same reader. Same predicate, same shape: a row belonging to no
    // region is an admin's or a global curator's act and stays visible to everyone.
    expect(conflictSql).toContain('log.region_id IS NULL');
    expect(conflictSql).toContain('log.region_id IN (SELECT id FROM curator_scoped_regions)');
    // Both reads, not only the first: the claim and the earlier decisions come from the
    // same table and leak the same way.
    expect(conflictSql.match(/log\.region_id IN \(SELECT id FROM curator_scoped_regions\)/g))
      .toHaveLength(2);
  });

  it('does not filter the log for an admin, who is scoped to everything', async () => {
    await answerRoute(getReviewQueue2, { user: ADMIN, query: {} } as never, makeRes() as never);

    const [conflictSql] = callMatching("'conflict' AS kind");
    expect(conflictSql).not.toContain('log.region_id IN');
  });

  it('carries the earlier decisions on the same field, and the run date the card asks about', async () => {
    await answerRoute(getReviewQueue2, { user: ADMIN, query: {} } as never, makeRes() as never);

    const [conflictSql] = callMatching("'conflict' AS kind");
    // Both answers record their fields in `details.fields`, so a field's history is
    // those entries naming it — an empty array rather than null, because the card
    // renders a list and "nothing decided yet" is a list of none.
    //
    // Both kinds, and not only acceptances: a trail that showed one of them would
    // report a field answered once when it was answered twice, and would say the
    // field went the source's way every time it went the other.
    expect(conflictSql).toContain("log.action IN ('accepted_source', 'declined_source')");
    expect(conflictSql).toContain("'action', log.action");
    expect(conflictSql).toContain("d->>'field' = f->>'field'");
    expect(conflictSql).toContain("'[]'::jsonb)))");
    // The run's own date, read off the log the item already names.
    expect(conflictSql).toContain('l.completed_at AS run_completed_at');
  });

  it('reads nothing into a run that closed without recording anything', async () => {
    await answerRoute(getReviewQueue2, { user: ADMIN, query: {} } as never, makeRes() as never);

    // Status cannot answer this: a run that throws after the item loop records
    // its changes and only then marks itself failed. The markers can.
    const [conflictSql] = callMatching("'conflict' AS kind");
    expect(conflictSql).toContain('"externalId":"changeset"');
    expect(conflictSql).toContain(ORPHANED_RUN_ERROR);
    expect(conflictSql).not.toContain("prev.status <> 'failed'");
  });

  it('still reads a run that failed after recording its batch', async () => {
    await answerRoute(getReviewQueue2, { user: ADMIN, query: {} } as never, makeRes() as never);

    // recordSyncFailure writes the changes and *then* marks the log failed, so
    // keying on status would suppress the inference for a run whose changeset
    // is entirely on record — resurfacing a conflict the source withdrew
    const [conflictSql] = callMatching("'conflict' AS kind");
    expect(conflictSql).not.toMatch(/prev\.status/);
  });

  /**
   * Anchor fragments unique to each of the three newer kinds, and to
   * `missing`'s new predicate. `held` and `conflicts` both contain
   * `q.proposed IS NOT NULL`, which is exactly the sibling-satisfies-the-
   * assertion trap the review of the previous task's branch found — so each
   * anchor here is text only its own query carries.
   */
  // Each kind's own label, since the statements are sent at once and in no fixed order (#2719).
  const QUEUE_KIND_ANCHOR = {
    arrival: "'arrival' AS kind",
    missing: 'e.missing_since IS NOT NULL',
    held: "'held' AS kind",
    contents: "el.curation_state = 'pending'",
    withdrawn: 'el.missing_since IS NOT NULL',
    refused: "'refused' AS kind",
    conflicts: "'conflict' AS kind",
  } as const;

  async function capturedQueueSql(
    kind: keyof typeof QUEUE_KIND_ANCHOR,
    user: typeof ADMIN | typeof CURATOR = ADMIN,
  ): Promise<string> {
    mockedQuery.mockClear();
    await answerRoute(getReviewQueue2, { user, query: {} } as never, makeRes() as never);
    const [sql] = callMatching(QUEUE_KIND_ANCHOR[kind]);
    return sql;
  }

  it('offers an arrival only where it is answerable', async () => {
    const sql = await capturedQueueSql('arrival', CURATOR);
    // An arrival is a membership arriving (#822): its state and its
    // admission are read off the membership, joined to the place — any
    // membership, one card each, in scope by its own source (#1264).
    expect(sql).toMatch(/JOIN source_records m ON m\.experience_id = e\.id\s/);
    expect(sql).not.toContain('m.source_id = e.source_id');
    expect(sql).toContain('ca.source_id = m.source_id');
    expect(sql).toContain("m.curation_state = 'pending'");
    // A refused row is already invisible for a reason with its own card
    // (§ 2.3): asking "may readers see this?" about it asks the second
    // question first.
    expect(sql).toContain(membershipAdmittedSql('m'));
    // A row the source has stopped offering has no verdict to give (§ 3.6).
    expect(sql).toContain('e.missing_since IS NULL');
    // Without the scope filter a region curator is shown work they cannot open.
    expect(sql).toContain('curator_scoped_regions');
  });

  it('raises no missing card for a row no reader ever saw', async () => {
    // ADR-0025 § 3.6: nobody has seen this row yet, so there is no verdict
    // to give about whether it disappeared from in front of anyone.
    expect(await capturedQueueSql('missing')).toContain(placeOfferedSql('e'));
  });

  it('names the run whose proposal is held, and drops a card with nothing in it', async () => {
    const sql = await capturedQueueSql('held', CURATOR);
    expect(sql).toContain('m.pending_change_sync_log_id IS NOT NULL');
    expect(sql).toContain('ch.sync_log_id = m.pending_change_sync_log_id');
    // Every membership of the place, one card each (#1264): a proposal is held
    // on the membership whose source's run made it, so two memberships hold two
    // runs' proposals and never one proposal twice.
    expect(sql).toMatch(/JOIN source_records m ON m\.experience_id = e\.id\s/);
    expect(sql).not.toContain('m.source_id = e.source_id');
    expect(sql).toContain('ca.source_id = m.source_id');
    // jsonb_agg over an empty set returns NULL, and an empty card is worse than
    // none — on either half: the object's own held fields, or its parts'.
    expect(sql).toMatch(/WHERE \(q\.proposed IS NOT NULL OR q\.proposed_parts IS NOT NULL\)/);
  });

  it('carries the held fields of the object\'s parts, resolved to the rows the card can open', async () => {
    // ADR-0037: the run records a held re-attribution of a work, or a held
    // rename of a place, in the changeset's contents record; the card shows it
    // as a group under the part's name, and needs the stored row behind the
    // record to open it — a coordinate for a place, the picture and the maker
    // for a work. Held entries only: a change the run wrote is news, not a
    // question, and a field a claim refused is the conflict card's.
    const sql = await capturedQueueSql('held');
    expect(sql).toContain('AS proposed_parts');
    expect(sql).toMatch(/ch\.contents/);
    expect(sql).toMatch(/'locations'/);
    expect(sql).toMatch(/'treasures'/);
    expect(sql).toMatch(/FROM experience_locations/);
    expect(sql).toMatch(/FROM treasures/);
    // A card whose only held field is a part's is still a card.
    // The object's half is a scalar subquery over the field rows, so the part half
    // is not cut away by a join with nothing held in it.
    expect(sql).not.toMatch(/JOIN\s+experience_sync_change_fields/);
  });

  it('excludes a refused row from the held card', async () => {
    // Already invisible for its own reason (§ 2.3) — the held proposal is not
    // the question to ask about a row its kind has turned down. The
    // membership's verdict, since the pointer is the membership's too (#822).
    const sql = await capturedQueueSql('held');
    expect(sql).toContain(membershipAdmittedSql('m'));
  });

  it('excludes a row the source has stopped listing from the held card', async () => {
    // That is `missing`'s question, and a row can be visible, flagged
    // missing_since, and holding a proposal all at once — asking both would
    // put the same row under two contradictory cards.
    const sql = await capturedQueueSql('held');
    expect(sql).toContain('e.missing_since IS NULL');
  });

  it('holds only the fields the gate refused, not a field a claim already refused', async () => {
    // The pointer is set for *any* refused proposal (experienceUpsert.ts's
    // proposedAnything), a curator's own claim included — so without this
    // filter a claimed field would carry both a `conflicts` card (answerable)
    // and a `held` twin (not), and the twin would outlive an `accept-source`
    // answer to the first.
    //
    // Read off the field's own flag, not from the absence of a claim (#519): an
    // elimination would silently reclassify any future third reason a write was
    // refused as gate-held, and this card is what publishing then writes.
    const sql = await capturedQueueSql('held');
    expect(sql).toContain('(cf.held AND NOT EXISTS (SELECT 1 FROM experience_held_decisions');
    // A field row states both flags in the shape it is read as (`'curatedConflict',
    // cf.curated_conflict`); the filter itself must not ask the second.
    const filters = sql.replace("'curatedConflict', cf.curated_conflict", '');
    expect(filters).not.toContain('curated_conflict');
    expect(filters).not.toContain('curatedConflict');
  });

  it('drops a held row the curator has already answered, at either level', async () => {
    // #722: publishing one field of six leaves the pointer standing for the
    // other five, and refusing one writes nothing at all — so the card cannot
    // be keyed on the pointer alone any more. A row that was answered has to
    // leave the card, or the curator meets a value they have applied or refused
    // being proposed to them again.
    //
    // Both halves carry it, keyed differently: the object's own field by name,
    // a part's by the record, the work or the point the entry names. And by value on both, so a source
    // that comes back with something different is heard.
    const sql = await capturedQueueSql('held');
    expect(sql).toContain('experience_held_decisions');
    expect(sql).toContain('d.record_id IS NULL AND d.treasure_id IS NULL');
    expect(sql).toContain('d.treasure_id = ');
    expect(sql).toContain("d.value = COALESCE(cf.new, 'null'::jsonb)");
    expect(sql).toMatch(/d\.value = COALESCE\([^)]*->'new', 'null'::jsonb\)/);
    // The row-level guard as well as the field-level one: a card whose every
    // held row is answered must not stand with nothing on it.
    expect(sql).toMatch(/NOT EXISTS \(\s*SELECT 1 FROM experience_held_decisions/);
  });

  it('labels all three new kinds, like the four that predate them', async () => {
    // `ReviewQueueItem.kind` is declared required and is a real column on the
    // older four (`'missing' AS kind` and its siblings). The three added here did
    // not select it, so three of the union's values were never sent while
    // the type said they always are — and a card cannot ask what it is.
    for (const [kind, label] of [
      ['arrival', "'arrival' AS kind"],
      ['held', "'held' AS kind"],
      ['contents', "'contents' AS kind"],
    ] as const) {
      expect(await capturedQueueSql(kind), `${kind} does not label itself`).toContain(label);
    }
  });

  it('raises no contents card for a row the source has stopped listing', async () => {
    // The same row under two headings would ask two questions whose answers
    // contradict each other: "may readers see these twelve works?" is not
    // answerable while "did this venue disappear?" is open. `arrivals` and
    // `held` both carry this guard; `contents` was the one that did not.
    const sql = await capturedQueueSql('contents');
    expect(sql).toContain('e.missing_since IS NULL');
  });

  it('counts a visible experience holding unread locations, and only unread ones', async () => {
    const sql = await capturedQueueSql('contents');
    // One card per membership holding unread rows it placed (#1290): the
    // membership is offered, so an arrival is the other card.
    expect(sql).toContain(contentsWaitingSql('e', 'm'));
    // Anchored inside the points subquery rather than on the statement, because the
    // same fragment is legitimately elsewhere in it: `offeredLocationSql` is what
    // `contentsWaitingSql` composes too, and a `.toContain` over the whole text
    // stayed green once already with the clause it was about deleted. Sliced rather
    // than matched with a nested quantifier — the comment lines inside the subquery
    // would need `(?:…)*`, which `security/detect-unsafe-regex` objects to, fairly,
    // in a file whose other guards say a safety check must not itself backtrack.
    const points = sql.slice(sql.indexOf(`FROM ${pointsShownSql('e.id', 'el')}`));
    const where = points.slice(0, points.indexOf(') el'));
    // A part's line point by its part's record, every other point by its own state (ADR-0213).
    expect(where).toContain(`WHERE ${pointAskedUnreadSql('el')}`);
    expect(where).toContain("el.missing_since IS NULL AND el.existence <> 'lost'");
    expect(where).toContain("el.curation_state = 'pending'");
  });

  it('does not count a withdrawn or lost pending point as unread', async () => {
    // Neither a point the source has stopped offering nor one a curator has
    // declared gone from the world is "unread" in any sense a reader would
    // notice: every reader-facing location read carries the same fragment, so
    // publishing either changes nothing on screen. Both terms asserted, because
    // the count that drops one of them would still pass on the other.
    const sql = await capturedQueueSql('contents');
    expect(sql).toContain("el.missing_since IS NULL AND el.existence <> 'lost'");
  });

  it('counts a treasure held by either its link or the work itself', async () => {
    // A link's curation_state and its treasure's are independent axes
    // (ADR-0025): a work is checked once, globally, a link "as being HERE".
    // getExperienceTreasures gates both separately, and this count has to
    // ask the same two questions or a treasure whose link was reviewed while
    // the shared work was not would be invisible and unasked-about forever.
    const sql = await capturedQueueSql('contents');
    expect(sql).toContain('JOIN treasures t ON t.id = et.treasure_id');
    // One WHERE, both axes: the offered term sits between them since ADR-0044,
    // and the test below pins that adjacency.
    expect(sql).toMatch(
      /WHERE et\.experience_id = e\.id[\s\S]{0,400}?AND \(et\.curation_state = 'pending' OR t\.curation_state = 'pending'\)/,
    );
  });

  it('hands both counts over as numbers, not as bigint strings', async () => {
    // `COUNT(*)` is bigint and `pg` returns those as strings, so an uncast count
    // arrives as "12". Coercion covers arithmetic; it does not cover a plural
    // rule, which compares against 1 — and `'1' === 1` is false, so the queue
    // page would read "1 points" to the curator it is asking.
    const sql = await capturedQueueSql('contents');
    // Twice, one per lateral: the two counts are computed in separate subqueries
    // now, so a cast dropped from either is a cast dropped from a card.
    expect(sql.split('COUNT(*)::int AS total')).toHaveLength(3);
  });

  it('cannot multiply locations by treasures, because neither is joined to the other', async () => {
    // They are independent one-to-many on the same experience, so joined side by
    // side their rows are a product — 3 pending points and 12 pending works make
    // 36. `COUNT(DISTINCT ...)` would absorb that; a list cannot, and would show
    // each point twelve times. Aggregated in their own laterals the product has
    // nowhere to form, which is a stronger promise than counting distinctly and is
    // asserted as such: no top-level join to either table.
    const sql = await capturedQueueSql('contents');
    // Every join type, not only the one the old query used: a plain `JOIN` forms
    // the same product, and an assertion naming `LEFT JOIN` would have watched
    // the wrong keyword. Neither table is joined at all here — each is read
    // inside its own lateral — so the strings themselves must be absent.
    // The points an object shows are read through `pointsShownSql` and
    // `somePointShownSql`, whose own joins reach the points of the place's
    // leaves, never a product.
    // And the line points of the parts nobody has read (`pointAskedUnreadSql`),
    // a set of point ids its own subquery reads, joined to nothing outside it.
    const outside = sql
      .replace(/JOIN experience_locations upl ON upl\.experience_id = upr\.experience_id/g, '')
      .replace(/JOIN experience_locations (\w+)_of_leaf ON \1_of_leaf\.experience_id = \1_wl\.leaf_id/g, '')
      .replace(/JOIN experience_locations (\w+) ON \1\.experience_id = \1_leaf\.leaf_id/g, '');
    expect(outside).not.toContain('JOIN experience_locations');
    expect(outside).not.toContain('JOIN experience_treasures');
    // Three laterals: the points, the works, and the one point the held
    // coordinate takes along — a scalar, one row per object, which cannot
    // multiply anything.
    expect(sql.split('CROSS JOIN LATERAL')).toHaveLength(4);
  });

  it('excludes a refused row from the contents card', async () => {
    const sql = await capturedQueueSql('contents');
    expect(sql).toContain(membershipOfferedSql('m'));
  });

  it('names the kind, the source and the external id on all three new kinds, like the older four do', async () => {
    // An arrival names an object without naming what it is or which gated
    // source it arrived from, and "which kind is this" is most of the
    // judgement. The kind is the membership's (#819). The external id is the membership's,
    // the id its own source knows the place by (#1264).
    for (const kind of ['arrival', 'held', 'contents'] as const) {
      const sql = await capturedQueueSql(kind);
      expect(sql).toContain('m.external_id');
      expect(sql).toContain('kd.name AS kind_name');
    }
  });

  it('names each unread work by its own id, so the card can open it', async () => {
    // The contents card lists the works waiting under a museum, and a curator
    // deciding about twelve unread paintings needs somewhere to look each one up.
    // The id is the work's Wikidata item, which is where the name links to (#806),
    // and the article beside it is the one its run stored (#2717).
    const sql = await capturedQueueSql('contents');
    // One contiguous pattern over the works projection rather than two fragments
    // that could each be satisfied elsewhere in the statement: the id is a key of
    // the object every `pending_works` row is built from — the aggregate ordered
    // by fame is the works lateral's own, the points' orders by ordinal — and it
    // is read off the subquery that selects the treasure's columns.
    expect(sql).toMatch(
      /'iconic', is_iconic,\s*(?:--[^\n]*\n\s*)*'externalId', external_id,\s*(?:--[^\n]*\n\s*)*'wikipediaUrl', wikipedia_url\s*\)\s*ORDER BY sitelinks_count DESC NULLS LAST, id\)/,
    );
    expect(sql).toMatch(/t\.is_iconic, t\.sitelinks_count, t\.external_id,\s*t\.wikipedia_url,/);
  });

  it('limits a curator to what their scope reaches, for each of the three new kinds', async () => {
    // The weak `curator_scoped_regions` check above is satisfied by the CTE
    // prelude alone, which every query carries whether or not it is actually
    // scoped — so the real assertion is the JOIN a curator's request adds,
    // mirroring 'limits a curator to experiences their scope reaches' above.
    for (const kind of ['arrival', 'held', 'contents'] as const) {
      const sql = await capturedQueueSql(kind, CURATOR);
      expect(sql).toContain('JOIN curator_scoped_regions s ON s.id = er.region_id');
    }
  });

  /**
   * The eighth kind: a point the source stopped offering, waiting on a verdict
   * (ADR-0026, #541).
   *
   * One row per container, listing the points inside it, because the queue is a
   * list of objects and a serial site can lose two components in one run. The
   * decision is per point — `POST /locations/:locationId/state` — which is the
   * same shape the gated `contents` card already has.
   */
  it('asks about a point the source stopped offering', async () => {
    const sql = await capturedQueueSql('withdrawn');

    expect(sql).toContain('el.missing_since IS NOT NULL');
    // Only the points nobody has answered for. A verdict leaves `missing_since`
    // standing (it is what keeps the point off the map), so without these two the
    // card would come back for ever with the answer already recorded on it.
    expect(sql).toContain("el.source_membership = 'present'");
    expect(sql).toContain("el.existence = 'extant'");
  });

  it('asks nothing about a point no reader ever saw', async () => {
    const sql = await capturedQueueSql('withdrawn');

    // The same reasoning ADR-0025 § 3.6 applies to an unread object: the card asks
    // whether a place readers could see has gone, and about an arrival the gate never
    // released there is no such fact. Reachable, not theoretical — a gated source can
    // offer a point and withdraw it before anyone publishes it.
    expect(sql).toContain("el.curation_state <> 'pending'");
  });

  it('leaves a held withdrawal out, because the run did not perform one', async () => {
    const sql = await capturedQueueSql('withdrawn');

    // A withdrawal waiting on its replacement has `missing_since IS NULL` — the
    // point is still on the map — so it cannot reach this query at all. Asserted
    // on the arrival's own column rather than trusting that: the pairing is what
    // says a withdrawal is in flight, and a curator asked "did this go?" about a
    // point they can still see has no true answer to give.
    expect(sql).toContain('el.withdrawal_deferred_for_location_id');
  });

  it('does not offer a point that is itself on its way out as the replacement', async () => {
    const sql = await capturedQueueSql('withdrawn');

    // `replacedMetres` is the difference between "gone" and "moved", and the card turns
    // its whole sentence on it — including "readers never lost it". A deferral holds one
    // departure per unread arrival, so a run that drops two points of one reference and
    // offers a single arrival leaves the second one visible with an arrival pointing at
    // it: offered by `offeredLocationSql`, metres away, and about to go. Measured as a
    // replacement it makes the card promise a part the source stopped listing is still
    // listed. It is the same departure paused.
    const moved = sql.slice(sql.indexOf("'replacedMetres'"), sql.indexOf('ORDER BY el.missing_since'));
    expect(moved).toContain('pausing.withdrawal_deferred_for_location_id = moved.id');
    expect(moved).toContain('NOT EXISTS');
  });

  it('says how much the object holds, on every kind', async () => {
    // "A point of Berlin Modernism Housing Estates is gone" reads differently at one
    // part of seven and at the only part there was — and so does a proposed
    // description of one component, which is the case that found this (UNESCO 1239).
    // So it rides on the shared object-context fragment rather than on the two cards
    // that happen to need it today, and this asserts every kind carries it —
    // `conflicts` first among equals, since the Berlin card is a conflict and is the
    // case that asked for the count at all.
    for (const kind of ['arrival', 'missing', 'held', 'contents', 'withdrawn', 'conflicts', 'refused'] as const) {
      const sql = await capturedQueueSql(kind);
      expect(sql, `${kind} lost the point count`).toContain('AS offered_locations');
      // Both terms, because the count is what "made of N places" reads: written by
      // hand it counted a point a curator had declared gone from the world.
      expect(sql, `${kind}'s point count stopped using the shared predicate`)
        .toMatch(/off\.missing_since IS NULL AND off\.existence <> 'lost'/);
      // And a point is counted once while it moves: the unread replacement of a
      // stored pin is the same place, not a second one (Ephesus, run 146).
      expect(sql, `${kind} counts a moved point twice`)
        .toMatch(/replaced\.id = off\.withdrawal_deferred_for_location_id\s+AND replaced\.missing_since IS NULL AND replaced\.existence <> 'lost' AND replaced\.merged_into_id IS NULL\)\)::int\s+AS offered_locations/);
      expect(sql, `${kind} lost the works count`).toContain('AS counted_works_total');
      // The works count is what "N famous works" reads, and a link the source
      // has stopped placing here is not one the museum holds (ADR-0044).
      const worksCount = sql.slice(
        sql.lastIndexOf('FROM experience_treasures et', sql.indexOf('AS counted_works_total')),
        sql.indexOf('AS counted_works_total'),
      );
      expect(worksCount, `${kind}'s works count stopped hiding withdrawn links`)
        .toContain('et.missing_since IS NULL');
    }
  });

  it('tells a moved point from an arrived one, and a work on show elsewhere from a new one', async () => {
    // The card's two sentences turn on these: "1 point moved" rather than "1 new
    // point" where the unread row replaces a stored pin (Ephesus, run 146), and
    // "readers already see it in another list" where an unread link leads to a
    // work on show in another museum (Boy with Thorn, the Capitoline Museums).
    const sql = await capturedQueueSql('contents');
    // A pin a curator has declared gone is replaced by nothing: the arrival is
    // then the object's point, and both the row and the count of places say so.
    expect(sql).toMatch(/WHERE old\.id = el\.withdrawal_deferred_for_location_id\s+AND old\.missing_since IS NULL AND old\.existence <> 'lost' AND old\.merged_into_id IS NULL\) AS replaces/);
    expect(sql).toContain('COUNT(*) FILTER (WHERE replaces IS NOT NULL)::int AS moved');
    expect(sql).toContain('points.moved AS pending_moved_locations');
    // And a move leads the capped list, so the card is sent the row it pairs
    // with the object's coordinate unless more points moved than the cap holds.
    // The point the held coordinate takes along leads, by the publish's own
    // rule, then a move of a pin still offered; one whose pin a curator has
    // declared gone replaces nothing the card could mark.
    expect(sql).toContain('pair.id AS coordinates_move_point_id');
    expect(sql).toMatch(/ORDER BY el\.id IS DISTINCT FROM pair\.id,\s+NOT EXISTS \(/);
    expect(sql).toContain("cf.field = 'location' AND cf.held");
    // Asked of the change row the publish reads, and of nothing a curator has
    // claimed since: the publish skips a claimed field, and the point with it.
    expect(sql).toMatch(/AND experience_id = e\.id\s+ORDER BY id DESC LIMIT 1\) AS held/);
    expect(sql).toContain("AND NOT ('location' = ANY(e.curated_fields))");
    expect(sql).toContain('COUNT(*) FILTER (WHERE on_show_elsewhere)::int AS on_show');
    // On show means the reader's whole question, asked of another museum's link.
    expect(sql).toMatch(/shown\.experience_id <> e\.id\s+AND /);
    expect(sql).toContain(linkedForReaderSql('shown_in', 'shown'));
    // And the venues are named, for the dialog a row opens.
    expect(sql).toContain(`${venuesSql('t')} AS venues`);
  });

  it('offers only links the source still places here on the contents card, and names only those', async () => {
    // A withdrawn link can never be published — the publish statement carries the
    // same term — so a card counting it would ask a question its own button
    // cannot answer; and the refusal's list of famous works is what the run
    // counted, which no longer includes a work it has since placed elsewhere.
    const contents = await capturedQueueSql('contents');
    expect(contents).toMatch(
      /et\.missing_since IS NULL\s+AND \(et\.curation_state = 'pending' OR t\.curation_state = 'pending'\)/,
    );
    const refused = await capturedQueueSql('refused');
    // `counted_works_total` precedes the named list, so the end marker is the
    // list's own closing alias, not the first `counted_works` in the text.
    const named = refused.slice(refused.indexOf('AS w,'), refused.indexOf('top) AS counted_works'));
    expect(named).toContain('et.missing_since IS NULL');
  });

  it('states the works total once, not twice, on the refusal kinds', async () => {
    // Both counts come from the shared fragment, and the refusal query must not
    // select the total itself: two columns of the same name are legal SQL and the
    // driver hands over whichever came last — so the duplicate would be invisible
    // rather than loud.
    const sql = await capturedQueueSql('refused');
    expect(sql.split('AS counted_works_total')).toHaveLength(2);
  });

  it('names each withdrawn point, rather than counting them', async () => {
    const sql = await capturedQueueSql('withdrawn');

    // The verdict is per point, so the card needs the id to send it to — and the
    // name and reference to say which point it is about. Bilbao's is nameless,
    // which is why the reference travels beside the name rather than instead of it.
    expect(sql).toContain('jsonb_agg');
    expect(sql).toContain('el.external_ref');
    expect(sql).toContain('el.id');
    // The distance measures a replacement a reader can actually see: one that is
    // itself withdrawn, or declared gone, replaces nothing.
    expect(sql).toMatch(/moved\.missing_since IS NULL AND moved\.existence <> 'lost'/);
  });

  it('excludes a refused or unread container from the withdrawal card', async () => {
    const sql = await capturedQueueSql('withdrawn');

    // Same reasoning the other kinds carry: a refused row is already invisible for
    // a reason with its own card, and nobody has seen an unread one, so no point
    // inside it disappeared from in front of anyone.
    expect(sql).toContain(placeOfferedSql('e'));
  });

  it('limits a curator to what their scope reaches on the withdrawal card too', async () => {
    const sql = await capturedQueueSql('withdrawn', CURATOR);
    expect(sql).toContain('JOIN curator_scoped_regions s ON s.id = er.region_id');
  });

  it('returns the withdrawal kind under its own response key, in the page’s order', async () => {
    const res = makeRes();
    mockQueue(sql => (sql.includes("'withdrawn' AS kind")
      ? [{ id: 502, name: 'Bilbao Fine Arts Museum' }]
      : []));

    await answerRoute(getReviewQueue2, { user: ADMIN, query: {} } as never, res as never);

    const body = res.json.mock.calls[0][0];
    expect(body.withdrawn).toEqual([
      expect.objectContaining({ id: 502, name: 'Bilbao Fine Arts Museum' }),
    ]);
    // The array is a lookup by id now, and `order` is what says where the card
    // goes: one list across the kinds, ordered by the date of the run that asked
    // (ADR-0051), so a per-kind pager would have nothing to page.
    expect(body.order).toContainEqual(expect.objectContaining({ kind: 'withdrawn', id: 502 }));
    expect(body.paging).not.toHaveProperty('withdrawn');
  });

  it('returns the three new kinds under their own response keys', async () => {
    const res = makeRes();
    mockQueue(sql => (sql.includes("'arrival' AS kind")
      ? [{ id: 11586, name: 'Memorial to the Murdered Jews of Europe' }]
      : []));

    await answerRoute(getReviewQueue2, { user: ADMIN, query: {} } as never, res as never);

    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      arrivals: [
        expect.objectContaining({ id: 11586, name: 'Memorial to the Murdered Jews of Europe' }),
      ],
      held: [],
      contents: [],
    }));
  });

  it('splits one waiting key into the cards the object actually holds', async () => {
    const res = makeRes();
    // The three gated kinds are one key per object (ADR-0051 decision 2) — an
    // object holding an unread arrival and unread works is one question in the
    // list — and `subs` is what says which cards to draw for it. An object
    // holding only works must not be asked for as an arrival.
    mockedQuery.mockImplementation(async (sql: string) => (
      String(sql).includes('AS page')
        ? {
          rows: [{
            page: pageOf([{ kind: 'waiting', id: 6205, subs: ['contents'] }]), total: 1, facets: {},
          }],
        }
        : { rows: [] }
    ));

    await answerRoute(getReviewQueue2, { user: ADMIN, query: {} } as never, res as never);

    const [, contentsParams] = callMatching("'contents' AS kind");
    expect(contentsParams).toContainEqual([6205]);
    for (const absent of ["'arrival' AS kind", "'held' AS kind"]) {
      expect(mockedQuery.mock.calls.some(([sql]) => String(sql).includes(absent))).toBe(false);
    }
  });

  it('states the total and the facets the keys phase counted', async () => {
    const res = makeRes();
    // The counts are counted under the filter the curator set, over the whole
    // union rather than over the page — a client holding 25 rows of 1 630 can
    // count nothing, and without the union the page could only say "the first
    // N of this kind, and there may be more".
    const facets = { kind: [{ kind: 'arrival', count: 52 }], source: [], region: [], picked: null, run: [], setAside: { batches: 0 } };
    mockedQuery.mockImplementation(async (sql: string) => (
      String(sql).includes('AS page')
        ? { rows: [{ page: [], total: 1630, facets }] }
        : { rows: [] }
    ));

    await answerRoute(getReviewQueue2, { user: ADMIN, query: { cursor: 'eyJ4IjoxfQ' } } as never, res as never);

    const body = res.json.mock.calls[0][0];
    expect(body.total).toBe(1630);
    expect(body.facets).toEqual(facets);
    // The cursor the reader arrived on and the one that opens the next page: a
    // list that shrinks while it is read cannot be paged by an offset, so where
    // the reader is *is* the last key of the page they were handed.
    expect(body.paging.cursor).toBe('eyJ4IjoxfQ');
    expect(body.paging.nextCursor).toBeNull();
  });

  describe('the withdrawals a curator has already answered', () => {
    it('asks for the points whose verdict stands and which no reader can see', async () => {
      await answerRoute(getReviewQueue2, { user: ADMIN, query: {} } as never, makeRes() as never);

      // Both halves of the criterion, and neither alone is it. A verdict stands —
      // which is what there is to take back, and what no arm of `locationWriter`
      // can produce, both columns being a curator's by the schema's own comment —
      // and no reader-facing read shows the point, which is what makes this list
      // the only way back rather than a second copy of the map. One whose verdict
      // a run has since overtaken fails the second half and is on the map.
      const [answeredSql] = callMatching("'withdrawn-answered' AS kind");
      expect(answeredSql).toContain(
        "(el.source_membership = 'former' OR el.existence = 'lost')");
      expect(answeredSql).toContain(
        `NOT (${offeredLocationSql('el')})`);
    });

    it('cannot show a point the card above is still asking about', async () => {
      await answerRoute(getReviewQueue2, { user: ADMIN, query: {} } as never, makeRes() as never);

      // Disjoint by construction rather than by a guard: the waiting query wants
      // both axes clean, this one wants either set. It has to be construction,
      // because a point can be answered and then withdrawn *again* — a false
      // alarm clears the flag, the source drops the point once more, and the run
      // re-flags a row that already carries a decision date. Keyed on that date
      // the same point would raise two cards at once, one of them with nothing on
      // it to take back.
      const [answeredSql] = callMatching("'withdrawn-answered' AS kind");
      const [waitingSql] = callMatching("'withdrawn' AS kind");
      expect(waitingSql).toContain("el.source_membership = 'present'");
      expect(waitingSql).toContain("el.existence = 'extant'");
      expect(answeredSql).not.toContain('el.state_decided_at IS NOT NULL');
    });

    it('carries no object-level guard, because it asks nothing', async () => {
      await answerRoute(getReviewQueue2, { user: ADMIN, query: {} } as never, makeRes() as never);

      // The queue's questions exclude a refused, unread or missing *object* so
      // that one row never raises two cards whose answers contradict each other.
      // This list asks nothing, so there is nothing to contradict — and each of
      // those guards hides the object from readers, which makes the point inside
      // it more unreachable rather than less. Pinned because dropping them was
      // the deliberate part: copied from the card above, the guards would take a
      // verdict off the only screen that can undo it.
      const [answeredSql] = callMatching("'withdrawn-answered' AS kind");
      expect(answeredSql).not.toContain(placeOfferedSql('e'));
      expect(answeredSql).not.toContain('e.missing_since IS NULL');
    });

    it('names the curator through the log, under the log’s own scope', async () => {
      await answerRoute(getReviewQueue2, { user: CURATOR, query: {} } as never, makeRes() as never);

      // A curation act belongs to the region it was made in: the log endpoint
      // drops an act made by a curator of region B for a reader scoped only to A,
      // and the conflict card takes the same care. `state_decided_by` carries no
      // region and would name them anyway, which is why this reads the log.
      const [answeredSql] = callMatching("'withdrawn-answered' AS kind");
      expect(answeredSql).toContain('experience_curation_log log');
      expect(answeredSql).toContain('log.region_id IN (SELECT id FROM curator_scoped_regions)');
      expect(answeredSql).not.toContain('JOIN users u ON u.id = el.state_decided_by');
    });

    it('picks the newest verdict first and only then asks whether it can be named', async () => {
      await answerRoute(getReviewQueue2, { user: CURATOR, query: {} } as never, makeRes() as never);

      // The scope test belongs in the select list, not in the subquery's WHERE, and the
      // difference is which act gets named. In the WHERE it returns the newest act this
      // reader may *see*; in the select list it returns the newest act, named or not.
      // Those differ exactly when the newest act is out of scope and an older one is
      // not — and `decidedAt` and `note` come off `experience_locations`, which carries
      // no region, so the WHERE form composed one sentence out of two acts: an earlier
      // curator's name over a later curator's timestamp and words.
      const [answeredSql] = callMatching("'withdrawn-answered' AS kind");
      expect(answeredSql).toMatch(/SELECT CASE WHEN [\s\S]*? THEN u\.display_name END/);
      // ...and the scope term appears once, so it cannot also still be narrowing the rows.
      expect(answeredSql.split('log.region_id IS NULL')).toHaveLength(2);
    });

    it('caps the points it lists, and says how many there are', async () => {
      await answerRoute(getReviewQueue2, { user: ADMIN, query: {} } as never, makeRes() as never);

      // Capped where the waiting card is not, and the difference is that this list only
      // grows: a point enters when it is answered and leaves only if the verdict is taken
      // back. On the catalogue's largest serial nomination, 758 points, an object worked
      // through over months would arrive as one card of hundreds of rows. The total sits
      // beside the list because a list without one is a silent cap — the module's own rule.
      const [answeredSql] = callMatching("'withdrawn-answered' AS kind");
      expect(answeredSql).toContain(`FILTER (WHERE rn <= ${CONTENTS_ROWS_SHOWN})`);
      expect(answeredSql).toContain('answered.total AS answered_points_total');
    });

    it('returns them under their own key, with their own pager', async () => {
      const res = makeRes();
      mockQueue(sql => (sql.includes("'withdrawn-answered' AS kind")
        ? [{ id: 1592, name: 'Bilbao Fine Arts Museum' }]
        : []));

      await answerRoute(getReviewQueue2, { user: ADMIN, query: { answeredWithdrawalsOffset: 25 } } as never, res as never);

      const body = res.json.mock.calls[0][0];
      expect(body.answeredWithdrawals).toEqual([
        expect.objectContaining({ id: 1592, name: 'Bilbao Fine Arts Museum' }),
      ]);
      // Its own offset, and it needs one for the same reason `keptOut` does: the
      // page renders this list in a block of its own, so a shared number would
      // page it whenever a curator paged the work. The three of them are the only
      // lists left with an offset — the questions are paged by one cursor now.
      expect(body.paging.answeredWithdrawals).toEqual({ offset: 25, hasMore: false });
      const [, params] = callMatching("'withdrawn-answered' AS kind");
      expect(params[params.length - 1]).toBe(25);
    });
  });

  /**
   * The parts a curator turned down (#859), the third list that is not a question.
   *
   * ADR-0053 wrote the refusal of an unread point or work as a mark and recorded
   * that nothing listed it: a mis-click could be found only in the curation log
   * and undone nowhere. This is the list that closes it, and it has to behave
   * like its two neighbours or the page cannot page it.
   */
  describe('a point or work the curator turned down', () => {
    it('asks for every marked row, including one the source has stopped offering', async () => {
      await answerRoute(getReviewQueue2, { user: ADMIN, query: {} } as never, makeRes() as never);

      const [sql] = callMatching("'contents-refused' AS kind");
      expect(sql).toContain('el.refused_at IS NOT NULL');
      expect(sql).toContain('et.refused_at IS NOT NULL');
      // The mark alone. A refused part is always `pending`, and the withdrawn
      // card asks for `curation_state <> 'pending'` — so a refused part the
      // source then drops raises no card of its own, and an offered term here
      // would leave it on no screen at all with its answer unanswerable. The row
      // carries `missingSince` and says so instead.
      //
      // Anchored inside each lateral rather than on the statement, for the reason
      // the contents case above gives at length: `offeredLinkSql` is legitimately
      // elsewhere in this text — `objectContextSelectSql`'s `counted_works_total`
      // composes it — and a `.not.toContain` over the whole thing would be a guard
      // that can never fail.
      const points = sql.slice(sql.indexOf(`FROM ${pointsShownSql('e.id', 'el')}`));
      expect(points.slice(0, points.indexOf(') el'))).not.toContain(offeredLocationSql('el'));
      const works = sql.slice(sql.indexOf('FROM experience_treasures et\n        JOIN treasures t'));
      expect(works.slice(0, works.indexOf(') t'))).not.toContain(offeredLinkSql('et'));
      expect(sql).toContain("'missingSince', missing_since");
    });

    it('names who turned it down by the instant the refusal wrote, under the log scope', async () => {
      await answerRoute(getReviewQueue2, { user: ADMIN, query: {} } as never, makeRes() as never);

      const [sql] = callMatching("'contents-refused' AS kind");
      // The mark and the log row are written in one transaction, and now() is one
      // value for a whole transaction, so the instant is the join. Matching the ids
      // the log row carries would name nobody for the batch answer, which writes
      // its refusals without naming any — and that is the answer a run of a
      // thousand arrivals is turned down by.
      expect(sql).toContain('log.created_at = el.refused_at');
      expect(sql).toContain('log.created_at = et.refused_at');
      expect(sql).toContain("log.action = ANY($");
      // Scoped in the select list, never in the WHERE: there it would pick the
      // newest act this reader may see and compose a sentence no single act
      // performed.
      expect(sql).toMatch(/SELECT CASE WHEN [\s\S]*? THEN u\.display_name END/);
      // The note is scoped the same way, and unlike the answered-withdrawals list
      // it has to be: that one reads its note from a column on the row, this one
      // from the act, and an act carries the region it was made in. Unscoped, a
      // curator of one region would be shown what a curator of another wrote.
      expect(sql).toMatch(/SELECT CASE WHEN [\s\S]*? THEN log\.details->>'note' END/);
    });

    it('names the objects holding one before the laterals run', async () => {
      await answerRoute(getReviewQueue2, { user: ADMIN, query: {} } as never, makeRes() as never);

      const [sql] = callMatching("'contents-refused' AS kind");
      // A CROSS JOIN LATERAL has already run by the time a WHERE term is applied,
      // so without this gate the statement aggregates nothing once per object on
      // every read of the page — measured at ~100 ms over 2749 objects against the
      // 19 ms of the one-lateral list beside it, on a catalogue holding no refused
      // part at all. MATERIALIZED is what stops the planner folding it back.
      expect(sql).toContain('refused_part_holders AS MATERIALIZED');
      expect(sql).toContain('FROM refused_part_holders h');
      expect(sql).toContain('JOIN experiences e ON e.id = h.id');
    });

    it('lets the writer decide whether the take-back is offered at all', async () => {
      await answerRoute(getReviewQueue2, { user: ADMIN, query: {} } as never, makeRes() as never);

      const [sql] = callMatching("'contents-refused' AS kind");
      // The writer's own fragment, not a second spelling of it: a card offering a
      // button the writer refuses is a dead end with nothing on it to act on, and
      // two spellings of "may this be asked about again" is how one comes to.
      expect(sql).toContain(contentsTakeableSql('e'));
      expect(sql).toContain('AS takeable');
      // The columns beside it choose the sentence — each cause has its own card.
      expect(sql).toContain('answerable_m.admission AS object_admission');
      expect(sql).toContain('answerable_m.curation_state AS object_curation_state');
    });

    it('caps each kind and says how many there are', async () => {
      await answerRoute(getReviewQueue2, { user: ADMIN, query: {} } as never, makeRes() as never);

      const [sql] = callMatching("'contents-refused' AS kind");
      // Twice, not once: the row carries two lists and each aggregate caps its own,
      // so a single `toContain` would stay green with either cap deleted.
      expect(sql.split(`FILTER (WHERE rn <= ${CONTENTS_ROWS_SHOWN})`)).toHaveLength(3);
      expect(sql).toContain('points.total AS refused_points_total');
      expect(sql).toContain('works.total AS refused_works_total');
    });

    it('returns them under their own key, with their own pager', async () => {
      const res = makeRes();
      mockQueue(sql => (sql.includes("'contents-refused' AS kind")
        ? [{ id: 6188, name: "Musée d'Orsay" }]
        : []));

      await answerRoute(getReviewQueue2, { user: ADMIN, query: { refusedPartsOffset: 25 } } as never, res as never);

      const body = res.json.mock.calls[0][0];
      expect(body.refusedParts).toEqual([
        expect.objectContaining({ id: 6188, name: "Musée d'Orsay" }),
      ]);
      expect(body.paging.refusedParts).toEqual({ offset: 25, hasMore: false });
      const [, params] = callMatching("'contents-refused' AS kind");
      expect(params[params.length - 1]).toBe(25);
    });
  });
});

/**
 * The danger listing travels with every card, in the shape readers get it (#570).
 */
describe('the object fragment carries the danger listing', () => {
  beforeEach(() => {
    mockedQuery.mockReset();
    mockQueue();
  });

  it('selects it through the reader-facing fragment on every kind', async () => {
    await answerRoute(getReviewQueue2, { user: ADMIN, query: {} } as never, makeRes() as never);

    // One fragment, so a card cannot say less about a site's listing than the
    // badge does. Every kind, named: a kind that composed its own select would
    // otherwise pass on the strength of its neighbours.
    for (const marker of [
      "'missing' AS kind", "'refused' AS kind", "'kept-out' AS kind", "'conflict' AS kind",
      "'arrival' AS kind", "'held' AS kind", "'contents' AS kind",
      "'withdrawn' AS kind", "'withdrawn-answered' AS kind",
    ]) {
      const call = mockedQuery.mock.calls.find(([sql]) => String(sql).includes(marker));
      expect(call, `no query for ${marker}`).toBeDefined();
      // The World Heritage membership's open stay, as the badge reads it (#2648).
      expect(String(call![0])).toMatch(/wh\.kind_id = 1[\s\S]*\) AS in_danger, [\s\S]*\) AS danger_since/);
    }
  });

  it('hands the card the year the stay began', async () => {
    const res = makeRes();
    // The columns come back only from a statement that selected them, so a
    // fragment that dropped the stay fails here as well as above — the
    // mapping cannot be proved on columns the query never asked for.
    mockQueue(sql => (sql.includes("'kept-out' AS kind") && sql.includes('AS danger_since')
      ? [{ id: 208, name: 'Bamiyan Valley', in_danger: true, danger_since: 2003 }]
      : []));

    await answerRoute(getReviewQueue2, { user: ADMIN, query: {} } as never, res as never);

    // A card proposing a stay on this site is about a listing that began in
    // 2003, and only the year lets it say so.
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      keptOut: [expect.objectContaining({ name: 'Bamiyan Valley', in_danger: true, danger_since: 2003 })],
    }));
  });
});
