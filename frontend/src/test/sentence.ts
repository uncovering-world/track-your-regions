/**
 * The innermost element whose text holds the sentence `text`: a sentence whose
 * place names are set in bold (#3081) is split across elements, and may share
 * its line with others, so its words are matched on the element that holds
 * them all.
 */
export const sentence = (text: string) => (_: string, element: Element | null): boolean =>
  Boolean(element?.textContent?.includes(text)) && ![...(element?.children ?? [])].some(child => child.textContent?.includes(text));
