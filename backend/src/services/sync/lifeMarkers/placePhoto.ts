/**
 * Which photo of Commons shows a famous person's place that its source names no
 * picture of (#3463, ADR-0332): one taken within 60 m that names a listed person
 * of the place in full (`namesInFull`), so Mozart's place in Ebury Street in
 * London shows the plaque on its wall. It says nothing of what the person did
 * there: only `photoLives.ts` reads that.
 *
 * Left out is what bears the name and shows another thing. "Plaque Rue Claude
 * Bernard" is a street's sign, and the photo of István Széchenyi beside his
 * marker in Vienna is of the monument to him in the park. So are a grave, a portrait, an old picture,
 * a map or a drawing (`classifyPicture`), and a file too small to show.
 *
 * Pure: `placePhotos.ts` brings the places and their photos.
 */

import { classifyPicture } from '../../pictureClass/classifyPicture.js';
import { namesInFull, pictureOfFile, wordsOf } from './photoLives.js';
import type { SizedPhoto } from './photoStore.js';

/** The shorter side of the smallest photo shown, in pixels. */
export const SMALLEST_SIDE_PX = 400;

/** A sign with a street's name: France files its own as plaques. Of the letters of any script, since `\b` knows the Latin ones alone. */
const STREET_SIGN = [
  /(?<!\p{L})(?:street (?:name )?signs?|stra(?:ss|ß)en(?:namens)?schild(?:er)?)(?!\p{L})/u,
  /(?<!\p{L})plaques? (?:de |des )?(?:rue|avenue|place|boulevard|quai|allee|square|impasse|passage|cours)s?(?!\p{L})/u,
];

/**
 * What was raised to somebody, or over them, and is not the place of their life. "Monuments", in
 * the plural, is how Commons files listed houses ("Cultural heritage monuments in Austria") and
 * plaques ("Monuments and memorials to Sun Yat-sen"); one alone is a monument, unless of a list.
 */
const RAISED_TO_THEM = [
  /(?<!\p{L})(?:statues?|busts?|bustes? (?:de|du|d))(?!\p{L})/u,
  /(?<!\p{L})(?:sculptures? (?:of|to)|heads? of)(?!\p{L})/u,
  /(?<!\p{L})(?<!(?:national|natural|listed|heritage|protected|historic|historical|cultural) )monument(?!\p{L})/u,
  /(?<!\p{L})(?:monumento a|pomnik|pamatnik|socha)(?!\p{L})/u,
  /(?:szobor|szobrai?|standbild)(?!\p{L})/u,
  /(?<!kultur|bau|natur|boden|garten|industrie)denkmal(?!\p{L})/u,
  /(?<!\p{L})(?:памятник(?! архитектуры| истории| культуры)|пам ятник)(?!\p{L})/u,
  /(?<!\p{L})(?:graves?|gravestones?|headstones?|burials?|grab|grabstatte)(?!\p{L})/u,
  /(?<!\p{L})(?:tombs?|tombstones?|tombe|cemetery|cemeteries)(?!\p{L})/u,
];

const NOT_THE_PLACE = [...STREET_SIGN, ...RAISED_TO_THEM];

/**
 * A category of a person's portrait: "Women with finger rings", under which Commons files the one
 * of Regula Sophie Heusser, taken for Johanna Spyri's museum. A plaque's is another: "Portrait reliefs", "Women with flowers in art".
 */
const PORTRAIT = /(?:^(?:wo)?men (?:with|wearing) (?!.* in art$))|(?:(?<!\p{L})portrait photographs?(?!\p{L}))/u;

/**
 * How Commons files a picture whose author is long dead: beside Johanna Spyri's museum in Hirzel it
 * holds the portraits of the Heusser family and the covers of her first books, not the house.
 */
const OLD_PICTURE = 'PD Old';

/** The photo's title and categories, reduced to words. */
const textsOf = ({ file, categories }: Pick<SizedPhoto, 'file' | 'categories'>): string[] =>
  [file.replace(/\.\w+$/, ''), ...categories].map(wordsOf);

/** Whether it is a photograph a page may show, large enough, and of the place. */
function showsThePlace(photo: SizedPhoto): boolean {
  if (Math.min(photo.width, photo.height) < SMALLEST_SIDE_PX || pictureOfFile(photo.file) === null) return false;
  if (photo.categories.some(category => category === OLD_PICTURE || PORTRAIT.test(wordsOf(category)))) return false;
  return classifyPicture(photo).class === 'photograph' && !textsOf(photo).some(text => NOT_THE_PLACE.some(sign => sign.test(text)));
}

/**
 * The photo that shows the place, by its title on Commons, or null: of several
 * the one naming the most of its people, then the nearest, then by title.
 * `people` holds each listed person's full names.
 */
export function photoOfPlace(people: readonly (readonly string[])[], photos: readonly SizedPhoto[]): string | null {
  const named = photos.flatMap((photo) => {
    const count = people.filter(called => namesInFull(photo, called)).length;
    return count > 0 && showsThePlace(photo) ? [{ ...photo, count }] : [];
  });
  const [best] = named.sort((a, b) => b.count - a.count || a.distanceM - b.distanceM || (a.file < b.file ? -1 : 1));
  return best?.file ?? null;
}
