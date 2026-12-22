/**
 * What a marker says, from the one line of text OpenStreetMap keeps it in
 * (`metadata.inscription`, ADR-0277).
 *
 * Mappers write where the stone breaks a line in three ways: a line break, a
 * bar ("Franz Grillparzer | wohnte in den Jahren") or a slash followed by a
 * space ("Jean Moulin / (Max)"). All three are drawn as the line break they
 * stand for.
 *
 * The map keeps at most 255 characters of a value, so a longer inscription
 * stops there, often inside a word: Hans Christian Andersen's in Vienna ends
 * "Hans Christian Anders". One of that length is ended with an ellipsis, since
 * the stone goes on.
 *
 * One a curator typed (`typed`, ADR-0279) is shown as they typed it: a slash is
 * a slash, a blank line stays, and it ends where they ended it, whatever its length.
 */

/** The most characters OpenStreetMap keeps of one tag. */
const MAP_VALUE_LIMIT = 255;

/** An inscription up to this long, in no more than `WHOLE_LINES` lines, is shown whole. */
const WHOLE_LENGTH = 200;
const WHOLE_LINES = 6;

/** What a folded one shows. Well under the limits above, so opening it always shows a good deal more. */
const FOLDED_LENGTH = 140;
const FOLDED_LINES = 4;

const ELLIPSIS = '…';
const ENDS_OPEN = /(?:…|\.\.\.|\[…\]|\[\.\.\.\])$/;

/** The inscription as its lines, joined by line breaks, as a curator edits it; empty where there is none. */
export function inscriptionLines(value: unknown, typed = false): string {
  if (typeof value !== 'string') return '';
  if (typed) return value.trim();
  return value.split(/\n|\||\/\s/).map(line => line.trim()).filter(Boolean).join('\n');
}

/** Whether the map cut the inscription at its limit. */
export function isCutInscription(value: unknown, typed = false): boolean {
  return !typed && typeof value === 'string' && [...value].length === MAP_VALUE_LIMIT;
}

/** The inscription as a card quotes it: its lines, ended with an ellipsis where the map cut it. */
export function inscriptionText(value: unknown, typed = false): string {
  const text = inscriptionLines(value, typed);
  return isCutInscription(value, typed) && !ENDS_OPEN.test(text) ? text + ELLIPSIS : text;
}

/**
 * The start of a long inscription, cut between words and ended with an
 * ellipsis, or null where it is short enough to be shown whole.
 */
export function foldedInscription(text: string): string | null {
  const lines = text.split('\n');
  if ([...text].length <= WHOLE_LENGTH && lines.length <= WHOLE_LINES) return null;
  const start = [...lines.slice(0, FOLDED_LINES).join('\n')];
  if (start.length <= FOLDED_LENGTH) return start.join('') + ELLIPSIS;
  const cut = start.slice(0, FOLDED_LENGTH).join('');
  // A script written without spaces has no word to cut at, so it is cut where it is.
  const space = Math.max(cut.lastIndexOf(' '), cut.lastIndexOf('\n'));
  return (space > cut.length / 2 ? cut.slice(0, space) : cut) + ELLIPSIS;
}
