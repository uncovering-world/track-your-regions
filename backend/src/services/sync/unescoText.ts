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
  return value.split(PARAGRAPH_BREAK).map(feedText).filter(paragraph => paragraph !== '').join('\n\n');
}
