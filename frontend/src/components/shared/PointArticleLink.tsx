/**
 * A part's own Wikipedia article, as a word on its row (#1963).
 *
 * A part of a serial site resolved to its own Wikidata item carries that item's
 * article, which a run stores on the part (`wikipedia_url`); a work's row links
 * its article the same way (`ArtworksList.tsx`). An article that is not in
 * English says its language, "Wikipedia (Türkçe)" (#1964). Nothing is drawn
 * where the part has none, so no row offers a link that leads nowhere. The word
 * stays on screen and the link is named for the part (WCAG 2.5.3): a site's
 * list holds dozens of parts, and a links list of "Wikipedia" alone names none.
 * The address passes `safeHref` where it meets the DOM, and a click on it opens
 * the article without opening the part's card the row opens.
 */

import { Link } from '@mui/material';
import { safeHref } from '../../utils/safeHref';
import { useReaderEdition } from './WikipediaArticleLink';
import { wikipediaWords } from '../../utils/wikidataLinks';

export function PointArticleLink({ href, name }: { href: string | null | undefined; name: string }) {
  // The same article in the reader's first language ahead of English, where its item has one (#2209).
  const edition = useReaderEdition(href);
  const article = safeHref(edition?.url ?? href ?? null);
  if (!article) return null;
  const words = wikipediaWords(edition, href);
  return (
    <Link
      href={article}
      target="_blank"
      rel="noopener noreferrer"
      variant="caption"
      aria-label={`${name} on ${words}`}
      onClick={(event) => event.stopPropagation()}
      sx={{ flexShrink: 0, mr: 0.5 }}
    >
      {words}
    </Link>
  );
}
