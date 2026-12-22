/**
 * An arrival gone at a dated end passes the gate (#2682, ADR-0228, narrowing
 * ADR-0025 decisions 1 and 3). Under a gated source a new membership waits for
 * a curator, but for one whose place the run reads as gone at an end its
 * source dates: the I-35W Mississippi River bridge, which collapsed on
 * 1 August 2007 and whose item ends it then (`P576`), enters its kind's "No
 * longer there" at once. The Colossus of Rhodes, typed destroyed with no
 * date, still arrives for a curator. The upsert writes the membership's state
 * (`ARRIVES_HELD`, `experienceUpsert.ts`); this module answers whether the end
 * is dated and logs the run's act.
 */

import type { PoolClient } from 'pg';
import type { LockedExperience } from '../../db/experienceWriter.js';
import { logCurationAct } from '../../db/curationLogWriter.js';
import {
  datedEndOf, decideLifetime, holdsTheView, placeStandingsOf, type DatedEnd, type LifetimeGate, type LifetimeView,
} from './lifetimeWrites.js';

/**
 * The dated end of an arrival that enters without the arrival question, or
 * null: the run reads its place as gone, its source dates the end
 * (`datedEndOf`), and the place takes that reading through the period gate
 * (`gate`, the place's as the read under the lock answers it), so it stands
 * under "No longer there" the moment it is let in: on a place another kind
 * offers as well, its membership does, read by its role (#3093). A place whose
 * curator's periods keep it standing, or whose end is held back for a
 * curator, waits as any arrival does. The kind's rule has admitted it
 * already: a run upserts only what its rule admits. Asked under the place's
 * lock, of the periods it holds then, and by a dry run of the place as it finds
 * it; a place the run creates holds none.
 */
export async function entersGone(
  client: Pick<PoolClient, 'query'>,
  locked: Pick<LockedExperience, 'id'> | null,
  gate: LifetimeGate,
  lifetime: LifetimeView | undefined,
): Promise<DatedEnd | null> {
  const end = datedEndOf(lifetime);
  if (!end || !lifetime || locked === null) return end;
  const kind = (await client.query<{ kind_id: number | null }>(
    'SELECT kind_id FROM experience_sources WHERE id = $1', [gate.sourceId],
  )).rows[0]?.kind_id ?? null;
  const { stored, storedMembership, roles } = await placeStandingsOf(client, locked.id, kind);
  return holdsTheView(stored, lifetime, decideLifetime(stored, lifetime, gate, undefined, storedMembership, roles)) ? end : null;
}

/**
 * The run's own act, where the upsert let in an arrival the gate would have
 * held (`entered_gone`): `published` by the catalogue, naming the run, with
 * the property and the year the end was read from. Nothing otherwise.
 */
export async function logEnteredGone(
  client: PoolClient, row: Record<string, unknown>, end: DatedEnd | null, syncLogId: number | null,
): Promise<void> {
  if (!row.entered_gone || !end) return;
  await logCurationAct(client, {
    action: 'published', curatorId: null, syncLogId,
    experienceId: row.id as number,
    membership: { id: row.membership_id as number, kindId: row.membership_kind_id as number },
    details: { catalogue: 'dated-end', endProperty: end.property, endYear: end.year },
  });
}
