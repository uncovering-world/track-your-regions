/**
 * Tests for what a source is holding.
 *
 * The number these produce is the one a curator reads in the sync panel before
 * opening the queue, so the thing worth pinning is that the two cannot disagree:
 * each predicate here has to say what the matching query in
 * `reviewQueueController.ts` says, and the one case where a wrong reading is
 * plausible — a proposal pointer whose changeset holds only a *curator's* claim —
 * has to count zero, because it raises no `held` card either (#519).
 *
 * Asserted on the SQL, like the queue's own tests: the behaviour behind it was
 * checked against a live database with all four states built by hand, including
 * that case beside a genuinely held one, and a mocked query cannot tell a correct
 * predicate from a wrong one.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { tidyLabelSql } from '../../services/sync/labelFold.js';

vi.mock('../../db/index.js', () => ({
  pool: { query: vi.fn() },
}));

import { pool } from '../../db/index.js';
import {
  waitingCountsBySource, arrivalWaitingSql, heldWaitingSql, contentsWaitingSql, partRecordsReachedSql,
} from './waitingCounts.js';

const mockedQuery = pool.query as unknown as ReturnType<typeof vi.fn>;

describe('the waiting predicates', () => {
  it('counts an arrival only while the source still offers it and the kind accepts it', () => {
    const sql = arrivalWaitingSql();
    // The arrival is the membership's (#822): its gate state and its admission
    // are read off the membership alias, the source's observation off the row.
    expect(sql).toContain("m.curation_state = 'pending'");
    // Both, not either: a withdrawn unread row is `missing`'s question, and a
    // refused one is answered rather than waiting. The queue's `arrivals` query
    // carries the same pair, and a count that dropped one would send a curator
    // looking for a card that is not there.
    expect(sql).toContain('e.missing_since IS NULL');
    expect(sql).toContain("m.admission <> 'refused'");
  });

  it('takes both aliases, so a query can name its own', () => {
    expect(arrivalWaitingSql('x', 'y')).toContain("y.curation_state = 'pending' AND x.missing_since IS NULL AND y.admission <> 'refused'");
    expect(heldWaitingSql('x', 'y')).toContain('y.pending_change_sync_log_id IS NOT NULL');
    expect(heldWaitingSql('x', 'y')).toContain('ch.experience_id = x.id');
    expect(contentsWaitingSql('x', 'y')).toContain("y.curation_state <> 'pending'");
  });

  it('counts a held proposal by the field saying so, not by the absence of a claim', () => {
    const sql = heldWaitingSql();
    expect(sql).toContain('m.pending_change_sync_log_id IS NOT NULL');
    // The object's own fields by their row's flag, a part's by its entry's.
    expect(sql).toContain('cf.held AND NOT');
    expect(sql).toMatch(/\(f->>'held'\)::boolean/);
    // #519: a field refused because a curator claimed it is a different card with
    // a different answer, so `curatedConflict` must not reach this count. The
    // predicate names `held` positively, which is what keeps it out.
    expect(sql).not.toContain('curatedConflict');
    expect(sql).not.toContain('curated_conflict');
    expect(sql).toContain('ch.sync_log_id = m.pending_change_sync_log_id');
  });

  it('counts a proposal held on a field of a part, which the same card carries', () => {
    // ADR-0037: a museum every field of which came through, with one work's
    // attribution held, is holding a proposal — and the queue's held card shows
    // it, so a count that read `changed_fields` alone would tell the panel
    // nothing is waiting for a source whose queue has a card in it.
    const sql = heldWaitingSql();
    expect(sql).toMatch(/ch\.contents/);
    expect(sql).toMatch(/'changed'/);
    // Both kinds of contents, by name: a part is a place or a work.
    expect(sql).toMatch(/'locations'/);
    expect(sql).toMatch(/'treasures'/);
  });

  it('stops counting a held row once a curator has answered it, by value', () => {
    // #722: publishing one field of six clears that row and leaves the rest, and
    // refusing one clears it without writing anything. Either way the panel's
    // number has to fall, or a curator is sent to a queue whose card no longer
    // has that row on it — and where it was the only row, to a queue with no card.
    const sql = heldWaitingSql();
    expect(sql).toContain('experience_held_decisions');
    // By value, not by field: a source that comes back with something different
    // is asking a new question and must be counted again. COALESCE because a
    // proposal can carry no value at all — a dropped metadata key — and the
    // answer stores a jsonb null for it, which SQL NULL would never equal.
    expect(sql).toMatch(/d\.value = COALESCE\([^)]*->'new', 'null'::jsonb\)/);
    expect(sql).toContain("d.value = COALESCE(cf.new, 'null'::jsonb)");
    // Both levels, keyed differently: the object's own field carries no record
    // and no work, and a part's is found by the record, the work or the point its entry names.
    expect(sql).toContain('d.record_id IS NULL AND d.treasure_id IS NULL');
    expect(sql).toContain('d.record_id = ');
    expect(sql).toContain('d.treasure_id = ');
    // By the store rule (#835): the record is found by the tidied name, so an
    // answer still stands against the tidied record a later run files.
    expect(sql.replace(/\s+/g, ' ')).toContain(tidyLabelSql("(c->'item'->>'name')"));
  });

  it('asks both content axes, and only about parts whose line the list still gives', () => {
    const sql = contentsWaitingSql();
    // A visible membership: an unread one is itself an arrival, counted once above.
    expect(sql).toContain("m.curation_state <> 'pending'");
    // The parts by their records in the whole, unread and still listed.
    expect(sql).toContain(partRecordsReachedSql('e.id', 'm.id', 'unread'));
    expect(sql).toContain('pr.missing_since IS NULL');
    // Two tables, because a link's state and its work's state are independent —
    // a work reviewed in one venue and unread in another has to count.
    expect(sql).toContain("et.curation_state = 'pending'");
    expect(sql).toContain("t.curation_state = 'pending'");
    // And only links the source still places here: a withdrawn link can never
    // be published (the publish statement carries the same term), so counting
    // it would promise the curator work the card cannot offer.
    expect(sql).toContain('et.missing_since IS NULL');
  });
});

describe('waitingCountsBySource', () => {
  beforeEach(() => mockedQuery.mockReset());

  it('asks once for every source, with the three kinds as filters on one pass', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [] });

    await waitingCountsBySource();

    expect(mockedQuery).toHaveBeenCalledTimes(1);
    const [sql] = mockedQuery.mock.calls[0] as [string];
    // Per source of the membership, not per row: what a source holds is the
    // memberships its runs brought (#822).
    expect(sql).toContain('FROM source_records m');
    expect(sql).toContain('GROUP BY m.source_id');
    for (const kind of [arrivalWaitingSql(), heldWaitingSql(), contentsWaitingSql()]) {
      expect(sql).toContain(kind);
    }
    // `::int` on each: COUNT is bigint, which pg hands over as a string, and
    // `'0' === 0` is false — a panel comparing against 0 to decide whether to
    // show "nothing waiting" would show a count of zero as work to do.
    expect(sql.match(/::int/g)).toHaveLength(3);
  });

  it('answers by source id, so a source with nothing waiting is absent rather than wrong', async () => {
    mockedQuery.mockResolvedValueOnce({
      rows: [{ source_id: 2, arrivals: 18, held: 1, contents: 3 }],
    });

    const counts = await waitingCountsBySource();

    expect(counts.get(2)).toEqual({ arrivals: 18, held: 1, contents: 3 });
    // Nothing invents a zero row here: a source `GROUP BY` never saw is missing
    // from the map, and the caller decides what absence means. `getSources`
    // reads it as three zeros, which is right for the panel and would be wrong
    // for a caller asking "did this source get counted at all".
    expect(counts.get(1)).toBeUndefined();
  });
});
