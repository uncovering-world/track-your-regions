/**
 * A name as the World Heritage Centre's feed writes it, read as plain text
 * (#1610). The feed marks a foreign term in italics with inline HTML
 * ("Via Appia. <em>Regina Viarum</em>", "<I>Sacri Monti</I> of Piedmont and
 * Lombardy"), and a name stored that way is drawn with its tags, since the
 * screens escape what they show.
 *
 * - An underline carries a letter, not a style: it marks the letter's macron
 *   below, as Haida and Pitjantjatjara write them. `S<U>G</U>ang Gwaay` is
 *   SG̱ang Gwaay and `Ulu<U>r</U>u-Kata Tju<U>t</U>a` is Uluṟu-Kata Tjuṯa,
 *   composed where Unicode has the letter (ṟ, ṯ) and combining where it does
 *   not (G̱).
 * - A line break is a space: Auschwitz Birkenau's name runs on in a
 *   `<small>` after it.
 * - Every other tag (`em`, `i`, `small`, `sup`) is presentation, and goes.
 *
 * Then the name is tidied as every stored name is (`tidyLabel`). A short
 * description is read by the same rule, a paragraph at a time
 * (`feedParagraphs`).
 */

import { tidyLabel } from '@tyr/shared/labels';
import { joinParagraphs } from '@tyr/shared/paragraphs';

/** U+0331, combining macron below. */
const MACRON_BELOW = '̱';

export function feedText(value: string): string {
  let text = value
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<u>([^<]*)<\/u>/gi, (_tag, letters: string) => [...letters].map(letter => letter + MACRON_BELOW).join(''));
  // Until nothing changes, so a tag that dropping another one assembles goes too.
  let before: string;
  do {
    before = text;
    text = text.replace(/<\/?[a-z][^<>]*>/gi, '');
  } while (text !== before);
  return tidyLabel(text.normalize('NFC'));
}

/** A text's letters, its combining marks gone. */
function bareLetters(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '');
}

/** Whether `marked` is `plain` with combining marks added, and nothing else changed. */
function addsOnlyMarks(plain: string, marked: string): boolean {
  const letters = [...plain.normalize('NFD')];
  let next = 0;
  for (const character of marked.normalize('NFD')) {
    if (next < letters.length && character === letters[next]) next += 1;
    else if (!/\p{M}/u.test(character)) return false;
  }
  return next === letters.length;
}

/**
 * A site's name with the marks its component's name keeps (#1179). Since
 * 2026-12 the export writes a site's own names with no markup, and the letters
 * an underline wrote went with it: "SGang Gwaay", "Uluru-Kata Tjuta National
 * Park". Its components list still underlines them, `S<U>G</U>ang Gwaay`. So
 * where the components read as text (`feedText`) spell the site's name in one
 * way, of the same letters, and that spelling only adds combining marks to it,
 * the site takes that spelling. Anything else leaves the name as it is: a
 * component of other letters, components that spell the name two ways, or a
 * component that drops a mark the name has.
 */
export function withComponentMarks(name: string, componentNames: readonly string[]): string {
  const letters = bareLetters(name);
  const spellings = new Set(componentNames.filter(component => bareLetters(component) === letters));
  if (spellings.size !== 1) return name;
  const [spelling] = spellings;
  return spelling !== name && addsOnlyMarks(name, spelling) ? spelling : name;
}

/**
 * Where a description's paragraph ends: a paragraph tag, open or closed, a
 * line break, or a blank line.
 */
const PARAGRAPH_BREAK = /<\/?p\b[^<>]*>|<br\s*\/?>|\n\s*\n/gi;

/**
 * A site's short description as plain text, by the names' rule paragraph by
 * paragraph (#1179). A paragraph break stays one, written as a blank line
 * between the two (`\n\n`, which `DescriptionText` draws as two paragraphs),
 * where the names' rule would read it as a space. A paragraph left empty
 * goes, so a `<p>` the feed opens and closes on nothing adds no gap.
 */
export function feedParagraphs(value: string): string {
  return joinParagraphs(value.split(PARAGRAPH_BREAK).map(feedText));
}
