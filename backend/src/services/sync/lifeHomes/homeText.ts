/** One question about a house: a person its article names, and the text read of it (`jev/askPairs.ts`). */

import type { AskedPerson } from '../../jev/askPairs.js';
import { articleKey, type ReadArticle } from '../../jev/homeQuestion.js';

export interface HomePair extends AskedPerson {
  article: ReadArticle;
}

/** What a pair is known by: the person and the article as sent. */
export const homeKey = (person: string, article: ReadArticle): string => `${person}\n${articleKey(article)}`;

export const keyOfHome = (pair: HomePair): string => homeKey(pair.person, pair.article);
