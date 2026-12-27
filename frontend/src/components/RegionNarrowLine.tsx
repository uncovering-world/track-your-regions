/**
 * The line under a lighter tick that waits (ADR-0219 decision 3, #2653): the
 * traveller ticked France and has not said where in it, so France's row asks
 * "Where in France were you?" and offers the regions under it in a pop-up
 * list. Picking one ticks it, and the line goes. A region on the counting
 * layer counts, and France with it. One above the layer, Provence in a view
 * that goes deeper, is a lighter tick in turn: France is answered, since a
 * region under it now reads visited, and the question moves to Provence's
 * row. The tick on France stays, with its trips.
 *
 * A menu button as MUI's `Menu` draws it, as a reason list is: the arrow keys
 * move between the regions, Enter ticks one and Escape closes the list. Only
 * a region the traveller may tick is offered. The line waits for the regions
 * under France before it asks, so it never asks and then goes.
 */

import { useState } from 'react';
import { Box, Button, Menu, MenuItem, Typography } from '@mui/material';
import ArrowDropDownIcon from '@mui/icons-material/ArrowDropDown';
import { useQuery } from '@tanstack/react-query';
import { fetchSubregions } from '../api';
import { queryKeys } from '../api/queryKeys';
import { useNavigation } from '../hooks/useNavigation';
import { useVisitWritePending } from '../hooks/useVisitedExperiences';
import { useVisitedRegions } from '../hooks/useVisitedRegions';
import type { Region } from '../types';

export function RegionNarrowLine({ region, readsVisited, disabled, onPick }: {
  /** The region the waiting tick is on: France. */
  region: Region;
  /** Whether the traveller's visits paint a region, counted or somewhere in it. */
  readsVisited: (regionId: number) => boolean;
  /** A visit write is on its way. */
  disabled: boolean;
  /** Tick the region picked, under the waiting one. */
  onPick: (regionId: number) => void;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const { data: under } = useQuery({
    queryKey: queryKeys.regions.subregions(region.id),
    queryFn: () => fetchSubregions(region.id),
  });
  // Already narrowed: a region under France reads visited, and asks itself if it waits.
  if (!under || under.some(r => readsVisited(r.id))) return null;
  const offered = under.filter(r => r.tickable);
  const question = `Where in ${region.name} were you?`;

  return (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1, py: 0.5 }}>
      <Typography variant="body2">{question}</Typography>
      <Button
        size="small"
        variant="outlined"
        endIcon={<ArrowDropDownIcon />}
        disabled={disabled || offered.length === 0}
        aria-haspopup="menu"
        aria-expanded={anchor !== null}
        onClick={(e) => { e.stopPropagation(); setAnchor(e.currentTarget); }}
      >
        Choose a region
      </Button>
      <Menu
        anchorEl={anchor}
        open={anchor !== null}
        onClose={() => setAnchor(null)}
        onClick={(e) => e.stopPropagation()}
        slotProps={{ paper: { sx: { maxHeight: 320 } } }}
        MenuListProps={{ 'aria-label': question }}
      >
        {offered.map(r => (
          <MenuItem key={r.id} onClick={() => { setAnchor(null); onPick(r.id); }}>{r.name}</MenuItem>
        ))}
      </Menu>
    </Box>
  );
}

/**
 * The same question under the name of the region that is open: Europe ticked by its own button asks
 * where in Europe there and then, and not only from its row a level up (ADR-0338).
 */
export function OpenRegionAsksWhere({ region }: { region: Region }) {
  const { selectedWorldView, isCustomWorldView } = useNavigation();
  const { waits, howOf, narrowTo } = useVisitedRegions(isCustomWorldView ? selectedWorldView?.id : undefined);
  const pending = useVisitWritePending();
  if (!waits(region.id)) return null;
  return (
    <RegionNarrowLine
      region={region}
      readsVisited={id => howOf(id) !== null}
      disabled={pending}
      onPick={regionId => narrowTo(region.id, regionId)}
    />
  );
}
