/**
 * Who was held at a place of Famous people's houses against their will, and did
 * not live there (#3910): Nelson Mandela at Pollsmoor Prison, Mary, Queen of
 * Scots at Fotheringhay Castle. Asked of the people of the chosen places alone,
 * and only where a place is of a class people are held at (`confines`,
 * `places.ts`), over the very texts that bring them there.
 */

import type { LifeAct } from '@tyr/shared/commemorates';
import type { UnreadWhy } from '../../jev/askPairs.js';
import type { CaptivityReading } from '../../jev/captivityQuestion.js';
import type { ChosenHome, HomeLife } from './choice.js';
import { homeKey } from './homeText.js';
import { readCaptivity, type CaptivityPair, type HomeReadOptions } from './reading.js';

/** What was read of each person in each text, by `homeKey`. */
export type Captivity = ReadonlyMap<string, CaptivityReading>;

/** The texts that tell of a person at the place, each with whose it is. */
function textsOf({ person, name, article, biography }: HomeLife): CaptivityPair[] {
  return [
    ...(article ? [{ person, name, article, whose: 'article' as const }] : []),
    ...(biography ? [{ person, name, article: biography.passages, whose: 'biography' as const }] : []),
  ];
}

/** Reads of each person at a place of confinement whether they were held there. */
export async function captivityAt(chosen: readonly ChosenHome[], options: HomeReadOptions): Promise<{ captivity: Captivity; why: UnreadWhy | null }> {
  const { byPair, why } = await readCaptivity(chosen.filter(({ place }) => place.confines).flatMap(({ lives }) => lives.flatMap(textsOf)), options);
  return { captivity: byPair, why };
}

/** What was read of each text that tells of somebody at the place, undefined for one left unread. */
const readOf = (life: HomeLife, captivity: Captivity): Array<CaptivityReading | undefined> =>
  textsOf(life).map(({ person, article }) => captivity.get(homeKey(person, article)));

/**
 * How many people are left with what they did unsaid because this question went
 * unread. One whose acts went unread too is counted with those, by `actsRead`.
 */
export function captivityUnread(chosen: readonly ChosenHome[], captivity: Captivity, actsRead: ReadonlyMap<string, unknown>): number {
  return chosen.filter(({ place }) => place.confines).flatMap(({ lives }) => lives)
    .filter(life => !life.article || actsRead.has(homeKey(life.person, life.article)))
    .filter(life => readOf(life, captivity).includes(undefined)).length;
}

/**
 * What somebody did at the place once it is known whether they were held there:
 * a prisoner neither lived nor worked there, unless they were there free at some
 * other time. Null where a text was not read for it, since an act said of them
 * then may be a prisoner's; somebody no text tells of did what their statement says.
 */
export function actsInCaptivity({ place, life, acts }: { place: ChosenHome['place']; life: HomeLife; acts: ReadonlySet<LifeAct> }, captivity: Captivity): ReadonlySet<LifeAct> | null {
  if (!place.confines) return acts;
  const read = readOf(life, captivity);
  if (read.includes(undefined)) return null;
  if (!read.some(reading => reading?.captive)) return acts;
  const wasFree = read.some(reading => reading?.free);
  return new Set<LifeAct>([...[...acts].filter(act => wasFree || (act !== 'lived' && act !== 'worked')), 'held']);
}
