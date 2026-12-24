/**
 * The gate: whether a run writes a value it read, keeps the place's own, or
 * asks a curator (ADR-0283 decision 2). One rule for every field, whatever
 * its shape: a name, a list of makers, a subject line, the stays on the List
 * of World Heritage in Danger, the periods in which a place stood.
 *
 * What differs between fields is the caller's to say, as an argument:
 *
 * - whether the value is another one at all: the gate is asked only about a
 *   difference, and `sameMakers`, `sameSubjects` or `sameList` say what one is;
 * - which rewrites replace no fact a reader holds (`pass`, `GatePass`);
 * - which are a curator's to settle whatever the source (`asksAlways`): the
 *   end of a place's last standing period takes it off today's lists.
 */

import type { ChangeSetResult, FieldChange, GatePass } from './changeSet.js';

/**
 * What the gate does with a value that differs from the place's:
 *
 * - `claimed`: a curator's word stands, and the reading is filed as a conflict;
 * - `held`: the place keeps its value, and a curator is asked;
 * - `passed`: written unasked, since it replaces no fact a reader holds, and
 *   says why; it is no reason to read a verified place again either
 *   (`wroteContent`, `experienceUpsert.ts`);
 * - `written`: written, with nothing in its way.
 */
export type GateVerdict = 'claimed' | 'held' | 'passed' | 'written';

export interface GateQuestion {
  /** A curator's word stands on the field. */
  claimed: boolean;
  /** The source holds what it finds for a curator, and a reader sees the place. */
  held: boolean;
  /** Why the rewrite replaces no fact a reader holds, where it does not. */
  pass?: GatePass | null;
  /**
   * The value is a curator's to settle whatever the source, on a place a
   * reader sees. It outranks a pass: an end that also fills a blank is asked.
   */
  asksAlways?: boolean;
}

/** The gate over one value that differs from the place's. */
export const gateVerdict = ({ claimed, ...question }: GateQuestion): GateVerdict =>
  (claimed ? 'claimed' : openVerdict(question));

/** The gate where no curator's word stands: what it does with the value on its own merits. */
export function openVerdict({ held, pass, asksAlways = false }: Omit<GateQuestion, 'claimed'>): Exclude<GateVerdict, 'claimed'> {
  if (asksAlways) return 'held';
  if (pass) return 'passed';
  return held ? 'held' : 'written';
}

/** Whether the run writes the value: a claim and a question leave the place's own. */
export const writes = (verdict: GateVerdict | 'keep'): boolean => verdict === 'passed' || verdict === 'written';

/** What a field's gate filed, by the bucket of the change set each entry goes to. */
export interface FiledChanges {
  written: FieldChange[];
  held: FieldChange[];
  claimed: FieldChange[];
}

export const nothingFiled = (): FiledChanges => ({ written: [], held: [], claimed: [] });

/**
 * What a list's gate does with a run's reading of it: leave the place's own
 * with nothing to ask, or what `openVerdict` says of one no curator decided.
 */
export type ListAction = 'keep' | Exclude<GateVerdict, 'claimed'>;

/** A difference as the field's caller states it. */
export type StatedChange = Pick<FieldChange, 'field' | 'old' | 'new' | 'significance' | 'attributed'>;

/**
 * One difference as its verdict files it. The flags follow from the verdict,
 * so no field can be both a claim's and the gate's: the two are answered by
 * different endpoints (`FieldChange.held`).
 */
export const filedAs = (verdict: GateVerdict, change: StatedChange, pass?: GatePass | null): FieldChange => ({
  ...change,
  curatedConflict: verdict === 'claimed',
  held: verdict === 'held',
  ...(verdict === 'passed' && pass ? { passedTheGate: pass } : {}),
});

/** One difference filed under its verdict (`filedAs`), in its bucket. */
export function fileChange(filed: FiledChanges, verdict: GateVerdict, change: StatedChange, pass?: GatePass | null): void {
  const entry = filedAs(verdict, change, pass);
  if (verdict === 'claimed') filed.claimed.push(entry);
  else if (verdict === 'held') filed.held.push(entry);
  else filed.written.push(entry);
}

/**
 * The run's change set with what one field's gate filed. Only what was
 * written makes a row updated: a held row stays unchanged, which is what stops
 * the run's `total_updated` counting rows where nothing moved.
 *
 * A row weighs as its heaviest entry does, a refused one included: the refused
 * half is the part needing a decision, and weighed by what was applied alone it
 * would be the one the `?significance=major` filter never saw. Whether the row
 * shows in the report's default view is decided there, not here: that view
 * keeps a row carrying a refused claim, or a held one, whatever this weighs
 * (#516).
 */
export function withFiled(changeSet: ChangeSetResult, filed: FiledChanges | undefined): ChangeSetResult {
  if (!filed) return changeSet;
  const all = [...filed.written, ...filed.held, ...filed.claimed];
  if (all.length === 0) return changeSet;
  return {
    ...changeSet,
    changedFields: [...changeSet.changedFields, ...filed.written],
    heldFields: [...changeSet.heldFields, ...filed.held],
    curatedConflicts: [...changeSet.curatedConflicts, ...filed.claimed],
    changeType: changeSet.changeType === 'unchanged' && filed.written.length > 0 ? 'updated' : changeSet.changeType,
    significance: all.some((entry) => entry.significance === 'major') ? 'major' : changeSet.significance ?? 'minor',
  };
}
