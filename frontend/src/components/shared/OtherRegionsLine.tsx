/**
 * The other regions a place lies in, on its page (#3691): the Mont Blanc Tunnel, opened in
 * Auvergne-Rhône-Alpes, is "Also in Valle d'Aosta (Italy)". Each name opens the place in that
 * region. A place in one region says nothing, since the reader has come through it.
 */

import { Fragment } from 'react';
import { Link, Typography } from '@mui/material';
import type { ExperienceDetail } from '../../api/experiences';
import { useAppAddress } from '../../hooks/useAppAddress';
import { useNavigation } from '../../hooks/useNavigation';

type Placed = ExperienceDetail['regions'][number];

/**
 * The smallest regions of `worldViewId` a place lies in beside the open one, gathered under the one
 * above them, which is named where the reader is not in it already: the Great Barrier Reef lies in
 * ten regions of Queensland, and says Queensland once. The groups are parted by a semicolon, so the
 * region in brackets covers its own group and no other. `alsoIn` is whether the place lies
 * in the open region itself as one of its smallest, and not only somewhere under it.
 */
export function otherRegions(
  regions: readonly Placed[], worldViewId: number, openId: number | null,
): { alsoIn: boolean; groups: { above: string | null; regions: Placed[] }[] } {
  const here = regions.filter(region => region.world_view_id === worldViewId);
  const byId = new Map(here.map(region => [region.id, region]));
  const parents = new Set(here.map(region => region.parent_region_id));
  const smallest = here.filter(region => !parents.has(region.id));
  if (smallest.length < 2) return { alsoIn: false, groups: [] };

  const around = new Set<number>();
  for (let at = openId === null ? undefined : byId.get(openId); at; at = at.parent_region_id === null ? undefined : byId.get(at.parent_region_id)) {
    around.add(at.id);
  }
  const groups = new Map<number | null, { above: string | null; regions: Placed[] }>();
  for (const region of smallest) {
    if (region.id === openId) continue;
    const above = region.parent_region_id === null ? undefined : byId.get(region.parent_region_id);
    const key = above && !around.has(above.id) ? above.id : null;
    const group = groups.get(key) ?? { above: key === null ? null : above?.name ?? null, regions: [] };
    group.regions.push(region);
    groups.set(key, group);
  }
  return { alsoIn: smallest.some(region => region.id === openId), groups: [...groups.values()] };
}

interface Props { place: { id: number; name: string }; regions: readonly Placed[] }

export function OtherRegionsLine({ place, regions }: Partial<Props> & Pick<Props, 'place'>) {
  return regions && regions.length > 1 ? <Line place={place} regions={regions} /> : null;
}

function Line({ place, regions }: Props) {
  const { selectedWorldView, isCustomWorldView } = useNavigation();
  const { address, go } = useAppAddress();
  if (!selectedWorldView || !isCustomWorldView || address === null) return null;
  const { alsoIn, groups } = otherRegions(regions, selectedWorldView.id, address.regionId);
  if (groups.length === 0) return null;
  return (
    <Typography variant="body2" sx={{ mb: 1.5 }}>
      {alsoIn ? 'Also in' : 'Lies in'}{' '}
      {groups.map(({ above, regions: named }, group) => (
        <Fragment key={named[0].id}>
          {group > 0 && '; '}
          {named.map((region, index) => (
            <Fragment key={region.id}>
              {index > 0 && ', '}
              <Link
                component="button"
                type="button"
                variant="inherit"
                onClick={() => go(
                  { ...address, regionId: region.id, experienceId: place.id, pointId: null },
                  { names: { region: region.name, experience: place.name } },
                )}
                sx={{ verticalAlign: 'baseline', textAlign: 'inherit', font: 'inherit' }}
              >
                {region.name}
              </Link>
            </Fragment>
          ))}
          {above && ` (${above})`}
        </Fragment>
      ))}
    </Typography>
  );
}
