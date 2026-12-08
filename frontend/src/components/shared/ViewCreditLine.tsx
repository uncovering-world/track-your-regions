/**
 * Whose work a world view is taken from, and under which licence (#2086,
 * ADR-0248).
 *
 * Wikivoyage's region hierarchy is CC BY-SA 4.0, and a world view imported from
 * it adapts it. The licence asks that whoever reads the view sees whose work it
 * is, under which licence, and that it was changed, so the credit stands
 * beside the view it credits and is visible without interaction: under the
 * world-view picker, and under a region's name, which names the region's own
 * article where it has one. A view of our own carries no credit, and a credit
 * this list does not know is printed as the view holds it, unlinked.
 *
 * What the credit says is the view's own (`WorldView.credit`, written by its
 * import from `@tyr/shared/viewCredits`), never worked out from how it was
 * made.
 */

import { Box, Link, Typography } from '@mui/material';
import { LICENCE_URLS, viewSourceOf } from '@tyr/shared/viewCredits';
import type { WorldView } from '../../api/worldViews';
import { safeHref } from '../../utils/safeHref';

/** A link that opens beside the app, or the words alone where the address is not one a reader may follow. */
function Linked({ to, children }: { to: string | null | undefined; children: string }) {
  const safe = safeHref(to);
  if (!safe) return <>{children}</>;
  return <Link href={safe} target="_blank" rel="noopener noreferrer" color="inherit" underline="hover">{children}</Link>;
}

/** The licence, linked to the page that states it, never broken across lines: "CC BY-SA" over "4.0" names no licence. */
function Licence({ licence }: { licence: string }) {
  return <Box component="span" sx={{ whiteSpace: 'nowrap' }}><Linked to={LICENCE_URLS[licence]}>{licence}</Linked></Box>;
}

/** The view's credit: "Adapted from Wikivoyage contributors · CC BY-SA 4.0". Nothing for a view of our own. */
export function ViewCreditLine({ credit }: { credit: WorldView['credit'] | undefined }) {
  if (!credit) return null;
  const source = viewSourceOf(credit.credit);
  return (
    <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
      {credit.adapted ? 'Adapted from ' : 'From '}
      <Linked to={source?.siteUrl}>{credit.credit}</Linked>
      {' · '}
      <Licence licence={credit.licence} />
    </Typography>
  );
}

/** A region's article's title, as its address names it: "Hunter" for `…/wiki/Hunter`. */
export function articleTitleOf(url: string): string | null {
  try {
    const { pathname } = new URL(url);
    const page = pathname.split('/wiki/')[1];
    return page ? decodeURIComponent(page).replace(/_/g, ' ') : null;
  } catch {
    return null;
  }
}

/**
 * A region's credit: its own article where the import took it from one
 * ("Wikivoyage: Hunter · CC BY-SA 4.0"), else the view's line, as for a region
 * a curator added by hand. Nothing in a view of our own.
 */
export function RegionCreditLine({ credit, sourceUrl }: { credit: WorldView['credit'] | undefined; sourceUrl: string | null | undefined }) {
  if (!credit) return null;
  const source = viewSourceOf(credit.credit);
  const title = sourceUrl ? articleTitleOf(sourceUrl) : null;
  if (!source || !sourceUrl || !title) return <ViewCreditLine credit={credit} />;
  return (
    <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
      {`${source.site}: `}
      <Linked to={sourceUrl}>{title}</Linked>
      {' · '}
      <Licence licence={credit.licence} />
    </Typography>
  );
}
