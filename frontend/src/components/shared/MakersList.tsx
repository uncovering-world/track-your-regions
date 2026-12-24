/**
 * Who made a place, on its card (#2651, mock V2): a small two-column list
 * under the dates line, each role then its names — "Architects  Jean Chalgrin,
 * Louis-Robert Goust, Jean-Nicolas Huyot, Abel Blouet". The role's name is
 * dotted-underlined and shows its one-line hint on hover and on focus, so a
 * reader learns what "Cast by" means without leaving the card. Each name is
 * kept whole on its line where it fits, so a phone's narrow card does not
 * break Jean-Nicolas Huyot at his hyphen. Nothing where the place names no
 * maker.
 *
 * Each name links to its English Wikipedia article where the maker's item has
 * one (#2712), as the Commemorates line links its subjects: "Architect Gian
 * Lorenzo Bernini" on Saint Peter's Square opens his article. A name with no
 * article stays plain. The address passes `safeHref` where it meets the DOM: a
 * run writes it through no request schema.
 *
 * A maker held by attribution says so after the name, outside its link: "Sōami
 * (attributed)" at Shōren-in (ADR-0320).
 *
 * On the Map mode and Discover cards only: a hover card is a glance, and who
 * made a place is not glance information.
 */

import { Fragment } from 'react';
import { Box, Link, Tooltip, Typography } from '@mui/material';
import { makersByRole } from '@tyr/shared/makers';
import type { ExperienceDetail } from '../../api/experiences';
import { ATTRIBUTED } from '../../utils/creatorList';
import { makerRoleHint, makerRoleName } from '../../utils/makerList';
import { safeHref } from '../../utils/safeHref';

interface MakersListProps {
  /** The place as its own read answers it, or undefined while that read is on its way. */
  details: Pick<ExperienceDetail, 'makers'> | undefined;
  mb?: number;
}

export function MakersList({ details, mb = 1.5 }: MakersListProps) {
  const groups = makersByRole(details?.makers ?? []);
  if (groups.length === 0) return null;
  return (
    <Box
      component="dl"
      sx={{
        display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr)', columnGap: 1.5, rowGap: 0.25,
        mt: 0, mb, typography: 'body2',
      }}
    >
      {groups.map(({ role, makers }) => {
        const name = makerRoleName(role, makers.length);
        const hint = makerRoleHint(role, makers.length);
        return (
          <Box key={role} sx={{ display: 'contents' }}>
            <Typography component="dt" variant="body2" color="text.secondary" sx={{ m: 0 }}>
              <Tooltip title={`${name}: ${hint.charAt(0).toLowerCase()}${hint.slice(1)}`} describeChild>
                <Box
                  component="span"
                  tabIndex={0}
                  sx={{ textDecoration: 'underline dotted', textUnderlineOffset: '3px', cursor: 'help' }}
                >
                  {name}
                </Box>
              </Tooltip>
            </Typography>
            <Typography component="dd" variant="body2" sx={{ m: 0, minWidth: 0, overflowWrap: 'anywhere' }}>
              {makers.map((maker, index) => {
                const href = safeHref(maker.article_url);
                return (
                  <Fragment key={`${index}-${maker.label}`}>
                    {index > 0 && ', '}
                    <Box component="span" sx={{ display: 'inline-block', maxWidth: '100%' }}>
                      {href ? (
                        // `rel` on every outbound link: this opens somebody else's site.
                        <Link href={href} target="_blank" rel="noopener noreferrer" underline="hover"
                          onClick={(event) => event.stopPropagation()}>
                          {maker.label}
                        </Link>
                      ) : maker.label}
                      {maker.attributed && ` ${ATTRIBUTED}`}
                    </Box>
                  </Fragment>
                );
              })}
            </Typography>
          </Box>
        );
      })}
    </Box>
  );
}
