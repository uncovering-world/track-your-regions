/**
 * Which of the pictures Wikidata states of a person is their portrait
 * (ADR-0313). An item's image (`P18`) is a picture of its subject, and of a
 * person that is nearly always their face. Of the 459 people the catalogue
 * named on 2026-12-24, 108 had several, and ten of the files name something
 * else: a statue in Toronto, a stamp, a memorial plate. The file's name is what
 * tells them apart, since no statement says what a picture shows.
 */

import { commonsPictureUrl } from '@tyr/shared/pictures';
import { isCommonsPictureUrl } from '../../../types/urlSafety.js';
import type { CompactStatement } from '../../dumps/wikidata/compactEntity.js';
import { statementId } from '../statedDate.js';
import { textOf } from '../subset/values.js';

/** A person's picture as the catalogue writes one, and the statement it was read from. */
export interface PortraitChoice {
  imageUrl: string;
  statement: string;
}

/** Another thing than the person, which is never their portrait. */
const NOT_THE_PERSON = ['grave', 'tomb', 'signature', 'plaque', 'plate', 'coat of arms', 'birthplace', 'house'];
/** A likeness made of them, taken where no picture of a face is there. */
const A_LIKENESS = ['statue', 'bust', 'monument', 'monumento', 'memorial', 'stamp'];

/** The words of a file's name, letters alone and each between spaces, so that Grabbe is no grave and "en buste" no bust. */
const wordsOf = (file: string): string => ` ${file.toLowerCase().split(/[^\p{L}\p{M}]+/u).join(' ')} `;
const names = (file: string, things: readonly string[]): boolean => things.some(thing => wordsOf(file).includes(` ${thing} `));

/** The statements a portrait may be taken from: the preferred, then the normal, each in the item's own order, and never a deprecated one. */
const byRank = (statements: readonly CompactStatement[]): CompactStatement[] => [
  ...statements.filter(({ rank }) => rank === 'preferred'),
  ...statements.filter(({ rank }) => rank === undefined),
];

/**
 * A person's portrait among the images their item states, or null: the first
 * whose file is named for no other thing, by rank and then by the item's own
 * order, and else the first likeness. So a face of a lower rank goes before a
 * statue of the best one.
 */
export function portraitOf(statements: readonly CompactStatement[]): PortraitChoice | null {
  let likeness: PortraitChoice | null = null;
  for (const { id, value } of byRank(statements)) {
    const file = textOf(value);
    const statement = statementId(id);
    if (file === null || statement === null || names(file, NOT_THE_PERSON)) continue;
    const imageUrl = commonsPictureUrl(file);
    // A P18 may name a PDF or a film, which no page can draw.
    if (!isCommonsPictureUrl(imageUrl)) continue;
    if (!names(file, A_LIKENESS)) return { imageUrl, statement };
    likeness ??= { imageUrl, statement };
  }
  return likeness;
}
