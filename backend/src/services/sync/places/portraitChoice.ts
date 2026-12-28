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

/**
 * The images a portrait may be taken from, the preferred statements' before the
 * normal ones', each rank in the item's own order and never a deprecated one: no
 * other thing's, and none no page can draw, as a PDF or a film.
 */
function picturesByRank(statements: readonly CompactStatement[]): Array<Array<PortraitChoice & { file: string }>> {
  return (['preferred', undefined] as const).map(rank => statements.filter(statement => statement.rank === rank).flatMap(({ id, value }) => {
    const file = textOf(value);
    const statement = statementId(id);
    if (file === null || statement === null || names(file, NOT_THE_PERSON)) return [];
    const imageUrl = commonsPictureUrl(file);
    return isCommonsPictureUrl(imageUrl) ? [{ file, imageUrl, statement }] : [];
  }));
}

/**
 * A person's portraits among the images their item states, equally good ones and
 * none better (`heldValues.ts`), in the item's order: those of the best rank
 * whose files are named for no other thing, and where no rank has one, the
 * likenesses of the best rank that has any. So a face of a lower rank goes
 * before a statue of the best one.
 */
export function portraitsOf(statements: readonly CompactStatement[]): PortraitChoice[] {
  const ranks = picturesByRank(statements);
  const isLikeness = ({ file }: { file: string }) => names(file, A_LIKENESS);
  const best = ranks.map(pictures => pictures.filter(picture => !isLikeness(picture))).find(faces => faces.length > 0)
    ?? ranks.find(pictures => pictures.length > 0) ?? [];
  return best.map(({ imageUrl, statement }) => ({ imageUrl, statement }));
}

/** The portrait taken of a person who has none yet: the first of `portraitsOf`, or null. */
export const portraitOf = (statements: readonly CompactStatement[]): PortraitChoice | null => portraitsOf(statements)[0] ?? null;
