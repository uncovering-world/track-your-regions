/** One question about a marker: a person it names, and what it says (`jev/askPairs.ts`). */

import type { AskedPerson } from '../../jev/askPairs.js';
import { sentInscription } from '../../jev/lifeQuestion.js';

export interface Pair extends AskedPerson {
  inscription: string;
}

/** What a pair is known by: the person and the inscription as sent. */
export const pairKey = (person: string, inscription: string): string => `${person}\n${sentInscription(inscription)}`;

export const keyOfPair = (pair: Pair): string => pairKey(pair.person, pair.inscription);
