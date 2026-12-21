/**
 * How a stored text writes its paragraphs (#1179): a blank line between two.
 * The World Heritage run writes a description so (`feedParagraphs`), and the
 * card draws each paragraph on its own (`DescriptionText`).
 */
export const PARAGRAPH_SEPARATOR = '\n\n';

/** A text's paragraphs, trimmed, with the empty ones dropped. */
export function paragraphsOf(text: string | null | undefined): string[] {
  return (text ?? '').split(/\n\s*\n/).map(paragraph => paragraph.trim()).filter(paragraph => paragraph !== '');
}

/** The paragraphs written as one stored text. */
export function joinParagraphs(paragraphs: readonly string[]): string {
  return paragraphs.filter(paragraph => paragraph !== '').join(PARAGRAPH_SEPARATOR);
}
