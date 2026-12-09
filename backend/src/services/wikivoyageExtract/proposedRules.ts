/**
 * The rules the extraction interview's model proposed from the admin's answers,
 * each waiting for the admin to save or discard it (#2926).
 *
 * A proposal's words are model output from a page anyone can edit, so nothing
 * writes them to `ai_learned_rules` but the admin's save. They are held here,
 * apart from the run that asked: a run is dropped from memory minutes after it
 * ends and the status reads only the latest one, while a proposal waits until
 * the admin decides. Each carries an id of its own from one counter for the
 * process, since question ids restart at 1 in every run. A rule being saved
 * stays listed until its write lands, so the admin's card keeps the edited
 * words if the write fails, and a second save of it is refused meanwhile.
 * Like the runs, the store is the server's memory, and a restart drops what
 * waits in it unsaved.
 */

/** A rule waiting for the admin, with the context it would be saved under. */
export interface WaitingRule {
  id: number;
  pageTitle: string;
  text: string;
  /** The page, the question and the answer the rule came from. */
  context: string;
}

const waiting = new Map<number, WaitingRule>();
/** The ids whose save is being written. */
const saving = new Set<number>();
/**
 * Seeded from the clock in seconds, so an id does not repeat after a restart:
 * a card left open across one names a proposal no longer held and is refused,
 * never a new one under the same number. A proposal needs the admin's answer
 * to a question, far fewer than one a second, and the seed stays in the
 * integer range the request's id is held to until 2038.
 */
let nextId = Math.floor(Date.now() / 1000);

/** Hold a proposed rule for the admin; answers it with its id. */
export function proposeRule(rule: Omit<WaitingRule, 'id'>): WaitingRule {
  const held = { id: nextId++, ...rule };
  waiting.set(held.id, held);
  return held;
}

/** Every rule waiting. */
export function waitingRules(): WaitingRule[] {
  return [...waiting.values()];
}

/**
 * Begin saving a waiting rule: answers it, or null when none waits under that
 * id or its save is already being written. It stays listed meanwhile.
 */
export function beginSave(id: number): WaitingRule | null {
  const rule = waiting.get(id);
  if (!rule || saving.has(id)) return null;
  saving.add(id);
  return rule;
}

/** End a save begun: the rule leaves the store once written, and waits again when the write failed. */
export function endSave(id: number, written: boolean): void {
  saving.delete(id);
  if (written) waiting.delete(id);
}

/** Take a waiting rule out of the store, or null when none waits under that id or it is being saved. */
export function takeRule(id: number): WaitingRule | null {
  const rule = waiting.get(id);
  if (!rule || saving.has(id)) return null;
  waiting.delete(id);
  return rule;
}
