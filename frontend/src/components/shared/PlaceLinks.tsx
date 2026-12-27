/**
 * A place's pages, in words: "Wikipedia", "Official website", "UNESCO page" (#1190).
 * An article that is not in English says its language: "Wikipedia (Türkçe)" (#1964).
 * An official website that stands at an address for each of its languages opens in the
 * reader's (#1799, `readerWebsite`).
 *
 * Map mode's card drew them as a bare book and a bare globe, which a visitor
 * could open but not read without hovering, and Discover's panel spelled the
 * same three in words. One component now draws them for both. They stay links,
 * so the browser's own *Copy link address* copies them; no copy button is
 * needed for a link.
 *
 * Every address passes `safeHref` where it meets the DOM: a sync writes these
 * keys through no request schema, so the write-path rule does not hold every
 * stored row, and a refused value offers no link at all. The site's own page is
 * left out where it is the Wikipedia article or the UNESCO page again, under
 * any scheme: a World Heritage Centre address is never the site's own
 * (`isWorldHeritageCentreUrl`, #1851), and Gelati Monastery's `http://` copy
 * of its `https://` UNESCO page would otherwise be a second link to it.
 */

import { Button } from '@mui/material';
import WikiIcon from '@mui/icons-material/MenuBook';
import WebsiteIcon from '@mui/icons-material/Language';
import HeritagePageIcon from '@mui/icons-material/AccountBalance';
import { isWorldHeritageCentreUrl } from '@tyr/shared/links';
import type { WebsiteAddress } from '../../api/client.generated';
import { useReadingLanguages } from '../../hooks/useReadingLanguages';
import { safeHref } from '../../utils/safeHref';
import { readerWebsite, websiteWords } from '../../utils/websites';
import { useReaderEdition } from './WikipediaArticleLink';
import { wikipediaWords } from '../../utils/wikidataLinks';

function storedHref(metadata: Record<string, unknown> | null | undefined, key: string): string | null {
  const value = metadata?.[key];
  return safeHref(typeof value === 'string' ? value : null);
}

/** One of the place's pages in words, or nothing where the address was refused. */
function PlaceLink({ stored, icon, words }: { stored: string | null; icon: React.ReactNode; words: string }) {
  // Through safeHref again although `storedHref` already kept it: `urlSafety.test.ts`
  // reads every href in a module that names a stored link as going through it.
  const href = safeHref(stored);
  if (!href) return null;
  return (
    // `rel` on every outbound link: this opens somebody else's site, and
    // `noopener` is what keeps that page from reaching back.
    <Button variant="text" size="small" startIcon={icon} component="a" href={href}
      target="_blank" rel="noopener noreferrer" onClick={(event) => event.stopPropagation()}>
      {words}
    </Button>
  );
}

export function PlaceLinks({ metadata, websites }: {
  metadata: Record<string, unknown> | null | undefined;
  /** The addresses the website stands at, by language, as the place's read sends them. */
  websites: WebsiteAddress[] | undefined;
}) {
  const { order } = useReadingLanguages();
  const wikiUrl = storedHref(metadata, 'wikipediaUrl');
  // The same article in the reader's first language ahead of English, where its item has one (#2209).
  const edition = useReaderEdition(wikiUrl);
  const websiteUrl = storedHref(metadata, 'website');
  // Matched as stored: `safeHref` respells an address, `https://www.mauritshuis.nl` with a slash.
  const website = readerWebsite(typeof metadata?.website === 'string' ? metadata.website : '', websites, order);
  // UNESCO's page about a World Heritage site, beside the site's own (#1538).
  const unescoUrl = storedHref(metadata, 'unescoUrl');
  return (
    <>
      <PlaceLink stored={edition?.url ?? wikiUrl} icon={<WikiIcon />} words={wikipediaWords(edition, wikiUrl)} />
      <PlaceLink stored={websiteUrl !== wikiUrl && websiteUrl !== unescoUrl && !isWorldHeritageCentreUrl(websiteUrl ?? '') ? website.url : null}
        icon={<WebsiteIcon />} words={websiteWords(website.language)} />
      <PlaceLink stored={unescoUrl} icon={<HeritagePageIcon />} words="UNESCO page" />
    </>
  );
}
