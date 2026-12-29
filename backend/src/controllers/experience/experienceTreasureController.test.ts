/**
 * `GET /:id/treasures` is one of the three by-id reads ADR-0025 relaxes the
 * pending gate for. `maySeeUnreadExperience` (`experienceScope.ts`) resolves
 * the boolean; these tests pin how `getExperienceTreasures` wires it into the
 * three predicates it needs — the experience, the link and the treasure — not
 * `maySeeUnreadExperience`'s own scope logic (covered where it is exercised
 * for `getExperience`, in `experienceQueryController.test.ts`).
 *
 * Before this slice, the query filtered only the container (the refusal's half
 * on `e`). ADR-0025 adds three more predicates here, not one: the experience,
 * `experience_treasures` and `treasures` each carry their own `curation_state`
 * (decision 2 — a published museum may hold newly-written, unread paintings
 * the container gate never reaches), so a curator relaxation that widened
 * only the container would open the page onto an empty list.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../db/index.js', () => ({
  pool: { query: vi.fn() },
}));

import { pool } from '../../db/index.js';
import {
  linkHeldSinceFirstVisitDaySql,
  linkSeenOnVisitSql,
  publishedContentSql,
  readableByIdSql,
  venuesSql,
} from '../../db/readerPredicates.js';
import { answer as answerRoute, routeAt } from '../../api/routeTesting.js';
import { experienceReadRoutes } from '../../routes/experienceRoutes.js';
import { userRoutes } from '../../routes/userRoutes.js';
import { linkKindsSql, membershipOfferedSql, placeOfferedSql } from '../../db/membership.js';
import { TODAY, placeStandsSql } from '../../db/readDays.js';
import { findSpotJsonSql, madeJsonSql } from '../../db/workColumns.js';

/** The user routes these specs answer through (ADR-0071). */
const postViewedTreasure = routeAt(userRoutes, '/me/viewed-treasures/:treasureId', 'post');

const mockedQuery = pool.query as unknown as ReturnType<typeof vi.fn>;

function makeRes() {
  return { json: vi.fn(), status: vi.fn().mockReturnThis() };
}

/**
 * A work row with every column the treasures read selects, as the driver hands
 * it over: `respond()` holds the answer to its schema in this lane, and each
 * test names only the columns it is about.
 */
function workRow(over: Record<string, unknown>): Record<string, unknown> {
  return {
    treasure_type: 'painting', artists: [], attributed_artists: [], artists_curated: false, made: null, curated_fields: [], venue_count: 1,
    venues: null, image_url: null, sitelinks_count: 0, is_iconic: false, image_credit: null, found_at: null, found_at_site: null, from_site: null,
    kind_ids: [], wikipedia_url: null, here_today: true, left_at: null, tickable: true,
    ...over,
  };
}

describe('getExperienceTreasures gate', () => {
  beforeEach(() => mockedQuery.mockReset());

  it('gates the experience, the link and the treasure, not the container alone', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [] });

    await answerRoute(routeAt(experienceReadRoutes, '/:id/treasures'), { params: { id: '1' } } as never, makeRes() as never);

    const sql = String(mockedQuery.mock.calls[0][0]);
    // The container's question is its memberships' (#822), asked through the
    // by-id gate: a curator in scope served the container unread or refused
    // (ADR-0222), a reader only where a membership offers it (#1275).
    expect(sql).toContain(readableByIdSql('$2::boolean'));
    expect(sql).toMatch(/et\.curation_state <> 'pending'/);
    expect(sql).toMatch(/t\.curation_state <> 'pending'/);
  });

  it('carries each work\'s claims and every museum it hangs in', async () => {
    // The correction is offered from this list (#731), and a row has to say
    // when one stands — otherwise a title a curator fixed reads as the source's.
    // The count is what the dialog says before Save: a work is one row shared by
    // every venue showing it (ADR-0025 decision 2), and *The Great Wave off
    // Kanagawa* is eleven of them.
    const work = {
      id: 7705, external_id: 'Q252485', name: 'The Great Wave off Kanagawa',
      artists: ['Katsushika Hokusai'], artists_curated: false, made: { year: 1830, month: null, day: null, span: null, circa: false },
      curated_fields: ['name'], venue_count: 11,
    };
    mockedQuery.mockResolvedValueOnce({ rows: [workRow(work)] });
    const res = makeRes();

    await answerRoute(routeAt(experienceReadRoutes, '/:id/treasures'), { params: { id: '6187' } } as never, res as never);

    const sql = String(mockedQuery.mock.calls[0][0]);
    expect(sql).toContain('ELSE t.curated_fields END AS curated_fields');
    // Only the walls the source still places the work on: a museum the run says
    // no longer shows it is not a museum the correction reaches anyone through.
    expect(sql).toMatch(/venues\.treasure_id = t\.id AND venues\.missing_since IS NULL/);
    expect(res.json.mock.calls[0][0].treasures[0]).toMatchObject({
      curated_fields: ['name'], venue_count: 11,
    });
  });

  it('answers the works that left on a stated day apart from the works there today (#2622)', async () => {
    // The Gardner: two works hang there, and the Concert left in the theft of
    // 18 March 1990; a work whose link ended on no stated day is on neither list.
    const theft = { year: 1990, month: 3, day: 18, span: null, circa: false };
    mockedQuery.mockResolvedValueOnce({ rows: [
      workRow({ id: 1, external_id: 'Q1', name: 'El Jaleo' }),
      workRow({ id: 2, external_id: 'Q1169395', name: 'The Concert', here_today: false, left_at: { ending: 'lost', until: theft, tickable: true } }),
      workRow({ id: 3, external_id: 'Q3', name: 'Undated', here_today: false, left_at: { ending: null, until: null, tickable: true } }),
    ] });
    const res = makeRes();

    await answerRoute(routeAt(experienceReadRoutes, '/:id/treasures'), { params: { id: '49135' } } as never, res as never);

    const sql = String(mockedQuery.mock.calls[0][0]);
    expect(sql).toContain('et.missing_since IS NULL');
    expect(sql).not.toContain('AND et.here_today');
    const body = res.json.mock.calls[0][0];
    expect(body.treasures.map((work: { name: string }) => work.name)).toEqual(['El Jaleo']);
    expect(body.total).toBe(1);
    expect(body.noLonger).toEqual([expect.objectContaining({ name: 'The Concert', left: { ending: 'lost', until: theft, tickable: true } })]);
  });

  it('answers whether the caller may mark each work seen: a work waiting for a curator may not (#2856)', async () => {
    // The Louvre as a curator reads it: the Mona Lisa waits for a curator, so
    // the tick's own gate would refuse it, and the list offers none.
    mockedQuery.mockResolvedValueOnce({ rows: [
      workRow({ id: 436, external_id: 'Q12418', name: 'Mona Lisa', tickable: false }),
      workRow({ id: 437, external_id: 'Q151952', name: 'Venus de Milo' }),
    ] });
    const res = makeRes();

    await answerRoute(routeAt(experienceReadRoutes, '/:id/treasures'), { params: { id: '6184' } } as never, res as never);

    const sql = String(mockedQuery.mock.calls[0][0]);
    expect(sql).toContain(`${publishedContentSql('t')} AND ${linkHeldSinceFirstVisitDaySql('et')} AS tickable`);
    expect(res.json.mock.calls[0][0].treasures.map((work: { name: string; tickable: boolean }) => [work.name, work.tickable]))
      .toEqual([['Mona Lisa', false], ['Venus de Milo', true]]);
  });

  it('marks each work with the kinds that hold it here, once per work (#1263)', async () => {
    // The Capitoline Museums once merged: the Capitoline Wolf is held by Art
    // Museums and by Archaeology, and is still one row.
    const wolf = { id: 9001, external_id: 'Q622713', name: 'Capitoline Wolf', kind_ids: [2, 5] };
    mockedQuery.mockResolvedValueOnce({ rows: [workRow(wolf)] });
    const res = makeRes();

    await answerRoute(routeAt(experienceReadRoutes, '/:id/treasures'), { params: { id: '6214' } } as never, res as never);

    expect(String(mockedQuery.mock.calls[0][0])).toContain(`${linkKindsSql('et')} AS kind_ids`);
    const body = res.json.mock.calls[0][0];
    expect(body.treasures).toHaveLength(1);
    expect(body.treasures[0].kind_ids).toEqual([2, 5]);
  });

  it('names the museums a work hangs in only to a caller who may correct it', async () => {
    // The list names venues whatever their state — a refused museum, an arrival
    // nobody has passed — which the correction dialog needs and a reader must
    // not be served. So it rides on the boolean that widens this read's gate,
    // and a reader's row carries the count alone.
    const venues = [
      { id: 6214, name: 'Capitoline Museums', kind: 'Art Museums', externalId: 'Q333906', onShow: true },
      { id: 14546, name: 'Capitoline Museums', kind: 'Archaeology', externalId: 'Q333906', onShow: false },
    ];
    mockedQuery.mockResolvedValueOnce({
      rows: [workRow({ id: 3447, external_id: 'Q1187500', name: 'Boy with Thorn', venue_count: 2, venues })],
    });
    const res = makeRes();

    await answerRoute(routeAt(experienceReadRoutes, '/:id/treasures'), { params: { id: '6214' } } as never, res as never);

    const sql = String(mockedQuery.mock.calls[0][0]);
    expect(sql).toContain(`CASE WHEN $2::boolean THEN ${venuesSql('t')} END AS venues`);
    expect(res.json.mock.calls[0][0].treasures[0].venues).toEqual(venues);
  });

  it('carries where a find was dug up, which is half of what a find is', async () => {
    // An archaeology museum's holdings are finds, and a find's place of
    // discovery is the fact a traveller reads it by: the Rosetta Stone is a
    // British Museum object and a Fort Julien one — the fort at Rashid where it
    // was dug up, which is what the run stores (ADR-0058). Asserted against the
    // statement as well as the row, because the alias is untyped on the way
    // out — dropping it from the SELECT would quietly take the line off every
    // work row instead of failing anywhere.
    const find = {
      id: 8801, external_id: 'Q48584', name: 'Rosetta Stone',
      artists: [], artists_curated: false, made: null,
      found_at: { qid: 'Q3077898', label: 'Fort Julien' },
    };
    mockedQuery.mockResolvedValueOnce({ rows: [workRow(find)] });
    const res = makeRes();

    await answerRoute(routeAt(experienceReadRoutes, '/:id/treasures'), { params: { id: '6187' } } as never, res as never);

    const sql = String(mockedQuery.mock.calls[0][0]);
    expect(sql).toContain(`${findSpotJsonSql('t')} AS found_at`);
    expect(sql).toContain(`${madeJsonSql('t')} AS made`);
    expect(res.json.mock.calls[0][0].treasures[0]).toMatchObject({
      found_at: { qid: 'Q3077898', label: 'Fort Julien' },
    });
  });

  it('names the site row a find spot points at, as a reader may open it', async () => {
    // "found at Mycenae" is a way to Mycenae where the catalogue holds the site
    // (#894): the row by the same Wikidata id, of the type only a site has,
    // offered to a reader and still standing — with the regions that name it
    // to a reader, the list every link from one card to another is built from
    // (ADR-0042). Null keeps the words: a find dug up in a city, a region, or
    // a place no site door has written still says where.
    const find = {
      id: 3452, external_id: 'Q1126741', name: 'Mask of Agamemnon',
      artists: [], artists_curated: false, made: { year: -1600, month: null, day: null, span: null, circa: false },
      found_at: { qid: 'Q131594', label: 'Mycenae' },
      found_at_site: { id: 14730, name: 'Mycenae', kind_id: 5,
        regions: [{ id: 6922, name: 'Peloponnese', world_view_id: 5, world_view_name: 'Administrative' }] },
    };
    mockedQuery.mockResolvedValueOnce({ rows: [workRow(find)] });
    const res = makeRes();

    await answerRoute(routeAt(experienceReadRoutes, '/:id/treasures'), { params: { id: '14551' } } as never, res as never);

    const sql = String(mockedQuery.mock.calls[0][0]);
    // The Archaeology membership's type and id (ADR-0084).
    expect(sql).toMatch(/site_member\.experience_id = site\.id\s+AND site_member\.type = 'site'\s+AND site_member\.external_id = t\.found_at_item/);
    expect(sql).toContain(`AND ${membershipOfferedSql('site_member')})`);
    expect(sql).toContain(placeOfferedSql('site'));
    expect(sql).toContain(placeStandsSql('site', TODAY));
    expect(sql).toMatch(/WHERE er\.experience_id = site\.id/);
    expect(sql).toMatch(/ORDER BY r\.geom_area_km2 ASC NULLS LAST, r\.id/);
    // The alias too, since the row below is the mock's: a projection renamed
    // or dropped would leave every predicate in place and the field off the wire.
    expect(sql).toMatch(/LIMIT 1\) AS found_at_site/);
    expect(res.json.mock.calls[0][0].treasures[0].found_at_site).toEqual(find.found_at_site);
  });

  it('hides a link the source stopped placing here, for a curator as for anyone', async () => {
    // The gate widens for a curator on all three curation predicates; the mark
    // does not. A withdrawn link is not an unread one waiting on a verdict, it
    // is a work the source now places elsewhere or nowhere (ADR-0044), and a
    // curator's list showing it would put back on screen what the run took off.
    mockedQuery.mockResolvedValueOnce({ rows: [] });

    await answerRoute(routeAt(experienceReadRoutes, '/:id/treasures'), { params: { id: '1' } } as never, makeRes() as never);

    const sql = String(mockedQuery.mock.calls[0][0]);
    expect(sql).toContain('et.missing_since IS NULL');
    expect(sql).not.toMatch(/\$2::boolean OR et\.missing_since IS NULL/);
  });

  it('binds the gate closed for an anonymous caller, without asking the database about scope', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [] });

    await answerRoute(routeAt(experienceReadRoutes, '/:id/treasures'), { params: { id: '1' } } as never, makeRes() as never);

    // Exactly the one query this read makes — no scope check for a caller who
    // never asked to see anything unread.
    expect(mockedQuery).toHaveBeenCalledTimes(1);
    const [, params] = mockedQuery.mock.calls[0] as [string, unknown[]];
    expect(params).toEqual([1, false]);
  });

  it('opens the gate for an admin, on all three predicates, without a scope query', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [] });

    await answerRoute(routeAt(experienceReadRoutes, '/:id/treasures'),
      { params: { id: '1' }, user: { id: 1, role: 'admin' } } as never,
      makeRes() as never,
    );

    expect(mockedQuery).toHaveBeenCalledTimes(1);
    const [sql, params] = mockedQuery.mock.calls[0] as [string, unknown[]];
    expect(params).toEqual([1, true]);
    // All three widen on the one boolean, so an admin who is let past one
    // predicate is let past all three: the container's gate by its own arm
    // (`readableByIdSql`), the link's and the treasure's by an OR each.
    expect(sql).toContain(readableByIdSql('$2::boolean'));
    expect(sql.match(/\$2::boolean OR/g)).toHaveLength(2);
  });

  it('opens the gate for a curator whose scope reaches the experience', async () => {
    mockedQuery
      .mockResolvedValueOnce({ rows: [{ source_id: 1 }] }) // source lookup
      .mockResolvedValueOnce({ rows: [{ unrestricted: true, scoped_region_id: null }] }) // scope check
      .mockResolvedValueOnce({ rows: [] }); // the treasures query itself

    await answerRoute(routeAt(experienceReadRoutes, '/:id/treasures'),
      { params: { id: '1' }, user: { id: 9, role: 'curator' } } as never,
      makeRes() as never,
    );

    const [, params] = mockedQuery.mock.calls[2] as [string, unknown[]];
    expect(params).toEqual([1, true]);
  });

  it('keeps the gate closed for a curator whose scope does not reach the experience', async () => {
    mockedQuery
      .mockResolvedValueOnce({ rows: [{ source_id: 1 }] })
      .mockResolvedValueOnce({ rows: [{ unrestricted: false, scoped_region_id: null }] })
      .mockResolvedValueOnce({ rows: [] });

    await answerRoute(routeAt(experienceReadRoutes, '/:id/treasures'),
      { params: { id: '1' }, user: { id: 9, role: 'curator' } } as never,
      makeRes() as never,
    );

    const [, params] = mockedQuery.mock.calls[2] as [string, unknown[]];
    expect(params).toEqual([1, false]);
  });
});

/**
 * #520 argued no gate was needed here because "a pending location cannot
 * have been visited" — true only if nothing could write that visit. Viewing
 * one treasure auto-marks every location of its venue, unconditionally
 * before this fix, so a curator's own act of viewing one unread painting
 * would have manufactured visits to the venue's other unread points too.
 */
describe('a viewed claim can only be added for a link that was showable', () => {
  beforeEach(() => mockedQuery.mockReset());

  it('asks exactly what showable means of the link', async () => {
    // The lookup that resolves the work comes first and stops the handler, so
    // the link check is reached only once the work itself is showable.
    // The work's own lookup, then the link check, then the write.
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 9, name: 'Mona Lisa' }] });
    mockedQuery.mockResolvedValueOnce({ rows: [] });
    mockedQuery.mockResolvedValueOnce({ rows: [{ work_ticked: true, venue_ticked: false }] });

    await answerRoute(postViewedTreasure,
      { params: { treasureId: '9' }, body: { experienceId: 42 }, user: { id: 5 } } as never,
      makeRes() as never);

    const linkSql = String((mockedQuery.mock.calls.find(
      (call) => String(call[0]).includes('experience_treasures et')) as [string, unknown[]])[0]);
    expect(linkSql).toContain(linkSeenOnVisitSql());
  });
});

describe('markTreasureViewed auto-mark — #520', () => {
  beforeEach(() => mockedQuery.mockReset());

  it('gates the treasure lookup on its own curation_state', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [] });
    const res = makeRes();

    await answerRoute(postViewedTreasure,
      { params: { treasureId: '3' }, body: {}, user: { id: 5 } } as never,
      res as never,
    );

    const [sql] = mockedQuery.mock.calls[0] as [string, unknown[]];
    expect(sql).toMatch(/t\.curation_state <> 'pending'/);
  });

  it('404s a pending treasure and writes nothing, before it could echo the name', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [] });
    const res = makeRes();

    await answerRoute(postViewedTreasure,
      { params: { treasureId: '3' }, body: {}, user: { id: 5 } } as never,
      res as never,
    );

    expect(res.status).toHaveBeenCalledWith(404);
    // One query: the lookup has to fail before the INSERT that would write
    // the work's visit, or a write-then-check order would create the
    // manufactured record this gate exists to prevent.
    expect(mockedQuery).toHaveBeenCalledTimes(1);
  });

  it('gates the link check on the container and the link, not the treasure again', async () => {
    mockedQuery
      .mockResolvedValueOnce({ rows: [{ id: 3, name: 'Auto Painting' }] }) // treasure lookup
      .mockResolvedValueOnce({ rows: [] }) // the link check, gated out below
      .mockResolvedValueOnce({ rows: [{ work_ticked: true, venue_ticked: false }] }); // the work's visit

    await answerRoute(postViewedTreasure,
      { params: { treasureId: '3' }, body: { experienceId: 2 }, user: { id: 5 } } as never,
      makeRes() as never,
    );

    const [linkSql] = mockedQuery.mock.calls[1] as [string, unknown[]];
    expect(linkSql).toContain(placeOfferedSql('e'));
    expect(linkSql).toMatch(/et\.curation_state <> 'pending'/);
    // The treasure was already checked at the lookup above; re-checking it
    // here would just repeat that predicate under an alias this statement
    // does not otherwise have a reason to bind. Anchored with a leading
    // boundary so "et.curation_state" — genuinely present, and correct —
    // cannot satisfy a check meant to rule out a bare "t." alias.
    expect(linkSql).not.toMatch(/\bt\.curation_state/);
  });

  it('skips the auto-mark when the link check is gated out, without erroring', async () => {
    mockedQuery
      .mockResolvedValueOnce({ rows: [{ id: 3, name: 'Auto Painting' }] })
      .mockResolvedValueOnce({ rows: [] }) // the link check empty — pending container or link
      .mockResolvedValueOnce({ rows: [{ work_ticked: true, venue_ticked: false }] });
    const res = makeRes();

    await answerRoute(postViewedTreasure,
      { params: { treasureId: '3' }, body: { experienceId: 2 }, user: { id: 5 } } as never,
      res as never,
    );

    // The primary action — marking the treasure viewed — still succeeds; the
    // venue auto-mark is a best-effort secondary step that quietly does
    // nothing when its own gate says no, the same as it already did for an
    // experienceId that named no real link at all.
    expect(res.status).not.toHaveBeenCalled();
    expect(mockedQuery).toHaveBeenCalledTimes(3);
    expect(mockedQuery.mock.calls[2][1]).toEqual([5, 3, null]);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ experienceId: null, experienceName: null, ticked: [] }));
  });

  it('writes the work\'s visit and the venue\'s and nothing else: the Mona Lisa at the Louvre (#2120, #2653)', async () => {
    const work = { visitOf: { of: 'work', id: 3 }, venueId: 2, name: 'Mona Lisa', longitude: 2.3376, latitude: 48.8606, stood: null };
    const venue = { visitOf: { of: 'place', id: 2 }, venueId: null, name: 'Louvre', longitude: 2.3376, latitude: 48.8606, stood: null };
    mockedQuery
      .mockResolvedValueOnce({ rows: [{ id: 3, name: 'Mona Lisa' }] }) // treasure lookup
      .mockResolvedValueOnce({ rows: [{ name: 'Louvre', work, place: venue }] }) // the link: the Louvre shows it
      .mockResolvedValueOnce({ rows: [{ work_ticked: true, venue_ticked: true }] }); // both visits
    const res = makeRes();

    await answerRoute(postViewedTreasure,
      { params: { treasureId: '3' }, body: { experienceId: 2 }, user: { id: 5 } } as never,
      res as never,
    );

    const visits = mockedQuery.mock.calls.filter(c => /INSERT INTO user_visits/.test(String(c[0])));
    expect(visits).toHaveLength(1);
    expect(visits[0][1]).toEqual([5, 3, 2]);
    // One statement: the work's row, and the venue's, read under a share lock
    // as every visit write reads its place; no point, no part, no whole.
    expect(String(visits[0][0])).toMatch(/INSERT INTO user_visits \(user_id, treasure_id/);
    expect(String(visits[0][0])).toMatch(/INSERT INTO user_visits \(user_id, experience_id[\s\S]*e\.merged_into_id IS NULL[\s\S]*FOR SHARE OF e/);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      experienceId: 2, experienceName: 'Louvre', ticked: [work, venue],
    }));
  });
});
