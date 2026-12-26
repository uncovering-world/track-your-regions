/**
 * The lines of a wiki's weekly search index (Wikimedia's CirrusSearch dumps,
 * ADR-0300), as every build cut from one reads them. The index writes two lines
 * a page: which page it is (`{"index":{"_id":…}}`), and the page as JSON.
 */

export type Page = Record<string, unknown>;

const isPageId = (line: string): boolean => line.startsWith('{"index":');

/** The page a line holds, or null for a line that holds none. */
export function pageOf(line: string): Page | null {
  if (line === '' || isPageId(line)) return null;
  return JSON.parse(line) as Page;
}

/** Whether a page only leads to another: a redirect may have a line of its own. */
export const isRedirect = (page: Page): boolean => page.redirect_target !== undefined;

/** A shape rule (`shapeCheck.ts`) on the pages that are no redirect; a line that is no JSON holds nothing. */
export const ofPages = (holds: (page: Page) => boolean) => (line: string): boolean | null => {
  let page: Page | null;
  try {
    page = pageOf(line);
  } catch {
    return false;
  }
  return page === null || isRedirect(page) ? null : holds(page);
};
