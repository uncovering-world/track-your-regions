/**
 * Tests for the admission axis (ADR-0024).
 *
 * Two things are being defended. The guards, because a sweep that fires on a
 * broken run empties a catalogue rather than correcting one. And the SQL shape,
 * because every write here carries two exclusions a future edit could drop
 * without any test noticing — the curator's pin, whose naive form is silently
 * wrong, and `is_manual`, without which a run refuses the curator's own rows.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../db/index.js', () => {
  const query = vi.fn();
  // One client for the transaction a live refusal writes in, on the same mock.
  return { pool: { query }, inTransaction: vi.fn((work: (client: unknown) => unknown) => work({ query })) };
});

import { ADMITTED_CODES, why } from '@tyr/shared/admission';
import { pool } from '../../db/index.js';
import { placeLockOrderSql } from '../../db/locks.js';
import {
  admissionPinnedSql,
  admissionSweepSkipReason,
  admittedExternalIds,
  storedTypes,
  countAdmitted,
  markNotAdmitted,
  markRefused,
  restoreAdmission,
  ADMISSION_SWEEP_MIN_SHARE,
  type AdmissionSweepInput,
} from './admission.js';

const mockedQuery = pool.query as unknown as ReturnType<typeof vi.fn>;

function input(overrides: Partial<AdmissionSweepInput> = {}): AdmissionSweepInput {
  return {
    errors: 0,
    cancelled: false,
    admittedCount: 82,
    previousAdmittedCount: 110,
    ...overrides,
  };
}

/** The statement the last call sent, whitespace collapsed so indentation cannot break a match. */
function lastSql(): string {
  const [sql] = mockedQuery.mock.calls[mockedQuery.mock.calls.length - 1];
  return String(sql).replace(/\s+/g, ' ');
}

function lastParams(): unknown[] {
  const [, params] = mockedQuery.mock.calls[mockedQuery.mock.calls.length - 1];
  return params as unknown[];
}

beforeEach(() => {
  mockedQuery.mockReset();
  mockedQuery.mockResolvedValue({ rows: [] });
});

describe('admissionSweepSkipReason', () => {
  it('allows the sweep on a clean run that admitted most of the previous set', () => {
    expect(admissionSweepSkipReason(input())).toBeNull();
  });

  it('refuses on a cancelled run', () => {
    expect(admissionSweepSkipReason(input({ cancelled: true }))).toContain('cancelled');
  });

  it('refuses when the run had errors', () => {
    const reason = admissionSweepSkipReason(input({ errors: 3 }));

    expect(reason).toContain('3 error');
  });

  it('refuses when the run admitted nothing at all', () => {
    const reason = admissionSweepSkipReason(input({ admittedCount: 0 }));

    expect(reason).toContain('broken run');
  });

  it('refuses when the admitted set collapsed below the floor', () => {
    // 40 of 110 is 36 %, under the 50 % floor.
    const reason = admissionSweepSkipReason(input({ admittedCount: 40 }));

    expect(reason).toContain('floor');
  });

  it('allows the art test\'s real 110 -> 82, which is a rule working', () => {
    expect(admissionSweepSkipReason(input({ admittedCount: 82, previousAdmittedCount: 110 })))
      .toBeNull();
  });

  it('allows a first run, where there is no previous set to compare against', () => {
    expect(admissionSweepSkipReason(input({ previousAdmittedCount: 0 }))).toBeNull();
  });

  it('treats the floor as inclusive, so exactly half is allowed', () => {
    const exactly = admissionSweepSkipReason(
      input({ admittedCount: 55, previousAdmittedCount: 110 }),
    );
    const justUnder = admissionSweepSkipReason(
      input({ admittedCount: 54, previousAdmittedCount: 110 }),
    );

    expect(ADMISSION_SWEEP_MIN_SHARE).toBe(0.5);
    expect(exactly).toBeNull();
    expect(justUnder).not.toBeNull();
  });
});

describe('markRefused', () => {
  it('does not touch the database when nothing was refused', async () => {
    await markRefused(2, [], false, 900);

    expect(mockedQuery).not.toHaveBeenCalled();
  });

  it('writes the rule\'s code and figures against each external id', async () => {
    await markRefused(2, [
      { externalId: 'Q6373', why: why('painting-share', { paintings: 0, sculptures: 5 }) },
      { externalId: 'Q313746', why: why('not-a-museum-class') },
    ], false, 900);

    expect(lastSql()).toContain("SET admission = 'refused', admission_code = v.code, admission_evidence = v.evidence");
    expect(lastParams()).toEqual([
      2,
      ['Q6373', 'Q313746'],
      ['painting-share', 'not-a-museum-class'],
      ['{"paintings":0,"sculptures":5}', '{}'],
    ]);
  });

  it('skips a row whose admission a curator pinned', async () => {
    await markRefused(2, [{ externalId: 'Q6373', why: why('no-class') }], false, 900);

    // The membership's pin, through the one spelling of it (db/membership.ts):
    // the writers and the checks that read it cannot drift apart.
    expect(lastSql()).toContain(`NOT ${admissionPinnedSql('m')}`);
  });

  it('never refuses a curator-created row', async () => {
    await markRefused(2, [{ externalId: 'Q6373', why: why('no-class') }], false, 900);

    expect(lastSql()).toContain('e.is_manual = FALSE');
  });

  it('logs the run\'s own act on a membership it had admitted, and none on one it refused already (#2650)', async () => {
    // A refusal of a place the run had let in is a new question (ADR-0067): the act
    // `admission_changed` is newer than any answer, so the curator is asked again.
    mockedQuery.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({
      rows: [
        { id: 15393, external_id: 'Q1046328', name: 'Aqua Claudia', membership_id: 501, kind_id: 5, changed: true },
        { id: 13191, external_id: 'Q215918', name: 'Dome of the Rock', membership_id: 502, kind_id: 5, changed: false },
      ],
    });
    const rows = await markRefused(5, [
      { externalId: 'Q1046328', why: why('below-world-bars', { editions: 24 }) }, { externalId: 'Q215918', why: why('in-use-today') },
    ], false, 1055);

    expect(rows.map((row) => row.name)).toEqual(['Aqua Claudia', 'Dome of the Rock']);
    // Whether the run had admitted it is read under the row's lock, not off the statement's snapshot.
    const refusing = String(mockedQuery.mock.calls[1][0]);
    expect(refusing).toContain('FOR UPDATE OF m');
    expect(refusing).toContain('old.was_admitted AS changed');
    expect(lastSql()).toContain('INSERT INTO experience_curation_log');
    const [, params] = mockedQuery.mock.calls[mockedQuery.mock.calls.length - 1] as [string, unknown[][]];
    expect(params[0]).toEqual([15393]);
    expect(params[5]).toEqual(['catalogue']);
    expect(params[2]).toEqual(['admission_changed']);
    expect(params[6]).toEqual([501]);
    expect(params[10]).toEqual([1055]);
  });

  it("locks the places and their parts first, a whole before its parts, as a curator's write does", async () => {
    await markRefused(2, [{ externalId: 'Q6373', why: why('no-class') }], false, 900);
    await markNotAdmitted(2, ['Q19675'], why('not-in-run'), false, 900);
    await restoreAdmission(2, ['Q19675'], false);

    const statements = mockedQuery.mock.calls.map(call => String(call[0]));
    const locks = statements.flatMap((sql, i) => (sql.includes(`ORDER BY ${placeLockOrderSql('id')} FOR NO KEY UPDATE`) ? [i] : []));
    expect(locks).toHaveLength(3);
    for (const lock of locks) expect(statements[lock + 1]).toContain('UPDATE source_records m');
  });

  it('writes nothing in a dry run, but reports what it would have written', async () => {
    mockedQuery.mockResolvedValue({ rows: [{ id: 7, external_id: 'Q6373', name: 'British Museum' }] });

    const rows = await markRefused(2, [{ externalId: 'Q6373', why: why('no-class') }], true, 900);

    expect(lastSql()).toContain('SELECT');
    expect(lastSql()).not.toContain('UPDATE');
    expect(rows).toEqual([{ id: 7, externalId: 'Q6373', name: 'British Museum' }]);
  });
});

describe('restoreAdmission', () => {
  it('does nothing when the run admitted nothing', async () => {
    await restoreAdmission(2, [], false);

    expect(mockedQuery).not.toHaveBeenCalled();
  });

  it('drops a refusal\'s code with the refusal, and keeps why the run let it in', async () => {
    await restoreAdmission(2, ['Q19675'], false);

    expect(lastSql()).toContain("SET admission = 'admitted'");
    expect(lastSql()).toContain('admission_code = CASE WHEN m.admission_code = ANY($3::text[]) THEN m.admission_code END');
    expect(lastParams()).toEqual([2, ['Q19675'], [...ADMITTED_CODES]]);
  });

  it('only reaches rows that are actually refused', async () => {
    await restoreAdmission(2, ['Q19675'], false);

    expect(lastSql()).toContain("m.admission = 'refused'");
    expect(lastSql()).toContain('m.external_id = ANY($2::text[])');
  });

  it('respects the curator pin, so an override is not undone by a run', async () => {
    await restoreAdmission(2, ['Q19675'], false);

    expect(lastSql()).toContain(`NOT ${admissionPinnedSql('m')}`);
  });
});

describe('countAdmitted over the tiers a run read (#2178)', () => {
  it('leaves a spared tier out of the sweep floor\'s denominator', async () => {
    mockedQuery.mockResolvedValue({ rows: [{ count: 3 }] });
    await countAdmitted(4, 'surroundings');
    expect(lastSql()).toContain("m.tier IS DISTINCT FROM 'surroundings'");
    await countAdmitted(4);
    expect(lastSql()).not.toContain("<> 'surroundings'");
  });
});

describe('markNotAdmitted', () => {
  it('refuses to run against an empty admitted set', async () => {
    // `external_id <> ALL('{}')` is true of every row, so this would refuse the
    // whole source. The guard says so too; this is the second lock.
    await markNotAdmitted(2, [], why('not-in-run'), false, 900);

    expect(mockedQuery).not.toHaveBeenCalled();
  });

  it('refuses what the source still admits, and writes its code on a refused row the run did not name (#2650)', async () => {
    await markNotAdmitted(2, ['Q19675'], why('not-in-run'), false, 900, undefined, ['Q9870105']);

    expect(lastSql()).toContain("m.admission = 'admitted'");
    expect(lastSql()).toContain('m.external_id <> ALL($2::text[])');
    // A row refused by name earlier in the same run keeps its rule's reason, and
    // one already holding this code and figures is not written again.
    expect(lastSql()).toContain("m.admission = 'refused' AND m.external_id <> ALL($5::text[])");
    expect(lastSql()).toContain('(m.admission_code, m.admission_evidence) IS DISTINCT FROM (COALESCE($6::jsonb -> m.external_id::text ->> \'code\', $3::text), COALESCE($6::jsonb -> m.external_id::text -> \'evidence\', $4::jsonb))');
  });

  it('answers only the rows it refused, not the refusals it gave this run\'s code', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [
      { id: 1, external_id: 'Q19675', name: 'Was admitted', membership_id: 11, kind_id: 2, changed: true },
      { id: 2, external_id: 'Q9870105', name: 'Stood refused', membership_id: 12, kind_id: 2, changed: false },
    ] });

    expect(await markNotAdmitted(2, ['Q19674'], why('not-in-run'), false, 900)).toEqual([
      { id: 1, externalId: 'Q19675', name: 'Was admitted' },
    ]);
  });

  it('never sweeps a curator-created row out of the source', async () => {
    await markNotAdmitted(2, ['Q19675'], why('not-in-run'), false, 900);

    expect(lastSql()).toContain('e.is_manual = FALSE');
  });

  it('records the code it was given', async () => {
    await markNotAdmitted(2, ['Q19675'], why('not-in-run'), false, 900);

    expect(lastParams()).toEqual([2, ['Q19675'], 'not-in-run', '{}', [], '{}']);
  });

  it('leaves a tier the run did not read as it is (#2178)', async () => {
    // The surroundings tier switched off, or a run on the live service: its admitted rows are not refused.
    await markNotAdmitted(4, ['Q12512'], why('not-in-run'), false, 900, 'surroundings');
    expect(lastSql()).toContain("m.tier IS DISTINCT FROM 'surroundings'");
    expect(lastParams()).toEqual([4, ['Q12512'], 'not-in-run', '{}', [], '{}']);
    // And sweeps every admitted row otherwise.
    await markNotAdmitted(4, ['Q12512'], why('not-in-run'), false, 900);
    expect(lastSql()).not.toContain("<> 'surroundings'");
  });

  it('writes nothing in a dry run', async () => {
    await markNotAdmitted(2, ['Q19675'], why('not-in-run'), true, 900);

    expect(lastSql()).toContain('SELECT');
    expect(lastSql()).not.toContain('UPDATE');
    // What it would refuse, never the codes it would rewrite.
    expect(lastSql()).toMatch(/AND m\.admission = 'admitted'$/);
  });
});

describe('countAdmitted', () => {
  it('counts only admitted, non-curator rows in the source', async () => {
    mockedQuery.mockResolvedValue({ rows: [{ count: 82 }] });

    const count = await countAdmitted(2);

    expect(count).toBe(82);
    expect(lastSql()).toContain("admission = 'admitted'");
    expect(lastSql()).toContain('is_manual = FALSE');
  });
});

describe('storedTypes', () => {
  it('reads the type each place\'s record holds in the source\'s kind, by the id the source knows it by', async () => {
    // What a skyscraper keeps where the map is unread (#3075): the Shard,
    // filed with its deck when the map was read, stays so.
    mockedQuery.mockResolvedValue({ rows: [{ external_id: 'Q18536', type: 'observation-deck' }] });

    const types = await storedTypes(13, ['Q18536', 'Q11274']);

    expect(types).toEqual(new Map([['Q18536', 'observation-deck']]));
    expect(lastSql()).toContain('m.external_id = ANY($2::text[])');
    expect(mockedQuery.mock.calls[0][1]).toEqual([13, ['Q18536', 'Q11274']]);
  });

  it('asks nothing for no place', async () => {
    expect(await storedTypes(13, [])).toEqual(new Map());
    expect(mockedQuery).not.toHaveBeenCalled();
  });
});

describe('admittedExternalIds', () => {
  it('names the admitted, non-curator rows of the source', async () => {
    // What a stay line is read against: a source whose rule has hysteresis
    // needs to know who is already in, and a curator's own row is not a
    // candidate the source ever named.
    mockedQuery.mockResolvedValue({ rows: [{ external_id: 'Q337179' }, { external_id: 'Q79961' }] });

    const ids = await admittedExternalIds(3);

    expect(ids).toEqual(new Set(['Q337179', 'Q79961']));
    expect(lastSql()).toContain("admission = 'admitted'");
    expect(lastSql()).toContain('is_manual = FALSE');
    expect(mockedQuery.mock.calls[0][1]).toEqual([3, null, null]);
  });

  it('narrows to one tier, so the world line never holds a row the surroundings tier admitted (#2178)', async () => {
    mockedQuery.mockResolvedValue({ rows: [{ external_id: 'Q337179' }] });

    await admittedExternalIds(4, undefined, 'world');

    // The membership's typed tier: world or surroundings on a kind with tiers,
    // and a curator's membership no run has judged yet counted as world, as
    // the sweep's floor counts it.
    expect(lastSql()).toContain("COALESCE(m.tier, 'world') = $3");
    expect(mockedQuery.mock.calls[0][1]).toEqual([4, null, 'world']);
  });

  it('narrows to one type within the kind when a door asks after its own rows', async () => {
    // One source fills the Archaeology kind's two doors; the museum door asks
    // after its museums and the site door after its sites, and neither judges
    // the other's rows by a rule they never entered through.
    mockedQuery.mockResolvedValue({ rows: [{ external_id: 'Q22647' }] });

    const ids = await admittedExternalIds(5, 'site');

    expect(ids).toEqual(new Set(['Q22647']));
    expect(lastSql()).toContain('m.type = $2');
    expect(mockedQuery.mock.calls[0][1]).toEqual([5, 'site', null]);
  });
});
