/**
 * "Ivan Shishkin and Konstantin Savitsky" — the makers of a work, as a sentence.
 *
 * A work often has more than one, and the catalogue stores every one the source
 * names (#720): *Morning in a Pine Forest* is Shishkin's forest and Savitsky's
 * bears, the Moon Museum is six artists, the Fountain of Cybele seven. So every
 * surface that names a maker now names a list, and the two forms below are the
 * two the product actually needs.
 *
 * **The stored order is not the source's** (ADR-0040). SPARQL exposes no
 * statement order, and the query the pool actually sends answers in reverse of
 * it. So who *leads* a collaboration is a judgement, and it is a curator's — the
 * short form below leads with a name only where one has been made.
 *
 * **A maker held by attribution is said to be one** (ADR-0320). Where every name
 * is, the words open the list: "Attributed to Francisco Goya", lowercase
 * `inside` a line. Where some are, each says so: "Jan van Eyck and Hubert van
 * Eyck (attributed)". So both forms take the marks, and no caller may leave
 * them out.
 *
 * Its own module for the reason `plural.ts` is one: the sentence is the thing
 * that gets written differently in each of the places it appears, and a work
 * reading "Shishkin, Savitsky" on a tile and "Shishkin and Savitsky" on the card
 * beside it is the catalogue disagreeing with itself about a fact.
 */

import { plural } from './plural.js';

type Names = readonly string[] | null | undefined;

/** Where the words stand: opening a line, or after others on it. */
type Place = 'start' | 'inside';

/** What follows a name held by attribution, where others beside it are certain. */
export const ATTRIBUTED = '(attributed)';

/** The names, trimmed and with the empties dropped — what both forms count. */
function usable(names: Names): string[] {
  return (names ?? []).map(name => name.trim()).filter(Boolean);
}

/** Whether every maker named is held by attribution, so that "by" does not lead them. */
export function allAttributed(names: Names, attributed: Names): boolean {
  const [list, doubted] = [usable(names), new Set(usable(attributed))];
  return list.length > 0 && list.every(name => doubted.has(name));
}

/** A name, with the word after it where it is held by attribution beside others that are certain. */
const marked = (name: string, doubted: ReadonlySet<string>) => (doubted.has(name) ? `${name} ${ATTRIBUTED}` : name);

/** How many makers a row counts, and how many of them are held by attribution: "2 others (1 attributed)". */
function counted(names: readonly string[], noun: string, doubted: ReadonlySet<string>): string {
  const count = plural(names.length, noun);
  const inDoubt = names.filter(name => doubted.has(name)).length;
  if (inDoubt === 0) return count;
  return inDoubt === names.length ? `${count} ${ATTRIBUTED}` : `${count} (${inDoubt} attributed)`;
}

/** The words over a list every one of whose makers is held by attribution. */
const attributedTo = (whom: string, at: Place) => `${at === 'start' ? 'Attributed' : 'attributed'} to ${whom}`;

/**
 * Every maker, joined.
 *
 * For the surfaces with room to say it: a work's own card, the part a curator is
 * about to answer, a fact table's row. In the stored order, which is what a
 * curator sees and edits — no serial comma, which is the rest of the product's
 * prose.
 */
export function creators(names: Names, attributed: Names, at: Place = 'start'): string | null {
  const list = usable(names);
  if (list.length === 0) return null;
  const all = allAttributed(names, attributed);
  const doubted = new Set(all ? [] : usable(attributed));
  const said = list.map(name => marked(name, doubted));
  const joined = said.length === 1 ? said[0] : `${said.slice(0, -1).join(', ')} and ${said[said.length - 1]}`;
  return all ? attributedTo(joined, at) : joined;
}

/**
 * The makers for a row with one line to spend.
 *
 * **Two names are given whole either way**, because "A and B" says they made it
 * together and nothing about which of them leads — and two is the common case,
 * 23 of the 30 stored multi-maker works.
 *
 * Past two, the row cannot hold the list, and what it says next depends on
 * whether anyone has vouched for the order. Unconfirmed it counts them — "6
 * artists" — because leading with a name is a claim about primacy and the stored
 * order is a query planner's, not the source's: the Moon Museum's list arrives
 * with David Novros in front and Andy Warhol last. Once a curator has claimed
 * the column, the first name *is* somebody's answer, and the row leads with it:
 * "Andy Warhol and 5 others", which says the thing is a collaboration where a
 * bare count does not.
 *
 * A count says how many of the counted are held by attribution, where not all
 * the makers are: the *Visitation* in the Prado, Raphael's for certain, is
 * "3 artists (2 attributed)", and "Raphael and 2 others (attributed)" once its
 * order is confirmed.
 */
export function creatorsBrief(names: Names, attributed: Names, confirmed = false, at: Place = 'start'): string | null {
  const list = usable(names);
  if (list.length <= 2) return creators(names, attributed, at);
  const all = allAttributed(names, attributed);
  const doubted = new Set(all ? [] : usable(attributed));
  const [lead, ...others] = list;
  const said = confirmed
    ? `${marked(lead, doubted)} and ${counted(others, 'other', doubted)}`
    : counted(list, 'artist', doubted);
  return all ? attributedTo(said, at) : said;
}
