/**
 * Whose work a world view is taken from, and the credit that goes with it — the
 * rule the importing side and the drawing side apply alike (ADR-0248).
 *
 * Wikivoyage's region hierarchy, its names and its structure, is published
 * under CC BY-SA 4.0. A world view imported from it is an adaptation: an admin
 * regroups, renames and redraws its regions in review, and its ground is
 * assembled from administrative divisions. The licence asks that whoever reads
 * it sees whose work it is, under which licence, and that it was changed. The
 * import writes the credit and the licence on the view it creates
 * (`world_views.source_credit`, `source_licence`, `source_adapted`), and the
 * picker and the region header draw them from what the view holds. Declared
 * once, so the credit the row records and the one the reader is shown cannot
 * drift apart.
 */

export interface ViewSource {
  /** Who made the work, as the licence asks it to be named. */
  credit: string;
  /** The licence's short name. */
  licence: string;
  /** The site the work is read on, the name a region's own article is shown under. */
  site: string;
  /** The site's home, which the credit links to. */
  siteUrl: string;
}

/** The sources a world view is imported from under a licence that asks for a credit, by the import's `source_type`. */
export const VIEW_SOURCES = {
  wikivoyage: {
    credit: 'Wikivoyage contributors',
    licence: 'CC BY-SA 4.0',
    site: 'Wikivoyage',
    siteUrl: 'https://en.wikivoyage.org/',
  },
} as const satisfies Readonly<Record<string, ViewSource>>;

/** The licences a view's credit names, each with the page that states it. */
export const LICENCE_URLS: Readonly<Record<string, string>> = {
  'CC BY-SA 4.0': 'https://creativecommons.org/licenses/by-sa/4.0/',
};

/** The source a view's stored credit names, or none for a credit this list does not hold. */
export function viewSourceOf(credit: string | null | undefined): ViewSource | null {
  if (!credit) return null;
  return Object.values(VIEW_SOURCES).find((source) => source.credit === credit) ?? null;
}
