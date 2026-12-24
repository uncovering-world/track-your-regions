/**
 * How a place's history reads a curator's change of a famous person's portrait
 * (ADR-0316): "Portrait of Franz Schubert: "Schubert 1825.jpg from Wikidata" →
 * "no portrait"". A picture is named by its file, and one no curator chose is
 * said to be Wikidata's.
 */

type Details = Record<string, unknown>;

/** A portrait as the log keeps it; null for a person who had none and of whom no curator had said anything. */
type LoggedPortrait = { imageUrl?: unknown; chosen?: unknown } | null;

/** The file's name as a person reads it, off the address the catalogue stores. */
function fileName(imageUrl: string): string {
  const last = imageUrl.slice(imageUrl.lastIndexOf('/') + 1);
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

function portraitWords(portrait: LoggedPortrait): string {
  if (!portrait) return 'none from Wikidata';
  if (typeof portrait.imageUrl !== 'string') return 'no portrait';
  return portrait.chosen === true ? fileName(portrait.imageUrl) : `${fileName(portrait.imageUrl)} from Wikidata`;
}

/** The act as a fact and its two values, for the audit table and the history's line alike; null for details of another shape. */
export function portraitChange(d: Details): { fact: string; before: string; after: string } | null {
  const change = d.portrait as { old?: LoggedPortrait; new?: LoggedPortrait } | undefined;
  if (typeof d.person !== 'string' || change?.old === undefined || change.new === undefined) return null;
  return { fact: `Portrait of ${d.person}`, before: portraitWords(change.old), after: portraitWords(change.new) };
}

export function formatPortraitChanged(d: Details): string | null {
  const change = portraitChange(d);
  return change && `${change.fact}: "${change.before}" → "${change.after}"`;
}
