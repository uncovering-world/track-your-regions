/** Where a name goes on to say what a person was called for: a title after a comma, a place, or "1st Baron Kelvin". */
const NAME_ENDS = /,|\s\(|\s(?=\d)|\sof\s/;

/**
 * A person's initials: the first letters of their first and last names, "FS" of
 * Franz Schubert and "LB" of Ludwig van Beethoven, and one letter for a name of
 * one word. A word that opens with a small letter, as "van", and a ruler's
 * number are no names, unless the whole name is written so ("bell hooks").
 */
export function personInitials(name: string): string {
  const words = name.trim().split(NAME_ENDS)[0].split(/\s+/).filter(word => /\p{L}/u.test(word));
  const names = words.filter((word, at) => !/^[^\p{L}]*\p{Ll}/u.test(word) && !(at > 0 && /^[IVX]+$/.test(word)));
  const [first, ...rest] = (names.length ? names : words).map(word => /\p{L}/u.exec(word)![0].toLocaleUpperCase('en'));
  return (first ?? '') + (rest.at(-1) ?? '');
}
