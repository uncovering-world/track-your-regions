import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PoolClient } from 'pg';

vi.mock('../../db/index.js', () => ({
  pool: { query: vi.fn(), connect: vi.fn() },
  rollbackQuietly: vi.fn(async () => undefined),
}));

import { pool } from '../../db/index.js';
import type { HeldPeriods, SourcedPeriod } from '../../db/placePeriodsWriter.js';
import { upsertExperienceRecord, type ExperienceUpsertParams } from './experienceUpsert.js';
import { entersGone, logEnteredGone } from './goneArrival.js';
import type { LifetimeGate, LifetimeView } from './lifetimeWrites.js';

/**
 * #2682 (ADR-0228): an arrival gone at a dated end passes the gate. On the
 * I-35W Mississippi River bridge, which collapsed on 1 August 2007 and whose
 * item ends it then (`P576`), and on the Colossus of Rhodes, typed destroyed
 * with no date.
 */

const BRIDGE: SourcedPeriod[] = [{
  from: { year: 1967, month: null, day: null, span: null, circa: false, property: 'P571', statement: null },
  ended: true, ending: 'destroyed', what: null,
  until: { year: 2007, month: 8, day: 1, span: null, circa: false, property: 'P576', statement: null },
}];
const COLOSSUS: SourcedPeriod[] = [{ from: null, ended: true, ending: 'destroyed', what: null, until: null }];
const GONE: LifetimeView = { place: { stood: BRIDGE } };
const ARRIVAL: LifetimeGate = { sourceId: 8, gated: true, held: false };

const client = { query: vi.fn(), release: vi.fn() };
const asClient = client as unknown as PoolClient;
/** A date as `place_periods` holds it. */
const dateRow = (end: 'from' | 'until', date: SourcedPeriod['from']) => ({
  [`${end}_year`]: date?.year ?? null, [`${end}_month`]: date?.month ?? null, [`${end}_day`]: date?.day ?? null,
  [`${end}_span`]: date?.span ?? null, [`${end}_circa`]: date?.circa ?? false, [`${end}_property`]: date?.property ?? null,
  [`${end}_statement`]: date?.statement ?? null,
});
/** What the place holds, as `heldPeriodsOf` reads it off `place_periods`, and the kinds of its other memberships, each reading dates of it. */
const holding = (held: Partial<Record<'stood', HeldPeriods>>, kinds: number[] = []) => client.query.mockImplementation(async (sql: string) => {
  if (/FROM source_records/.test(sql)) return { rows: kinds.map((kind_id) => ({ kind_id, dated: true })) };
  if (/FROM experience_sources/.test(sql)) return { rows: [{ kind_id: 8 }] };
  if (!/FROM place_periods/.test(sql) || /kind_id IS NOT NULL/.test(sql) || !held.stood) return { rows: [] };
  return {
    rows: held.stood.periods.map((period, index) => ({
      says: 'stood', ordinal: index + 1, ended: period.ended, ending: period.ending, what: null, source_id: held.stood?.sourceId,
      decided_by: held.stood?.decidedBy, proposal_id: null, ...dateRow('from', period.from), ...dateRow('until', period.until),
    })),
  };
});
const logged = () => client.query.mock.calls.filter((call) => /INSERT INTO experience_curation_log/.test(String(call[0])));

beforeEach(() => {
  client.query.mockReset();
  client.query.mockResolvedValue({ rows: [] });
});

describe('whether an arrival enters gone (#2682)', () => {
  it('enters a place the run creates at its dated end, and waits where the end has no date', async () => {
    expect(await entersGone(asClient, null, ARRIVAL, GONE)).toEqual({ property: 'P576', year: 2007 });
    expect(await entersGone(asClient, null, ARRIVAL, { place: { stood: COLOSSUS } })).toBeNull();
    expect(await entersGone(asClient, null, ARRIVAL, undefined)).toBeNull();
    expect(client.query).not.toHaveBeenCalled();
  });

  it('asks a place it joins whether it takes the end, under the lock', async () => {
    holding({});
    expect(await entersGone(asClient, { id: 501 }, ARRIVAL, GONE)).toEqual({ property: 'P576', year: 2007 });
    // A curator's periods keep the place standing: it waits, as any arrival does.
    const standing: SourcedPeriod[] = [{ ...BRIDGE[0], ended: false, until: null, ending: null }];
    holding({ stood: { periods: standing, sourceId: 11, decidedBy: 7 } });
    expect(await entersGone(asClient, { id: 501 }, ARRIVAL, GONE)).toBeNull();
  });

  it('enters its own kind gone where another kind offers the place standing, which still stands (#3093)', async () => {
    const standing: SourcedPeriod[] = [{ ...BRIDGE[0], ended: false, until: null, ending: null }];
    holding({ stood: { periods: standing, sourceId: 1, decidedBy: null } }, [1]);
    expect(await entersGone(asClient, { id: 501 }, ARRIVAL, GONE)).toEqual({ property: 'P576', year: 2007 });
    // Seen there, the end is asked of the arrival's membership, and it waits.
    expect(await entersGone(asClient, { id: 501 }, { ...ARRIVAL, held: true }, GONE)).toBeNull();
  });
});

describe('the run\'s act (#2682)', () => {
  it('is logged only where the statement let the arrival in, with the property and the year', async () => {
    const row = { id: 501, membership_id: 70, membership_kind_id: 8, entered_gone: true };
    await logEnteredGone(asClient, { ...row, entered_gone: false }, { property: 'P576', year: 2007 }, 1049);
    await logEnteredGone(asClient, row, null, 1049);
    expect(logged()).toEqual([]);
    await logEnteredGone(asClient, row, { property: 'P576', year: 2007 }, 1049);
    // experience, curator, action, region, details, actor, record, kind, reason, batch, run.
    expect(logged().map((call) => call[1])).toEqual([[
      501, null, 'published', null, JSON.stringify({ catalogue: 'dated-end', endProperty: 'P576', endYear: 2007 }),
      'catalogue', 70, 8, null, null, 1049,
    ]]);
  });
});

describe('the upsert of a gone arrival (#2682)', () => {
  const PARAMS: ExperienceUpsertParams = {
    sourceId: 8, externalId: 'Q862779', name: 'I-35W Mississippi River bridge', nameLocal: {}, subtitle: null,
    description: null, type: null, tags: [], lon: -93.2453, lat: 44.9784, 
    imageUrl: null, metadata: {},
  };
  const upsert = () => client.query.mock.calls.find((call) => /INSERT INTO experiences/.test(String(call[0])));

  /** A place the run creates: the insert answers `entered_gone`, the lock after it names the place, its record is where the upsert wrote it. */
  function arriving(enteredGone: boolean) {
    vi.mocked(pool.connect).mockResolvedValue(client as never);
    client.query.mockImplementation(async (sql: string) => {
      if (/INSERT INTO experiences/.test(sql)) {
        return { rows: [{ id: 501, inserted: true, curated_fields: [], membership_id: 70, membership_kind_id: 8, entered_gone: enteredGone, pending_change_sync_log_id: null }] };
      }
      if (/FOR NO KEY UPDATE/.test(sql)) return { rows: client.query.mock.calls.some((call) => /INSERT INTO experiences/.test(String(call[0]))) ? [{ id: 501 }] : [] };
      if (/SELECT name, ST_X\(location\)/.test(sql)) return { rows: [{ name: PARAMS.name, lon: PARAMS.lon, lat: PARAMS.lat }] };
      if (/s\.requires_curation AS gated/.test(sql)) return { rows: [{ id: 70, kind_id: 8, gated: true, curated_fields: [] }] };
      return { rows: [] };
    });
  }

  it('tells the statement the end is dated, and logs the run\'s act where it let the arrival in', async () => {
    arriving(true);
    await upsertExperienceRecord(PARAMS, { syncLogId: 1049, lifetimes: new Map([[PARAMS.externalId, GONE]]) });
    expect(upsert()?.[1]?.[24]).toBe(true);
    expect(logged()).toHaveLength(1);
  });

  it('tells the statement nothing for an end with no date, and logs nothing', async () => {
    arriving(false);
    await upsertExperienceRecord(PARAMS, { syncLogId: 1049, lifetimes: new Map([[PARAMS.externalId, { place: { stood: COLOSSUS } }]]) });
    expect(upsert()?.[1]?.[24]).toBe(false);
    expect(logged()).toEqual([]);
  });
});
