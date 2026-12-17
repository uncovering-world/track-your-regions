/**
 * What a works run writes of when a work was at a place (#2622, ADR-0217
 * decision 3): its source's view on the link, always, and the link's own
 * periods through the gate, by the rule a place's periods pass it by
 * (`lifetimeWrites.ts`), a link's list read as one field, `periods`.
 *
 * - **A fill passes** (`fills`): a view that keeps every date the link holds
 *   and leaves the work here or gone today as it was. The Mona Lisa, here and
 *   undated, read as here since 1797, is one.
 * - **A difference before 1900 passes too**, where the work is here or gone
 *   today as it was: a work's time at a place serves what a reader sees today
 *   and the visits a traveller ticks back to 1900 (`FIRST_VISIT_YEAR`), so no
 *   curator is asked how precisely a work left the National Gallery in 1897.
 * - **An end that takes a work off today's list is asked** on a link a reader
 *   sees, whatever the source, and written on a new or unseen one: the Concert,
 *   hidden since no statement placed it at the Gardner, arrives with its end.
 * - **Any other difference is asked** under a gated source where a reader
 *   sees the link, and written otherwise.
 * - **Periods a curator decided, or another source set, are the link's to
 *   keep**: the run records its own view and leaves them, asking only an end
 *   on a link a reader sees.
 * - **A curator's no stands while the view does**: a view a curator kept the
 *   work here against (`experience_held_decisions`, the work's `periods`) is
 *   not asked again until the source reads another.
 *
 * A held view is a part field of the museum's change row (`periods`, on the
 * work's entry of `contents.treasures`), which the held-parts card asks and
 * `publishHeldParts.ts` writes on a yes.
 */

import type { PoolClient } from 'pg';
import { FIRST_VISIT_YEAR } from '@tyr/shared/visits';
import { latestDayOnEarth, LINK_PERIODS_FIELD, periodOf, type CalendarDay } from '@tyr/shared/lifetime';
import type { LockedExperience } from '../../../db/experienceWriter.js';
import { CURATOR_SOURCE_ID } from '../../../db/membership.js';
import {
  heldLinkPeriodsOf, hereBy, writeLinkPeriods, writeLinkView, type HeldLinkPeriods, type LinkPeriod,
} from '../../../db/linkPeriodsWriter.js';
import { fills } from '../lifetimeWrites.js';
import { sameList } from '../standingByRole.js';
import type { FieldChange } from '../changeSet.js';
import type { FieldEvidence } from '../fieldEvidence.js';
import type { ContentItemChange } from '../types.js';

/** What the gate needs to know of the run and the link. */
export interface LinkGate {
  sourceId: number;
  /** The source holds what it finds for a curator (`requires_curation`). */
  gated: boolean;
  /** A reader saw the link before this run: offered, not unread, the work not unread. */
  seen: boolean;
  /** A curator kept the work here against this very view. */
  refused: boolean;
}

type LinkAction = 'keep' | 'fill' | 'write' | 'hold';

/** The first day of `FIRST_VISIT_YEAR`, before which a difference is never asked. */
const FIRST_VISIT_DAY = periodOf({ year: FIRST_VISIT_YEAR, month: 1, day: 1, span: null, circa: false }).first;

/** Whether a period lies wholly before 1900: it ended on a day the source dates before then. */
const beforeVisits = (period: LinkPeriod): boolean =>
  period.ended && period.until !== null && periodOf(period.until).last < FIRST_VISIT_DAY;

/** Whether the two lists differ only by periods that lie wholly before 1900, the work here or gone today alike. */
function differsOnlyBeforeVisits(held: readonly LinkPeriod[], next: readonly LinkPeriod[]): boolean {
  if (hereBy(held) !== hereBy(next)) return false;
  const after = (list: readonly LinkPeriod[]) => list.filter((period) => !beforeVisits(period));
  return sameList(after(held), after(next));
}

/** Whether a curator set the list or decided it: no run writes over that. */
const decidedByCurator = (held: HeldLinkPeriods | undefined): boolean =>
  held !== undefined && (held.decided || held.sourceId === CURATOR_SOURCE_ID);

/** What the gate does with one link's view. Pure but for `today`'s default. */
export function linkAction(
  held: HeldLinkPeriods | undefined, next: readonly LinkPeriod[], gate: LinkGate,
  today: CalendarDay = latestDayOnEarth(new Date()),
): LinkAction {
  const stored = held?.periods ?? [];
  if (sameList(stored, next)) return 'keep';
  const endsToday = hereBy(stored) && !hereBy(next);
  // What a seen link's change comes to: asked, or kept where a curator's no stands.
  const asked: LinkAction = gate.refused ? 'keep' : 'hold';
  // A curator's list, or another source's, is kept: only an end that takes a seen work off today's list is asked.
  if (decidedByCurator(held) || (held && held.sourceId !== gate.sourceId)) return endsToday && gate.seen ? asked : 'keep';
  if (fills(true, stored, next, today) || differsOnlyBeforeVisits(stored, next)) return 'fill';
  // An end that takes the work off today's list is asked whatever the source; any other change under a gated one.
  return gate.seen && (endsToday || gate.gated) ? asked : 'write';
}

/** One link a run wrote a view of, with what the gate reads of it. */
export interface LinkView {
  linkId: number;
  treasureId: number;
  /** The work as the changeset names it. */
  name: string;
  ref: string;
  /** A reader sees the link, as read under the museum's lock (`seenUnderLock` in `treasureWriter.ts`). */
  seen: boolean;
  /** The link is new to readers this run: inserted, or hidden by a mark until now. None saw it. */
  fresh: boolean;
  periods: readonly LinkPeriod[];
}

/** A list as the change set files it: the periods, or null for none. */
const filed = (periods: readonly LinkPeriod[]): readonly LinkPeriod[] | null => (periods.length > 0 ? periods : null);

/** The works whose views a curator kept them here against, by work: a no stands while the view does. */
async function refusedViews(client: Pick<PoolClient, 'query'>, placeId: number, views: readonly LinkView[]): Promise<Set<number>> {
  const { rows } = await client.query<{ treasure_id: number }>(
    `SELECT d.treasure_id FROM experience_held_decisions d
       JOIN jsonb_to_recordset($2::jsonb) AS v(treasure_id integer, periods jsonb) ON v.treasure_id = d.treasure_id
      WHERE d.experience_id = $1 AND d.field = $3 AND d.answer = 'refused' AND d.value = COALESCE(v.periods, 'null'::jsonb)`,
    [placeId, JSON.stringify(views.map((view) => ({ treasure_id: view.treasureId, periods: filed(view.periods) }))), LINK_PERIODS_FIELD],
  );
  return new Set(rows.map((row) => row.treasure_id));
}

const WIKIDATA_ITEM = /^Q[1-9]\d*$/;

/**
 * Where the run read a link's periods: the work's item and the property its
 * last period's end, or its start, was read from, on the day the run read its
 * Wikidata answers. None where no period names a property.
 */
function linkEvidence(view: LinkView, readAt: string | undefined): FieldEvidence | null {
  const last = view.periods.at(-1);
  const property = (last?.ended ? last.until?.property : last?.from?.property) ?? null;
  if (!property || !WIKIDATA_ITEM.test(view.ref)) return null;
  return { door: 'wikidata', of: view.ref, statement: property, readAt: readAt ?? new Date().toISOString().slice(0, 10) };
}

/**
 * Write each link's view under the museum's lock and its periods the gate lets
 * through, and answer what the run files of them: an entry per work whose
 * periods it wrote or holds back, by the work as `contents.treasures` names it.
 */
export async function writeLinkTimes(
  client: PoolClient, lock: LockedExperience, run: { sourceId: number; readAt?: string }, views: readonly LinkView[],
): Promise<ContentItemChange[]> {
  if (views.length === 0) return [];
  const { rows: [source] } = await client.query<{ requires_curation: boolean }>(
    'SELECT requires_curation FROM experience_sources WHERE id = $1', [run.sourceId],
  );
  const held = await heldLinkPeriodsOf(client, views.map((view) => view.linkId));
  const refused = await refusedViews(client, lock.id, views);
  const entries: ContentItemChange[] = [];
  for (const view of views) {
    await writeLinkView(client, lock, view.linkId, run.sourceId, view.periods);
    const stored = held.get(view.linkId);
    const gate = { sourceId: run.sourceId, gated: Boolean(source?.requires_curation), seen: view.seen, refused: refused.has(view.treasureId) };
    const action = linkAction(stored, view.periods, gate);
    if (action === 'keep') continue;
    if (action !== 'hold') await writeLinkPeriods(client, lock, view.linkId, view.periods, { sourceId: run.sourceId, decidedBy: null });
    const change: FieldChange = {
      field: LINK_PERIODS_FIELD, old: filed(stored?.periods ?? []), new: filed(view.periods),
      significance: 'minor', curatedConflict: false, held: action === 'hold',
      ...(action === 'fill' ? { passedTheGate: 'first-date' as const } : {}),
    };
    const evidence = linkEvidence(view, run.readAt);
    if (evidence) change.evidence = evidence;
    entries.push({ item: { name: view.name, ref: view.ref }, fields: [change] });
  }
  return entries;
}

/** The run's rewrites of the museum's works with what it filed of their periods: one entry per work. */
export function withLinkTimes(changed: readonly ContentItemChange[], times: readonly ContentItemChange[]): ContentItemChange[] {
  const out = changed.map((entry) => ({ ...entry, fields: [...entry.fields] }));
  for (const time of times) {
    const same = out.find((entry) => entry.item.ref === time.item.ref);
    if (same) same.fields.push(...time.fields);
    else out.push(time);
  }
  return out;
}
