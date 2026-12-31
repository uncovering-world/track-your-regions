/**
 * Why a kind's rule admitted or refused a membership, as a code and the figures
 * the rule read (#2650, ADR-0225 decision 7, the admission half of #2446).
 *
 * A run used to write its reason as a sentence, and every reader that needed
 * to know which reason it was parsed the sentence back: the card's summary,
 * the pin's comparison (a reworded bar asked the Aqua Claudia again, #2430),
 * the surroundings tier's own door. The rule now writes a code from this
 * closed list and the figures and names it read (`evidence`); the web words
 * the two, and a reader that decides anything reads the code.
 *
 * The codes fold by meaning, not by the sentence a rule happened to use: every
 * class table's "a lighthouse, not a tower" and "a cemetery, not a park" is
 * `not-this-kind` with the class it read. The schema's CHECK on
 * `source_records.admission_code` lists the same words in the same order, held
 * to this list by a type in `backend/src/db/curationLogActions.test.ts`.
 */

export const ADMISSION_CODES = [
  // The world tier (ADR-0175): a place held under every stay bar; a place in by a guide's mark alone; a place kept as last read.
  'below-world-bars', 'admitted-by-a-mark', 'kept-as-last-read',
  // The surroundings tier (ADR-0171, ADR-0181): in, staying, kept unread, and the four ways out of it.
  'admitted-surroundings', 'stays-surroundings', 'kept-surroundings-unread',
  'below-surroundings-cut', 'under-surroundings-editions', 'under-surroundings-readers', 'too-few-neighbours',
  // A bridge, dam, lock or tunnel no Wikivoyage edition is read to use (#2324).
  'needs-a-guide',
  // What the place is, by its classes.
  'no-class', 'not-this-kind', 'another-kind', 'no-kind-yet', 'not-built', 'not-a-place-to-visit',
  'no-coordinate', 'off-earth',
  // Held elsewhere: a work inside a venue, a part of a whole, folded into a neighbour, a container not read.
  'inside-a-venue', 'held-by', 'part-of-a-whole', 'folded-into', 'container-unread', 'typed-not-this-kind',
  // A class that is a type of place, not one place (the khachkar, #2248); an object read and then placed at no admitted venue; a work's venue two places at one level both qualify for.
  'type-not-place', 'placed-at-no-venue', 'ambiguous-venue',
  // Museums (Art Museums and the Archaeology kind's museums).
  'painting-share', 'another-purpose', 'nothing-to-judge', 'site-not-venue', 'kill-list', 'not-a-museum-class',
  'works-unseen', 'editorial', 'no-row', 'natural-history', 'not-archaeology-museum', 'antiquities-department',
  'below-line', 'held-part',
  // Archaeology sites, by what the map says: a place in use today, a living town, no ruin on the map.
  'in-use-today', 'living-place', 'no-ruin',
  // Places of worship and street art.
  'retreat-center', 'tower-not-worship', 'street-art-kind', 'street-art-unmarked',
  // A membership a run admitted for a work it holds, a category it is named in, a site the map draws, or the famous person whose life it marks (ADR-0277).
  'held-work', 'named-by-category', 'osm-site', 'famous-life',
  // A venue whose works bring it into no list: none famous enough, the one that would be shown at another place, or held by too many.
  'no-famous-work', 'work-shown-elsewhere', 'work-held-widely',
  // A place of a famous person's life (ADR-0294): where they only studied, where nothing says they lived, and beside another place of theirs.
  'only-studied', 'no-part-of-life', 'beside-their-place',
  // What the place was in the list for is gone from where it was read.
  'gone-from-source',
  // Not the rule's: a row the run said nothing of and could not say why, and a curator's refusals.
  'not-in-run', 'curator', 'no-longer-listed', 'nothing-to-see',
] as const;
export type AdmissionCode = (typeof ADMISSION_CODES)[number];

/**
 * The codes that say why a rule admits a place: the door that alone let it in,
 * the question a curator is asked about it. Every other code says why one is
 * out, but for an antiquities department, which a rule both holds for a
 * curator's word and refuses in an art museum. A refused membership a run gives back keeps one of these, written by the
 * same run's upsert, and loses any other.
 */
export const ADMITTED_CODES: readonly AdmissionCode[] = [
  'admitted-by-a-mark', 'kept-as-last-read', 'admitted-surroundings', 'stays-surroundings', 'kept-surroundings-unread',
  'held-work', 'antiquities-department', 'named-by-category', 'osm-site',
  'famous-life',
];

/** One figure or name the rule read: a count, a label, an item, a flag, or a list of them. */
export type EvidenceValue = string | number | boolean | null | ReadonlyArray<string | number>;

/** The figures and names a rule read, by name. Printed, never filtered (ADR-0225 decision 7). */
export type AdmissionEvidence = Readonly<Record<string, EvidenceValue>>;

/** Why a membership stands as it does: a code, and what the rule read. */
export interface AdmissionWhy {
  code: AdmissionCode;
  evidence: AdmissionEvidence;
}

/** The surroundings tier's tests, by the figure each reads. */
export type NearbySignal = 'editions' | 'readers' | 'guides' | 'venues';

/** The evidence keys of the best place within the radius by one of the surroundings tier's tests. */
export interface NearbyTopKeys<S extends NearbySignal = NearbySignal> {
  value: `${S}Top`;
  item: `${S}TopItem`;
  name: `${S}TopName`;
}

/**
 * Where the surroundings tier keeps, beside a test's reference and line, the
 * best place within the radius by the test's figure, as the run saw it
 * (#2783): its figure, its Wikidata item and its name, each null where no
 * place around carries the figure. The card's strip runs to it, never to the
 * kind's best in the world. A reason written before the run kept it has none
 * of these keys.
 */
export function nearbyTopKeys<S extends NearbySignal>(signal: S): NearbyTopKeys<S> {
  return { value: `${signal}Top`, item: `${signal}TopItem`, name: `${signal}TopName` };
}

/** A reason with no figures. */
export function why(code: AdmissionCode, evidence: AdmissionEvidence = {}): AdmissionWhy {
  return { code, evidence };
}

/**
 * The figures whose change asks a curator about their pin again, per code
 * (#1367, #2430). A pin answered a refusal for a reason; a later run that says
 * the same code is asked about only when one of these moved: a guide came or
 * went, the class it was read as changed, it moved into another container. A
 * count that ticks on every run (readers, editions) is not among them, nor is
 * a bar, which the rule sets: a count that crosses a bar changes the verdict,
 * and that asks on its own. A code with no entry asks on a change of code alone.
 */
export const ASKED_EVIDENCE: Readonly<Partial<Record<AdmissionCode, readonly string[]>>> = {
  'below-world-bars': ['guide', 'atlas', 'heritage'],
  // A class where the rule read one; a plain label where it named the place's nature itself.
  'not-this-kind': ['class', 'label'],
  'another-kind': ['class', 'kindId'],
  'no-kind-yet': ['class', 'label'],
  'not-built': ['class', 'label', 'state'],
  'inside-a-venue': ['container', 'holder'],
  'held-by': ['owner', 'holder'],
  'part-of-a-whole': ['whole'],
  'folded-into': ['into'],
  'site-not-venue': ['classes', 'namedBy'],
  'another-purpose': ['label'],
  'editorial': ['note'],
};

/**
 * Whether what a run says now is what a curator answered or was asked before.
 * `not-in-run` gives no reason: one said after it is that refusal in full, and it
 * said after a reason is a run that could not tell. Neither asks anything new (#3887).
 */
export function saysTheSame(now: AdmissionWhy | null, before: AdmissionWhy | null): boolean {
  return now?.code === 'not-in-run' || before?.code === 'not-in-run' || sameQuestion(now, before);
}

/** Whether two reasons are one question for a curator: the same code, and the same asked figures. */
export function sameQuestion(a: AdmissionWhy | null, b: AdmissionWhy | null): boolean {
  if (a === null || b === null) return a === b;
  if (a.code !== b.code) return false;
  return (ASKED_EVIDENCE[a.code] ?? []).every((key) => sameValue(a.evidence[key], b.evidence[key]));
}

/** An asked list is a set of names in whatever order the source sent them: compared sorted. */
function sameValue(a: EvidenceValue | undefined, b: EvidenceValue | undefined): boolean {
  if (Array.isArray(a) && Array.isArray(b)) {
    const [x, y] = [[...a].map(String).sort(), [...b].map(String).sort()];
    return x.length === y.length && x.every((value, i) => value === y[i]);
  }
  return (a ?? null) === (b ?? null);
}
