/**
 * UNESCO's ten selection criteria, by the numeral the source uses for them.
 *
 * A World Heritage property is inscribed under one or more of these (Operational
 * Guidelines § 77), and the source states them as a string of bracketed numerals —
 * `(i)(ii)(iii)(iv)` for the Bamiyan Valley. To a traveller the criteria are *why* the
 * place is on the List and what to look for once there; to a curator they are what the
 * string is a claim about. The numeral is the data's key (storage, the run, the API) and
 * is never shown: a screen names a criterion by its short label, with its meaning in one
 * line of at most 75 characters for the tooltip (docs/tech/interface-writing.md rule 6).
 *
 * (i)–(vi) are the cultural criteria and (vii)–(x) the natural ones; a property meeting
 * both kinds is what the source calls "mixed".
 *
 * Shared knowledge rather than a curation detail: the review card reads it today, and a
 * reader-facing surface that shows criteria (#574) reads the same table.
 */

export interface UnescoCriterion {
  /** The numeral as the source writes it, without brackets: `iv`. The key, never shown. */
  numeral: string;
  /** What a screen names it by: "Outstanding of its type". */
  label: string;
  /** The criterion's meaning, one line of at most 75 characters. */
  meaning: string;
  kind: 'cultural' | 'natural';
}

/** A numeral the Guidelines do not have, kept so a card does not misreport the source's claim. */
export interface UnknownCriterion { numeral: string; label: string; meaning: null; kind: null }

const CRITERIA: readonly UnescoCriterion[] = [
  { numeral: 'i', kind: 'cultural', label: 'Masterpiece of genius', meaning: 'A masterpiece of human creative genius' },
  { numeral: 'ii', kind: 'cultural', label: 'Exchange of influences', meaning: 'An interchange of human values in architecture, technology or planning' },
  { numeral: 'iii', kind: 'cultural', label: 'Testimony to a civilisation', meaning: 'A unique testimony to a cultural tradition or civilisation' },
  { numeral: 'iv', kind: 'cultural', label: 'Outstanding of its type', meaning: 'An outstanding example of a type of building, ensemble or landscape' },
  { numeral: 'v', kind: 'cultural', label: 'Traditional settlement', meaning: 'An outstanding example of a traditional settlement or land use' },
  { numeral: 'vi', kind: 'cultural', label: 'Tied to events or ideas', meaning: 'Tied to events, traditions, ideas or works of universal significance' },
  { numeral: 'vii', kind: 'natural', label: 'Natural beauty', meaning: 'Superlative natural phenomena or exceptional natural beauty' },
  { numeral: 'viii', kind: 'natural', label: 'Earth’s history', meaning: 'Major stages of the earth’s history and landforms' },
  { numeral: 'ix', kind: 'natural', label: 'Living ecosystems', meaning: 'Ongoing ecological and biological processes' },
  { numeral: 'x', kind: 'natural', label: 'Habitat for biodiversity', meaning: 'The most important habitats for conserving biodiversity' },
];

const BY_NUMERAL = new Map(CRITERIA.map(c => [c.numeral, c]));

/** The criterion a numeral names, or `null` for a numeral the Guidelines do not have. */
export function unescoCriterion(numeral: string): UnescoCriterion | null {
  return BY_NUMERAL.get(numeral.toLowerCase()) ?? null;
}

/**
 * The criteria a source string names, in the order it names them.
 *
 * Reads the same shape the importer reads (`criteriaOfText`, `@tyr/shared/heritage`): bracketed numerals, any
 * case, with nothing else in the string mattering. A numeral the Guidelines do not have
 * is kept rather than dropped, labelled as unknown — the string is a claim by the
 * source, and a card that silently lost part of it would misreport the claim.
 */
export function parseCriteria(text: string): Array<UnescoCriterion | UnknownCriterion> {
  const matches = text.match(/\(([ivx]+)\)/gi) ?? [];
  return matches.map((match) => {
    const numeral = match.replace(/[()]/g, '').toLowerCase();
    return unescoCriterion(numeral) ?? { numeral, label: 'Unknown criterion', meaning: null, kind: null };
  });
}

/** A criterion as a screen names it, from its code with or without brackets: `(ii)` and `ii` are "Exchange of influences". */
export function criterionLabel(code: string): string {
  return unescoCriterion(code.replace(/[()]/g, ''))?.label ?? 'Unknown criterion';
}
