/**
 * One check of the traveller's view (`view.ts`): its outcomes counted, its cases kept, and what it sets apart as
 * neither right nor wrong.
 */
import { statementsOf } from '../fileSchema.js';
import type { GoldSubject } from '../validate.js';

export type ViewOutcome = 'agree' | 'differ' | 'missing';

export interface ViewCase { gold: string; outcome: ViewOutcome; goldSays: string; viewShows: string }

/** A subject the check judges neither way, and why. */
export interface ApartCase { gold: string; why: string; goldSays: string; viewShows: string }

/** One check: the gold field it reads its expectation from, and that field's class. */
export interface ViewCheck {
  name: string;
  field: string;
  goldClass: string;
  /** whether the city has declared the field: one it has not is not scored (ADR-0270 decision 3) */
  declared: boolean;
  counts: Record<ViewOutcome, number>;
  /** every subject's outcome, an agreement too: the report prints the others, the quality sheet reads them all */
  cases: ViewCase[];
  /** the subjects counted neither as right nor as wrong */
  apart: ApartCase[];
  /** what the check saw beside its outcomes */
  notes: string[];
}

/** A check being made; one of a field the city has not declared takes no case. */
export class Check implements ViewCheck {
  readonly counts: Record<ViewOutcome, number> = { agree: 0, differ: 0, missing: 0 };
  readonly cases: ViewCase[] = [];
  readonly apart: ApartCase[] = [];
  readonly notes: string[] = [];
  constructor(readonly name: string, readonly field: string, readonly goldClass: string, readonly declared = true) {}

  add(gold: string, outcome: ViewOutcome, goldSays: string, viewShows: string): void {
    if (!this.declared) return;
    this.counts[outcome] += 1;
    this.cases.push({ gold, outcome, goldSays, viewShows });
  }

  setApart(gold: string, why: string, goldSays: string, viewShows: string): void {
    if (this.declared) this.apart.push({ gold, why, goldSays, viewShows });
  }
}

/** A field's statements, a withdrawn one left out. */
function standing(field: unknown): unknown[] {
  return statementsOf(field).filter((statement) => !(statement as { withdrawn?: true }).withdrawn);
}

/** What the gold states of the subject itself in a field. */
export function statements(subject: GoldSubject, field: string): unknown[] {
  return standing((subject.data.statements as Record<string, unknown>)[field]);
}

/** What the gold states of the subject in one of its kinds. */
export function kindStatements(subject: GoldSubject, kind: string, field: string): unknown[] {
  return standing((subject.data.kinds as Record<string, Record<string, unknown> | undefined> | undefined)?.[kind]?.[field]);
}
