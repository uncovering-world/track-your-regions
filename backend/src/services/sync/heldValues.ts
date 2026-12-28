/**
 * The one rule for a fact an item states several times: the value accepted
 * before is kept while the item still states it as equally good (ADR-0341).
 *
 * A Wikidata item often carries several values of one property with nothing to
 * say which is the main one, and a reader has to take one of them: the first
 * picture by its URL, the first website in the statements' order. A place that
 * took another, under an earlier rule or before a statement was added, would be
 * asked about on every run, one valid value for another: the Art Institute of
 * Chicago held one of its item's two pictures, and Art Museums proposed the
 * other from run 158 to 177. So a reader names every value it finds equally
 * good beside the one it takes, and what a run reports is decided here. A value
 * that left the item, or that something ranks below another now, is a change
 * somebody made, and is proposed.
 *
 * "Equally good" is the reader's own to say: what is left once its rule by
 * meaning has decided (a rank, an ended statement, the town's language, a file
 * named for a statue). Only the last, arbitrary choice gives way.
 *
 * A fact joins by a line in `FACTS` and by its reader naming the values. A
 * reader that names none keeps its own choice. The coordinate is not here: a
 * run chooses it by the place's outline and other views (`itemCoordinate.ts`,
 * ADR-0204).
 *
 * Pure: who holds a value, and under which lock it is read, is each caller's.
 */

import { sameMadeDate, type MadeDate } from '@tyr/shared/lifetime';

/** What a value of each fact is compared as. */
interface FactValues {
  /** A place's, a part's or a work's picture (P18), as `commonsPictureUrl` writes it. */
  imageUrl: string;
  /** A place's or a part's official website (P856). */
  website: string;
  /** When a work was made (P571). */
  made: MadeDate;
  /** A person's portrait (P18), by its file. */
  portrait: { imageUrl: string };
  /** A place's street address (P6375, P669), by its line as it is written there. */
  address: { text: string };
}

type Fact = keyof FactValues;

/** What is accepted together with a value, and goes on standing beside it. */
interface Companions {
  /** The credit a picture was accepted under. */
  imageCredit?: unknown;
}

interface FactRule<Value> {
  same(a: Value, b: Value): boolean;
  /** What the kept value brings of what was accepted with it. */
  with?: keyof Companions;
}

const sameText = (a: string, b: string): boolean => a === b;

const FACTS: { readonly [F in Fact]: FactRule<FactValues[F]> } = {
  imageUrl: { same: sameText, with: 'imageCredit' },
  website: { same: sameText },
  // Whole dates: a year restated to its month is another value.
  made: { same: sameMadeDate },
  portrait: { same: (a, b) => a.imageUrl === b.imageUrl },
  address: { same: (a, b) => a.text === b.text },
};

/**
 * The value a run reports of a fact: the one of `stated` that is the value
 * held, else the reader's pick. The item's own statement of it is answered, not
 * the one held, so what the reader read with it (the statement a portrait was
 * taken from, an address in English) is today's.
 */
export function heldOrPicked<F extends Fact, Value extends FactValues[F]>(
  fact: F, picked: Value | null, stated: readonly Value[] | undefined, held: FactValues[F] | null | undefined,
): Value | null {
  if (held === null || held === undefined) return picked;
  const { same } = FACTS[fact];
  if (picked !== null && same(picked, held)) return picked;
  return stated?.find(value => same(value, held)) ?? picked;
}

/** The facts a run's record of a place, a part or a work carries. */
type RecordFact = 'imageUrl' | 'website' | 'made';

/** Every equally good value a record's item states of its facts, the reader's pick among them; a fact its reader names none of is absent. */
export type StatedValues = { readonly [F in RecordFact]?: readonly FactValues[F][] };

/** One value of each fact a record has, and what goes with them. */
export type RecordValues = { [F in RecordFact]?: FactValues[F] | null } & Companions;

/**
 * What a record reports otherwise than its reader picked: each fact whose held
 * value the item still states, with what was accepted beside it. Empty where
 * the picks stand. A caller leaves out of `held` what no run may speak for.
 */
export function keptValues(picked: RecordValues, stated: StatedValues | undefined, held: RecordValues): RecordValues {
  const keep = <F extends RecordFact>(fact: F): RecordValues => {
    const pick = picked[fact] as FactValues[F] | null | undefined;
    const value = heldOrPicked<F, FactValues[F]>(fact, pick ?? null, stated?.[fact] as readonly FactValues[F][] | undefined, held[fact] as FactValues[F] | null | undefined);
    if (value === null || value === (pick ?? null)) return {};
    const companion = FACTS[fact].with;
    return { [fact]: value, ...(companion ? { [companion]: held[companion] ?? null } : {}) };
  };
  return Object.assign({}, ...(['imageUrl', 'website', 'made'] as const).map(keep)) as RecordValues;
}
