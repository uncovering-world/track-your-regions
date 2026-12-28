/**
 * The experiences half of the navigation pane's search (#592).
 *
 * A visitor who knows the name — "Alhambra", "Rijksmuseum" — types it here, and
 * the search answers about the whole catalogue. What it does *not* do is move
 * anyone between world views: a world view is the lens the reader chose, and a
 * search result is not a reason to change it. So a row is a link only where the
 * world view already open places the object, and every other answer is still
 * shown, quietly, with the reason it cannot be opened:
 *
 * - placed in some other published world view → "not in this world view"
 * - placed nowhere → "not on a map yet", which is the matcher gap (#469, #470)
 *   rather than a gap in the catalogue: the Great Barrier Reef, the Wadden Sea
 *   and 26 others on 2026-09-01
 *
 * Answering "no results" for those would tell a reader the catalogue does not
 * hold what it does hold, which is the one thing a search must never say.
 *
 * A place a crowded city leaves out of its region's list (ADR-0172, #2201) is a
 * link like any other, marked quietly "shadowed", its meaning on the tooltip:
 * it opens in its kind's tail rather than among the group's own rows.
 *
 * A place in a kind's section (ADR-0217 decision 7, #2649) is a link too,
 * marked as its section marks it — Nelson's Pillar, "Destroyed in 1966",
 * under "Monuments & memorials in Dublin" — and opens in Dublin with that
 * section open.
 *
 * No pictures here, deliberately: a picture brings the credit line it must be
 * shown with (`ImageCreditLine`), and a row of a jump-to list is not where a
 * photograph earns the two lines that costs. The card the row opens carries
 * both.
 */

import { Box, List, ListItem, ListItemButton, ListItemText, ListSubheader, Tooltip, Typography } from '@mui/material';
import type { ExperienceRegionRef, ExperienceSearchResult } from '../api/experiences';
import { NoLongerChip } from './shared/NoLongerChip';
import { openableRegion } from '../utils/openableRegion';
import { TAIL_MARK, TAIL_REASON } from './shared/tailNotice';

interface ExperienceSearchResultsProps {
  results: ExperienceSearchResult[];
  /** The world view the reader is in, or null where it is the default one. */
  worldViewId: number | null;
  onSelect: (result: ExperienceSearchResult, region: ExperienceRegionRef) => void;
}

/** Why a row is not a link, for a reader who can see it is not one. */
function unreachableReason(result: ExperienceSearchResult): string {
  return result.regions.length > 0 ? 'not in this world view' : 'not on a map yet';
}

/**
 * Kind, then where it is, in words — "Monuments & memorials in Dublin" — what
 * tells two same-named sites apart. The kind is the section's for a place in
 * one. Where is the region the open world view places it in, or, where that
 * view places it nowhere (the default view owns no regions), the smallest
 * region any world view does: the regions arrive most specific first. A
 * place's country name is not shown (#1579).
 */
function context(result: ExperienceSearchResult, region: ExperienceRegionRef | null): string {
  const kind = result.no_longer?.kind_name ?? result.kind_name;
  const where = (region ?? result.regions[0])?.name;
  return where ? `${kind} in ${where}` : kind;
}

export function ExperienceSearchResults({ results, worldViewId, onSelect }: ExperienceSearchResultsProps) {
  if (results.length === 0) return null;

  return (
    <List
      dense
      subheader={<ListSubheader disableSticky sx={{ lineHeight: '28px' }}>Experiences</ListSubheader>}
    >
      {results.map((result) => {
        // Where this row would open, by the one rule every link from one card
        // to another shares (`openableRegion`, ADR-0042 decision 4).
        const region = openableRegion(result.regions, worldViewId);
        const body = (
          <ListItemText
            disableTypography
            primary={
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minWidth: 0 }}>
                <Typography
                  variant="body2"
                  noWrap
                  color={region ? 'text.primary' : 'text.secondary'}
                >
                  {result.name}
                </Typography>
                {result.no_longer && (
                  <NoLongerChip mark={result.no_longer} kindId={result.no_longer.kind_id} kindName={result.no_longer.kind_name} />
                )}
                {result.in_tail && (
                  <Typography
                    variant="caption"
                    color="text.secondary"
                    sx={{ flexShrink: 0, fontStyle: 'italic', whiteSpace: 'nowrap' }}
                  >
                    {TAIL_MARK}
                  </Typography>
                )}
              </Box>
            }
            secondary={
              <>
                {/* The name that was typed, where the one above is another (#3476): why the row is here. */}
                {result.also_called && (
                  <Typography variant="caption" color="text.secondary" display="block">
                    Also called {result.also_called}
                  </Typography>
                )}
                <Typography variant="caption" color="text.secondary" noWrap display="block">
                  {context(result, region)}
                </Typography>
                {/* Its own line, and never truncated: the reason is the whole
                    of why this row is here rather than a link, and in a 320 px
                    pane it is the first thing an ellipsis eats. */}
                {!region && (
                  <Typography
                    variant="caption"
                    color="text.disabled"
                    display="block"
                    sx={{ fontStyle: 'italic' }}
                  >
                    {unreachableReason(result)}
                  </Typography>
                )}
              </>
            }
          />
        );

        const row = region ? (
          <ListItemButton key={result.id} onClick={() => onSelect(result, region)}>
            {body}
          </ListItemButton>
        ) : (
          <ListItem key={result.id}>{body}</ListItem>
        );
        // On the row, not on the mark: the row is what takes the keyboard's
        // focus, so the meaning of "shadowed" reaches a reader who tabs to it.
        return result.in_tail ? (
          <Tooltip key={result.id} title={TAIL_REASON} describeChild placement="right">{row}</Tooltip>
        ) : row;
      })}
    </List>
  );
}
