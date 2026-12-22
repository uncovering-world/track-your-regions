/** The words of a name or a text as Famous people's houses compares them: without case or accents. */

/** Lower case with no accents: "Casa de José Martí" → "casa de jose marti". */
export const plain = (text: string): string => text.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase();

/** The runs of letters of a text, plain: "Дом-музей Ф. М. Достоевского" → "дом", "музеи", "ф", "м", "достоевского". */
export const wordsOf = (text: string): string[] => plain(text).match(/\p{L}+/gu) ?? [];
