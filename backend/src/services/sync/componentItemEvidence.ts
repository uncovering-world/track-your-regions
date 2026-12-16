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
}
