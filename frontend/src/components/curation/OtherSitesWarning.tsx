/**
 * The warning under a candidate item that Wikidata places in another World
 * Heritage site (#1944, `candidateOtherSitesSql` on the backend): the Church
 * of Saint Simeon Stylites, offered for a part of the Ancient Villages of
 * Northern Syria, names Crac des Chevaliers as its whole. Often the item is
 * right and the statement wrong, so it is shown, never refused; each site
 * links to the item Wikidata names, where the statement can be read.
 */

import { Fragment } from 'react';
import { Link, Typography } from '@mui/material';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import { wikidataItemUrl } from '../../utils/wikidataLinks';

/** One other site, as the server names it: the whole's item and the site's name. */
export interface OtherSite {
  item: string;
  name: string;
}

export function OtherSitesWarning({ sites }: { sites: readonly OtherSite[] }) {
  if (sites.length === 0) return null;
  return (
    <Typography variant="body2" sx={{ color: 'warning.dark', display: 'flex', gap: 0.5, alignItems: 'flex-start', mt: 0.25 }}>
      <WarningAmberIcon sx={{ fontSize: 16, mt: '2px' }} aria-hidden />
      <span>
        Wikidata says this item is part of {sites.length === 1 ? 'another World Heritage site' : 'other World Heritage sites'}:{' '}
        {sites.map((site, index) => {
          const url = wikidataItemUrl(site.item);
          return (
            <Fragment key={site.item}>
              {index > 0 && ', '}
              {url ? <Link href={url} target="_blank" rel="noopener noreferrer">{site.name}</Link> : site.name}
            </Fragment>
          );
        })}
        . Check which is right before confirming.
      </span>
    </Typography>
  );
}
