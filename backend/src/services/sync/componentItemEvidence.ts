/**
 * What a candidate item states of itself, as the component-item finder read it
 * from the local Wikidata subset and kept on the proposal (#1944): its
 * description, its names in the other languages, what it is an instance of,
 * what it says it is part of, its heritage designations, the place it is in
 * and its World Heritage references. Jev reads it to tell the component from a
 * neighbour, a part inside it or the whole it belongs to (Wachtturm Wp 1/36 is
 * "a watchtower", Kastell Pfünz "a Roman fort"), and the card's reading stands
 * while it does (`askedSql`). Kept on the proposal because the curator's card
 * and Jev's question read no workbench table (ADR-0124).
 */

/** The most values a list of the evidence keeps, so one item stating forty designations does not fill a question. */
export const EVIDENCE_LIST_MAX = 5;
/** The most other-language names kept. */
export const EVIDENCE_NAMES_MAX = 6;

export interface ItemEvidence {
  /** The item's description in the first of the subset's languages that has one. */
  description: string | null;
  /** Its labels in the other languages, where they differ from the label the card shows, as `[language, label]`. */
  names: [string, string][];
  /** The classes it is an instance of (P31), by label. */
  kinds: string[];
  /** What it says it is part of (P361), by label. */
  partOf: string[];
  /** Its heritage designations (P1435), by label. */
  designations: string[];
  /** The administrative place it is in (P131), by label. */
  locatedIn: string[];
  /** Its World Heritage references (P757). */
  references: string[];
  /**
   * Whether it carries its component's own reference, from every P757 statement not deprecated,
   * as the finder found the component's carriers (`carriersByReference`) and not from the capped
   * best-ranked list above. Set by a pass of the finder; absent on evidence kept before it.
   */
  carriesReference?: boolean;
  /**
   * The component's reference `carriesReference` and the proposal's carriers were read for, as
   * its record stated it: a component the list renumbers after the pass keeps them for its old
   * reference until the next pass reads it again, and every reader takes them only while this is
   * the record's reference (`referenceCarriersSql`).
   */
  carriersFor?: string;
}

/**
 * Another item Wikidata gives a component's own World Heritage reference to
 * (#1944), kept on each candidate of that component beside the candidate's
 * own evidence. Woerden-Centrum (1631-013) is offered Laurium Q2089258, and
 * Q18813285 carries the same reference: two items claim the component, so the
 * card warns about the candidate and no batch confirms it.
 */
export interface ReferenceCarrier {
  item: string;
  /** Its label in the first of the subset's languages that has one, else its id. */
  label: string;
}

/**
 * The items other than `item` that carry `reference`, in item order, at most
 * `EVIDENCE_LIST_MAX`: what a candidate's card names beside it. `carriers`
 * maps each reference to the items that carry it.
 */
export function otherCarriers(
  reference: string, item: string, carriers: ReadonlyMap<string, readonly string[]>, labels: ReadonlyMap<string, string>,
): ReferenceCarrier[] {
  return (carriers.get(reference) ?? [])
    .filter(other => other !== item)
    .slice(0, EVIDENCE_LIST_MAX)
    .map(other => ({ item: other, label: labels.get(other) ?? other }));
}
